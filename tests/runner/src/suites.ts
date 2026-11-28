// The bats suites a run runs, as paths relative to tests/. A run without a profile (smoke) runs smoke.bats, which
// checks a clean Mac. An install run runs func/, plus e2e/ on e2e runs; a suite named after a profile
// (func/personal.bats) runs only for that Mac.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { type Mode, PROFILES, type Profile } from "./args.ts";

export type Found = { func: string[]; e2e: string[] };

export function selectSuites(mode: Mode, profile: Profile | undefined, found: Found): string[] {
  if (profile === undefined) return ["smoke.bats"];
  const dirs = mode === "e2e" ? (["func", "e2e"] as const) : (["func"] as const);
  return dirs.flatMap((dir) =>
    found[dir]
      .filter((file) => file.endsWith(".bats"))
      .filter((file) => {
        const suite = file.slice(0, -".bats".length);
        return !PROFILES.some((other) => other === suite && other !== profile);
      })
      .sort()
      .map((file) => `${dir}/${file}`),
  );
}

// The .bats files in tests/func and tests/e2e.
export async function findSuites(testsDir: string): Promise<Found> {
  const list = (dir: string) => readdir(join(testsDir, dir)).catch(() => [] as string[]);
  const [func, e2e] = await Promise.all([list("func"), list("e2e")]);
  return { func, e2e };
}
