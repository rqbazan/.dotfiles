// This Mac's network: a run that installs downloads gigabytes (install.sh's tools, and on e2e the apps) inside the
// VM, through this Mac's connection. On a metered one, such as a phone's hotspot, it stops before starting.
import { join } from "node:path";
import { execa } from "execa";
import { RunError } from "./output.ts";

export type Metered = "expensive" | "constrained";

// What macOS says about the network now: the metered flags that are on, or undefined if it couldn't tell.
export type Probe = () => Promise<Metered[] | undefined>;

const PROBE = join(import.meta.dirname, "metered.swift");

export const probe: Probe = async () => {
  const result = await execa("swift", [PROBE], { reject: false, timeout: 60_000 });
  return result.exitCode === 0 ? parseProbe(result.stdout) : undefined;
};

// metered.swift's answer: "none", or the flags on, separated by a space.
export function parseProbe(out: string): Metered[] | undefined {
  const words = out.trim().split(/\s+/);
  if (words.length === 1 && words[0] === "none") return [];
  const flags = words.filter((word): word is Metered => word === "expensive" || word === "constrained");
  return flags.length > 0 && flags.length === words.length ? flags : undefined;
}

const WHY: Record<Metered, string> = {
  expensive: "macOS counts it as costly: cellular or a phone's hotspot",
  constrained: "Low Data Mode is on for it",
};

// Stops a run on a metered network, unless TEST_ALLOW_METERED=1. When macOS can't tell, it says so and goes on:
// a broken probe shouldn't stop every run.
export async function checkNetwork(ask: Probe = probe, env: Record<string, string | undefined> = process.env) {
  const flags = await ask();
  if (flags === undefined) {
    console.log("! could not tell whether the network is metered (runner/src/metered.swift): going on");
    return;
  }
  if (flags.length === 0) return;
  const why = flags.map((flag) => WHY[flag]).join("; ");
  if (env.TEST_ALLOW_METERED === "1") {
    console.log(`! a metered network (${why}), allowed by TEST_ALLOW_METERED=1`);
    return;
  }
  throw new RunError(
    `this Mac is on a metered network (${why}), and a run downloads gigabytes inside the VM: ` +
      "run it on another network, or with TEST_ALLOW_METERED=1",
  );
}
