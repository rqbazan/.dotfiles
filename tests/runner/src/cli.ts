// The VM test's runner: install.sh on a throwaway macOS VM (Tart), checked with bats. From the repo root:
//
//   mise run test:func   install.sh twice without the apps (--skip packages), as each Mac, then func/: minutes
//   mise run test:e2e    install.sh twice with everything, as each Mac, then func/ and e2e/: about an hour each
//
// Both take a profile (personal or work) to test only that Mac; `mise -C tests run smoke` boots a VM and checks it's
// clean.
// --keep leaves the VM (and the snapshot it mounts) running; --window shows its desktop.
// --published installs what a new Mac gets instead of this working tree: `curl -fsSL <TEST_INSTALL_URL> | bash`,
// which clones GitHub's main. The suites still come from this working tree.
// On a metered network (a phone's hotspot, Low Data Mode) test:func and test:e2e don't start, unless
// TEST_ALLOW_METERED=1: install.sh downloads gigabytes inside the VM, through this Mac.
import { execa } from "execa";
import { type Command, parseCommand, UsageError } from "./args.ts";
import { fail, messageOf } from "./output.ts";
import { preflight, type Ready, run } from "./run.ts";

let command: Command;
try {
  command = parseCommand(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof UsageError)) throw error;
  fail(error.message);
  process.exit(2);
}

// Ctrl-C (or a kill) stops the run, which still deletes its VM; a second one quits at once.
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    if (stop.signal.aborted) process.exit(130);
    stop.abort(signal);
  });
}

// A long install shouldn't stop because this Mac went to sleep: caffeinate holds it awake until this process ends.
execa("caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore", reject: false }).nodeChildProcess.unref();

// Once for all the profiles: what one lacks, the other does too.
let ready: Ready;
try {
  ready = await preflight(command.mode !== "smoke");
} catch (error) {
  fail(messageOf(error));
  process.exit(1);
}

let passed = true;
for (const profile of command.profiles) {
  if (stop.signal.aborted) break;
  passed = (await run(command.mode, profile, command.flags, ready, stop.signal)) && passed;
}
process.exitCode = stop.signal.aborted ? 130 : passed ? 0 : 1;
