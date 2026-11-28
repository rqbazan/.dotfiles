// How this Mac talks to the guest: SSH with the image's public default password, and the commands it runs there.
import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const MOUNTS = "/Volumes/My Shared Files"; // where Tart mounts --dir folders inside a macOS guest

// -F /dev/null ignores ~/.ssh/config and UserKnownHostsFile=/dev/null leaves ~/.ssh untouched.
const SSH_SETTINGS = [
  "StrictHostKeyChecking=no",
  "UserKnownHostsFile=/dev/null",
  "LogLevel=ERROR",
  "PubkeyAuthentication=no",
  "ConnectTimeout=10",
  "ServerAliveInterval=30",
  "ServerAliveCountMax=6",
];
export const SSH_OPTIONS = ["-F", "/dev/null", ...SSH_SETTINGS.flatMap((setting) => ["-o", setting])];

// SSH_ASKPASS types the password, so no sshpass. Returns the environment ssh needs for it.
export async function writeAskpass(dir: string): Promise<Record<string, string>> {
  const askpass = join(dir, "askpass");
  await writeFile(askpass, "#!/bin/sh\necho admin\n");
  await chmod(askpass, 0o700);
  return { SSH_ASKPASS: askpass, SSH_ASKPASS_REQUIRE: "force" };
}

// One word for the guest's shell, whatever the value holds.
export const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

export const assignments = (env: Record<string, string>) =>
  Object.entries(env)
    .map(([name, value]) => `${name}=${quote(value)}`)
    .join(" ");

// Runs the given suites (paths relative to tests/) in one bats call, with one JUnit report in results/<out>.
// Pretty output needs a TERM, which a command run over ssh doesn't get.
export function batsCommand(out: string, suites: string[], env: Record<string, string>): string {
  const files = suites.map((suite) => quote(`${MOUNTS}/dotfiles/tests/${suite}`));
  return [
    assignments({ TERM: "xterm-256color", ...env }),
    quote(`${MOUNTS}/bats/bin/bats`),
    "--formatter pretty --report-formatter junit",
    `--output ${quote(`${MOUNTS}/results/${out}`)}`,
    ...files,
  ].join(" ");
}

// install.sh piped into bash, as `curl … | bash` runs it. Over SSH the login Keychain is locked (a person runs
// this in their own unlocked session), so the same command first unlocks it with the image's default password.
export function installCommand({ fetch, env, args }: { fetch: string; env: Record<string, string>; args: string[] }): string {
  const unlock = "security unlock-keychain -p admin ~/Library/Keychains/login.keychain-db";
  const bash = [assignments(env), "bash -s --", ...args.map(quote)].filter(Boolean).join(" ");
  return `${unlock} && ${fetch} | ${bash}`;
}
