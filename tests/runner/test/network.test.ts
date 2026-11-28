import { describe, expect, it } from "vitest";
import { checkNetwork, type Metered, parseProbe } from "../src/network.ts";
import { RunError } from "../src/output.ts";

// A probe that answers what macOS would, without asking it: CI's network isn't this Mac's.
const answers = (flags: Metered[] | undefined) => async () => flags;

describe("parseProbe", () => {
  it("reads metered.swift's answers", () => {
    expect(parseProbe("none\n")).toEqual([]);
    expect(parseProbe("expensive\n")).toEqual(["expensive"]);
    expect(parseProbe("expensive constrained\n")).toEqual(["expensive", "constrained"]);
  });

  it("can't tell from anything else", () => {
    expect(parseProbe("")).toBeUndefined();
    expect(parseProbe("expensive maybe")).toBeUndefined();
    expect(parseProbe("xcrun: error: invalid active developer path")).toBeUndefined();
  });
});

describe("checkNetwork", () => {
  it("lets a run start on a network that isn't metered", async () => {
    await expect(checkNetwork(answers([]), {})).resolves.toBeUndefined();
  });

  it("stops a run on a phone's hotspot, and says how to run it anyway", async () => {
    const hotspot = () => checkNetwork(answers(["expensive"]), {});
    await expect(hotspot()).rejects.toThrow(RunError);
    await expect(hotspot()).rejects.toThrow(/phone's hotspot.*TEST_ALLOW_METERED=1/);
  });

  it("stops a run with Low Data Mode on", async () => {
    await expect(checkNetwork(answers(["constrained"]), {})).rejects.toThrow("Low Data Mode is on");
  });

  it("lets it start with TEST_ALLOW_METERED=1", async () => {
    const allowed = { TEST_ALLOW_METERED: "1" };
    await expect(checkNetwork(answers(["expensive", "constrained"]), allowed)).resolves.toBeUndefined();
  });

  it("goes on when macOS can't tell", async () => {
    await expect(checkNetwork(answers(undefined), {})).resolves.toBeUndefined();
  });
});
