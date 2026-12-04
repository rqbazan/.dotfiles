// One run: install.sh on a throwaway macOS VM (Tart), checked with bats. 1Password is faked: a server in this
// process, which the guest's `op` reaches through OP_CONNECT_HOST, so no real account or vault is involved.
// Each run leaves results/<date>-<mode>-<profile>/: report.html (open it), report.xml (JUnit) and the logs.

import { type ChildProcess, spawn } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import { access, appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { execa } from "execa";
import type { Flags, Mode, Profile } from "./args.ts";
import { batsCommand, installCommand, MOUNTS, quote, SSH_OPTIONS, writeAskpass } from "./guest.ts";
import { checkNetwork } from "./network.ts";
import { fail, messageOf, RunError, say } from "./output.ts";
import { snapshot } from "./snapshot.ts";
import { findSuites, selectSuites } from "./suites.ts";
import { checkRoomForAVm, makeCacheDisk, tart, VM_DISK_GB } from "./vm.ts";

const TESTS = resolve(import.meta.dirname, "../..");
const REPO = dirname(TESTS);
const BASE_VM = process.env.TEST_BASE_VM ?? "neo-base"; // tests/mise.toml sets it
const INSTALL_URL = process.env.TEST_INSTALL_URL ?? "https://rcrd.space/mac/install.sh"; // what --published runs
const FAKE_CONNECT_TOKEN = "fake-connect-token"; // the mock only checks that a bearer token is sent
// What install.sh keeps in the guest's Keychain: as long as a real token (about 820 characters), so a step that
// cuts it short shows. The mock ignores it: with OP_CONNECT_HOST set, op talks to the mock instead.
const FAKE_SERVICE_ACCOUNT_TOKEN = `fake-${"0".repeat(816)}`;
const INSTALL_MINUTES = [100, 40]; // the time limits of install.sh's first and second run

// running: `tart run`, which boots the VM and lasts as long as it does; exited: when that ends.
type Vm = { name: string; ip?: string; running?: ChildProcess; exited?: Promise<unknown> };

// What preflight found: the mock's server and where bats is, for the guest to mount.
export type Ready = Awaited<ReturnType<typeof preflight>>;

// Runs one mode as one profile (none for smoke) and says whether everything passed. Whatever happens, it deletes
// the VM (unless --keep), stops the fake 1Password and writes the report.
export async function run(
  mode: Mode,
  profile: Profile | undefined,
  flags: Flags,
  ready: Ready,
  signal: AbortSignal,
): Promise<boolean> {
  const stamp = stampOf(new Date());
  const name = [mode, profile, flags.published ? "published" : undefined].filter(Boolean).join("-");
  const vm: Vm = { name: `neo-${name}-${stamp}` };
  const results = join(TESTS, "results", `${stamp}-${name}`);
  await mkdir(results, { recursive: true });
  const work = await mkdtemp(join(tmpdir(), "neo-test-"));

  // Undone in reverse: the fake 1Password, the VM, the snapshot, then the report.
  await using cleanup = new AsyncDisposableStack();
  cleanup.defer(() => report(results));
  cleanup.defer(async () => {
    if (!(flags.keep && vm.running)) await rm(work, { recursive: true, force: true });
  });

  try {
    say(`Snapshot of ${REPO}`);
    const snap = await snapshot(REPO, work, signal);
    console.log(`✓ ${snap.sha}, ${snap.files} files`);

    // The guest's password is the image's public default; SSH_ASKPASS types it.
    const sshEnv = await writeAskpass(work);
    const sshArgs = (command: string, tty = false) => [...SSH_OPTIONS, ...(tty ? ["-tt"] : []), `admin@${vm.ip}`, command];
    const ssh = async (command: string) =>
      (await execa("ssh", sshArgs(command), { env: sshEnv, stdin: "ignore", cancelSignal: signal })).stdout;
    const sshOk = async (command: string) => {
      const options = { env: sshEnv, stdio: "ignore", cancelSignal: signal, reject: false } as const;
      return (await execa("ssh", sshArgs(command), options)).exitCode === 0;
    };
    // To this terminal and to the log, as `2>&1 | tee` does. With tty, ssh gets a terminal (-tt) as a person has.
    const sshTee = async (command: string, log: string, { tty = false, timeout }: { tty?: boolean; timeout?: number } = {}) => {
      await writeFile(log, "");
      const result = await execa("ssh", sshArgs(command, tty), {
        env: sshEnv,
        stdin: tty ? "inherit" : "ignore",
        stdout: ["inherit", { file: log, append: true }],
        stderr: ["inherit", { file: log, append: true }],
        cancelSignal: signal,
        timeout,
        reject: false,
      });
      signal.throwIfAborted();
      return result;
    };

    say(`Boot ${vm.name}`);
    await checkRoomForAVm();
    await execa("tart", ["clone", BASE_VM, vm.name], { cancelSignal: signal });
    cleanup.defer(() => removeVm(vm, work, flags.keep));
    await execa("tart", ["set", vm.name, "--disk-size", String(VM_DISK_GB)], { cancelSignal: signal });
    // Profile runs give mise's cache a disk of its own.
    const disk: string[] = [];
    if (profile) {
      const image = join(work, "mise-cache.img");
      await makeCacheDisk(image);
      disk.push(`--disk=${image}`);
    }
    // tart writes its log itself, through a descriptor of its own, and reads nothing: no pipe ties it to this
    // process, so with --keep the VM goes on after this process ends.
    const tartLog = join(results, "tart-run.log");
    const tartLogFd = openSync(tartLog, "w");
    vm.running = spawn(
      "tart",
      [
        "run",
        ...(flags.window ? [] : ["--no-graphics"]),
        `--dir=dotfiles:${join(work, "dotfiles")}:ro`,
        `--dir=bats:${ready.batsHome}:ro`,
        `--dir=results:${results}`,
        ...disk,
        vm.name,
      ],
      { stdio: ["ignore", tartLogFd, tartLogFd] },
    );
    closeSync(tartLogFd); // tart has its own copy since it started
    vm.exited = new Promise((done) => {
      vm.running?.once("close", done);
      vm.running?.once("error", done); // it didn't start: tart ip says so next
    });
    const ip = await execa("tart", ["ip", "--wait", "180", vm.name], { cancelSignal: signal, reject: false });
    signal.throwIfAborted();
    vm.ip = ip.exitCode === 0 ? ip.stdout.trim() : undefined;
    if (!vm.ip) throw new RunError(`the VM got no IP in 180s (see ${tartLog}; is it a third macOS VM? tart list)`);
    console.log(`✓ ip ${vm.ip}`);

    say("SSH");
    let reached = false;
    for (let attempt = 0; attempt < 36 && !reached; attempt++) {
      reached = await sshOk("true");
      if (!reached) await sleep(5000, undefined, { signal });
    }
    if (!reached) throw new RunError(`no SSH to ${vm.ip} after 3 minutes`);
    const info = await ssh(
      'echo "macOS $(sw_vers -productVersion)"; xcode-select -p 2>&1 | sed "s/^/xcode-select -p: /"; ' +
        'df -h / | tail -1 | sed "s/^/disk: /"',
    );
    console.log(info);
    await writeFile(join(results, "guest-info.txt"), `${info}\n`);

    // Only on the address the guest sees this Mac at (its default gateway on Tart's network), not on every
    // interface, and on a port the system picks: another run at the same time has its own.
    say("Fake 1Password");
    const hostIp = (await ssh("route -n get default | awk '/gateway/ {print $2}'")).trim();
    if (!hostIp) throw new RunError("could not find this Mac's address on the VM network");
    const fake = await ready.serve({ host: hostIp });
    cleanup.defer(() => fake.close());
    await writeFile(join(results, "emulate.log"), `${fake.url}: the fake 1Password, in the runner (pid ${process.pid})\n`);
    const heartbeat = await fetch(`${fake.url}/heartbeat`, { signal }).catch(() => undefined);
    if (!heartbeat?.ok) throw new RunError(`the fake 1Password doesn't answer on ${fake.url}`);
    console.log(`✓ ${fake.url}`);

    let passed = true;
    const batsEnv = {
      TEST_MODE: mode,
      DOTFILES_PROFILE: profile ?? "",
      TEST_OP_TOKEN: FAKE_SERVICE_ACCOUNT_TOKEN,
      OP_CONNECT_HOST: fake.url,
      OP_CONNECT_TOKEN: FAKE_CONNECT_TOKEN,
    };
    const runBats = async (out: string, suites: string[], log: string) => {
      await ssh(`mkdir -p ${quote(`${MOUNTS}/results/${out}`)}`);
      if ((await sshTee(batsCommand(out, suites, batsEnv), log)).exitCode !== 0) passed = false;
    };

    if (profile) {
      say("Precheck: a clean Mac");
      await runBats("precheck", ["smoke.bats"], join(results, "precheck.log"));

      say("Prepare the guest");
      // A settings.json Claude Code already wrote: the statusLine merge must keep what's in it.
      await ssh(`mkdir -p ~/.claude && printf '{"keepMe": true}\\n' > ~/.claude/settings.json`);
      console.log("✓ ~/.claude/settings.json");
      // Harness only: point mise's cache at the extra disk, which the guest mounted at boot. A real disk, unlike
      // a shared folder, supports the file locks mise takes. Its root belongs to root, so it's handed to the user,
      // and the cache is a folder in it: mise's cache pruning can't read the root's .Spotlight-V100.
      const cacheDisk =
        "[ -d /Volumes/MiseCache ] && sudo chown admin /Volumes/MiseCache && mkdir -p /Volumes/MiseCache/mise && " +
        "mkdir -p ~/Library/Caches && ln -s /Volumes/MiseCache/mise ~/Library/Caches/mise && " +
        "touch ~/Library/Caches/mise/.writable";
      if (!(await sshOk(cacheDisk))) throw new RunError("could not set up the disk for mise's cache");
      console.log("✓ ~/Library/Caches/mise → its own 40 GB disk");

      // Where install.sh comes from: the snapshot, which it also clones, or with --published the URL a new Mac
      // uses (install.sh then clones GitHub's main, its default). Harness only: the VM has no Apple Account, and
      // `mas install` would wait forever at the App Store's sign-in window, so MISE_SYSTEM_PACKAGES_MANAGERS
      // leaves mas out (its entries show as skipped). func skips the apps (mise bootstrap's packages step).
      const command = installCommand({
        fetch: flags.published ? `curl -fsSL ${quote(INSTALL_URL)}` : `cat ${quote(`${MOUNTS}/dotfiles/install.sh`)}`,
        env: {
          ...(flags.published ? {} : { DOTFILES_REPO: `${MOUNTS}/dotfiles` }),
          DOTFILES_PROFILE: profile,
          DOTFILES_OP_TOKEN: FAKE_SERVICE_ACCOUNT_TOKEN,
          OP_CONNECT_HOST: fake.url,
          OP_CONNECT_TOKEN: FAKE_CONNECT_TOKEN,
          MISE_SYSTEM_PACKAGES_MANAGERS: "brew,brew-cask",
          NONINTERACTIVE: "1",
        },
        args: mode === "func" ? ["--skip", "packages"] : [],
      });
      // Each run leaves install-<n>.log, .exit and .seconds; a failure goes on to the tests, which report it.
      for (const [index, minutes] of INSTALL_MINUTES.entries()) {
        const n = index + 1;
        say(`install.sh, run ${n} (up to ${minutes} min)`);
        if (flags.published) console.log(`from ${INSTALL_URL}`);
        const start = Date.now();
        const result = await sshTee(command, join(results, `install-${n}.log`), { tty: true, timeout: minutes * 60_000 });
        const seconds = Math.floor((Date.now() - start) / 1000);
        const exit = result.timedOut ? 142 : (result.exitCode ?? 1); // 142: what a timeout gave the bash runner
        await writeFile(join(results, `install-${n}.exit`), `${exit}\n`);
        await writeFile(join(results, `install-${n}.seconds`), `${seconds}\n`);
        if (result.timedOut) console.log(`✗ timed out after ${minutes} min`);
        console.log(`→ run ${n}: exit ${exit} in ${Math.floor(seconds / 60)} min`);
        if (exit !== 0) passed = false;
      }
      const after = `disk after: ${(await ssh("df -h / | tail -1")).trim()}`;
      console.log(after);
      await appendFile(join(results, "guest-info.txt"), `${after}\n`);
    }

    say("Tests");
    await runBats(".", selectSuites(mode, profile, await findSuites(TESTS)), join(results, "tests.log"));
    return passed;
  } catch (error) {
    fail(signal.aborted ? `stopped (${String(signal.reason)})` : messageOf(error));
    return false;
  }
}

// What runs need before the first starts, the same for every profile: a network that isn't metered if they install
// (smoke downloads nothing), the test tools, the mock's packages and the base VM.
export async function preflight(installs: boolean) {
  if (installs) await checkNetwork();
  for (const tool of ["tart", "bats"]) {
    if ((await execa("which", [tool], { reject: false })).exitCode !== 0) {
      throw new RunError(`${tool} missing: from the repo root, mise run test:setup`);
    }
  }
  let mock: typeof import("../../mocks/1password/src/serve.ts");
  try {
    mock = await import("../../mocks/1password/src/serve.ts");
  } catch (error) {
    throw new RunError(`the 1Password mock isn't set up (${messageOf(error)}): from the repo root, mise run test:setup`);
  }
  if (!(await tart(["list", "--quiet"])).split("\n").includes(BASE_VM)) {
    throw new RunError(`no ${BASE_VM} VM: from the repo root, mise run test:setup`);
  }
  const bats = (await execa("mise", ["which", "bats"], { cwd: TESTS })).stdout.trim();
  return { serve: mock.serve, batsHome: dirname(dirname(bats)) };
}

// Stops and deletes the VM, or with --keep leaves it running and says how to delete it.
async function removeVm(vm: Vm, work: string, keep: boolean): Promise<void> {
  if (keep && vm.running) {
    vm.running.unref(); // this process can end, the VM goes on
    console.log(`\nVM kept: ${vm.name}, ip ${vm.ip ?? "?"}, user and password admin.`);
    console.log(`  The snapshot it mounts stays in ${work}.`);
    console.log(`  When done: tart stop ${vm.name} && tart delete ${vm.name} && rm -rf ${work}`);
    return;
  }
  if (vm.running) {
    await execa("tart", ["stop", "--timeout", "30", vm.name], { reject: false });
    await vm.exited;
  }
  await execa("tart", ["delete", vm.name], { reject: false });
}

async function report(results: string): Promise<void> {
  const xml = join(results, "report.xml");
  const html = join(results, "report.html");
  if (await exists(xml)) await execa("junit2html", [xml, html], { reject: false });
  console.log(`\nResults: ${results}`);
  if (await exists(html)) console.log(`Report:  open ${html}`);
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

const stampOf = (date: Date) => {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}`;
  return `${day}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;
};
