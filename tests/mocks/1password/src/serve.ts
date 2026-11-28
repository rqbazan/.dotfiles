// Serves the fake 1Password in the calling process, for the test runner (tests/runner). It listens on the address
// given and, unless a port is given, on one the system picks: two runs at once each get their own, and nothing
// can take it between choosing it and listening on it.
import { createEmulator } from "emulate";
import vaults from "../fixtures/vaults.json" with { type: "json" };
import onepassword from "./connect.ts";

export type Fake1Password = { url: string; port: number; close(): Promise<void> };

export async function serve({ host, port = 0 }: { host: string; port?: number }): Promise<Fake1Password> {
  const emulator = await createEmulator({ service: onepassword, seed: vaults, hostname: host, port });
  // emulate reports the port it got in its URL, http://localhost:<port>, unless EMULATE_BASE_URL or PORTLESS_URL
  // replaces that URL.
  const got = Number(new URL(emulator.url).port);
  if (!Number.isInteger(got) || got <= 0) {
    await emulator.close();
    throw new Error(`the fake 1Password's URL has no port: ${emulator.url} (is EMULATE_BASE_URL or PORTLESS_URL set?)`);
  }
  return { url: `http://${host}:${got}`, port: got, close: () => emulator.close() };
}
