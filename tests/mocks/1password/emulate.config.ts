// emulate (https://emulate.dev) serves the fake 1Password by hand, with the start task in mise.toml, which gives
// the port. A test run serves it in the runner's process instead, through src/serve.ts.
import { defineConfig } from "emulate";
import vaults from "./fixtures/vaults.json" with { type: "json" };
import onepassword from "./src/connect.ts";

export default defineConfig({
  services: {
    onepassword: { emulator: onepassword, seed: vaults },
  },
});
