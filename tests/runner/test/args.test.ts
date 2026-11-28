import { describe, expect, it } from "vitest";
import { parseCommand, UsageError } from "../src/args.ts";

const none = { keep: false, window: false, published: false };

describe("parseCommand", () => {
  it("runs smoke without a profile", () => {
    expect(parseCommand(["smoke"])).toEqual({ mode: "smoke", profiles: [undefined], flags: none });
  });

  it("runs func or e2e as the profile given", () => {
    expect(parseCommand(["func", "work"])).toEqual({ mode: "func", profiles: ["work"], flags: none });
    expect(parseCommand(["e2e", "personal"]).profiles).toEqual(["personal"]);
  });

  it("runs both profiles, one after the other, when none is given", () => {
    expect(parseCommand(["func"]).profiles).toEqual(["personal", "work"]);
  });

  it("reads the flags, before or after the profile", () => {
    expect(parseCommand(["func", "--keep", "personal", "--window", "--published"]).flags).toEqual({
      keep: true,
      window: true,
      published: true,
    });
  });

  it.each([[[]], [["bogus"]], [["func", "home"]], [["func", "personal", "work"]], [["smoke", "personal"]], [["func", "--fast"]]])(
    "rejects %j with the usage",
    (argv) => {
      expect(() => parseCommand(argv)).toThrow(UsageError);
    },
  );
});
