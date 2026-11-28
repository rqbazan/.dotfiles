import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { assignments, batsCommand, installCommand, quote } from "../src/guest.ts";

// What a shell makes of a command line: one argument per line.
const words = (line: string) => execFileSync("/bin/sh", ["-c", `printf '%s\\n' ${line}`], { encoding: "utf8" }).split("\n");

describe("quote", () => {
  it("keeps any value one word", () => {
    for (const value of ["plain", "/Volumes/My Shared Files/x", "it's", '$HOME `id` "q"', ""]) {
      expect(words(quote(value))[0]).toBe(value);
    }
  });
});

describe("assignments", () => {
  it("sets each variable for the command after it", () => {
    const out = execFileSync("/bin/sh", ["-c", `${assignments({ A: "a b", B: "it's" })} sh -c 'echo "$A|$B"'`], {
      encoding: "utf8",
    });
    expect(out.trim()).toBe("a b|it's");
  });
});

describe("batsCommand", () => {
  it("runs the suites from the mounted snapshot, with the report in results/<out>", () => {
    const command = batsCommand("precheck", ["smoke.bats"], { TEST_MODE: "func" });
    expect(command).toBe(
      "TERM='xterm-256color' TEST_MODE='func' '/Volumes/My Shared Files/bats/bin/bats' --formatter pretty " +
        "--report-formatter junit --output '/Volumes/My Shared Files/results/precheck' " +
        "'/Volumes/My Shared Files/dotfiles/tests/smoke.bats'",
    );
  });
});

describe("installCommand", () => {
  it("unlocks the Keychain, then pipes install.sh into bash with the variables and arguments", () => {
    const command = installCommand({
      fetch: "cat 'install.sh'",
      env: { DOTFILES_PROFILE: "work" },
      args: ["--skip", "packages"],
    });
    expect(command).toBe(
      "security unlock-keychain -p admin ~/Library/Keychains/login.keychain-db && " +
        "cat 'install.sh' | DOTFILES_PROFILE='work' bash -s -- '--skip' 'packages'",
    );
  });

  it("passes no arguments when there are none", () => {
    expect(installCommand({ fetch: "cat x", env: {}, args: [] })).toMatch(/&& cat x \| bash -s --$/);
  });
});
