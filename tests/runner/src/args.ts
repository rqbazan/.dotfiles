// What a run is: its mode, the Mac it installs as, and its flags, from the command line.
import { parseArgs } from "node:util";

export const MODES = ["smoke", "func", "e2e"] as const;
export const PROFILES = ["personal", "work"] as const;
export type Mode = (typeof MODES)[number];
export type Profile = (typeof PROFILES)[number];

export type Flags = {
  keep: boolean; // leave the VM (and the snapshot it mounts) running at the end, to look around in it
  window: boolean; // open a window with the VM's desktop, to watch it work
  published: boolean; // install what a new Mac gets (`curl … | bash`), not this working tree
};

// smoke has no profile. func and e2e without one run once per profile, one after the other.
export type Command = { mode: Mode; profiles: (Profile | undefined)[]; flags: Flags };

// What test:func and test:e2e (from the repo root) and `mise -C tests run smoke` pass on.
export const USAGE = "usage: smoke | func [personal|work] | e2e [personal|work]  [--keep] [--window] [--published]";

export class UsageError extends Error {
  constructor() {
    super(USAGE);
  }
}

const isMode = (value: string | undefined): value is Mode => MODES.some((mode) => mode === value);
const isProfile = (value: string | undefined): value is Profile => PROFILES.some((profile) => profile === value);

export function parseCommand(argv: string[]): Command {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv);
  } catch {
    throw new UsageError();
  }
  const [mode, profile, ...rest] = parsed.positionals;
  const flags = { keep: parsed.values.keep, window: parsed.values.window, published: parsed.values.published };
  if (!isMode(mode) || rest.length > 0) throw new UsageError();
  if (mode === "smoke") {
    if (profile !== undefined) throw new UsageError();
    return { mode, profiles: [undefined], flags };
  }
  if (profile === undefined) return { mode, profiles: [...PROFILES], flags };
  if (!isProfile(profile)) throw new UsageError();
  return { mode, profiles: [profile], flags };
}

function parse(argv: string[]) {
  return parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      keep: { type: "boolean", default: false },
      window: { type: "boolean", default: false },
      published: { type: "boolean", default: false },
    },
  });
}
