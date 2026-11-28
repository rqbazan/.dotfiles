// Two runs at once each serve their own fake 1Password. With a fixed port, the second couldn't listen, and its
// guest talked to the first run's server until that run ended and stopped it.
import { afterEach, describe, expect, it } from "vitest";
import { type Fake1Password, serve } from "../../mocks/1password/src/serve.ts";

const servers: Fake1Password[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

const start = async () => {
  const server = await serve({ host: "127.0.0.1" });
  servers.push(server);
  return server;
};
const answers = async (server: Fake1Password) => (await fetch(`${server.url}/heartbeat`)).ok;

describe("serve", () => {
  it("gives two servers at once a port each, from the system", async () => {
    const [first, second] = await Promise.all([start(), start()]);
    expect(first?.port).not.toBe(second?.port);
    expect(first?.url).toBe(`http://127.0.0.1:${first?.port}`);
    expect(await answers(first as Fake1Password)).toBe(true);
    expect(await answers(second as Fake1Password)).toBe(true);
  });

  it("keeps the second one answering after the first stops", async () => {
    const first = await start();
    const second = await start();
    await first.close();
    expect(await answers(second)).toBe(true);
    await expect(fetch(`${first.url}/heartbeat`)).rejects.toThrow();
  });

  it("listens on the port given, when one is", async () => {
    const taken = await start();
    await expect(serve({ host: "127.0.0.1", port: taken.port })).rejects.toThrow(/EADDRINUSE/);
  });
});
