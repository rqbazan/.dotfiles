import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { findSuites, selectSuites } from "../src/suites.ts";

const found = {
  func: ["shared.bats", "personal.bats", "work.bats", "idempotency.bats", "README.md"],
  e2e: ["apps.bats", "work.bats"],
};

describe("selectSuites", () => {
  it("runs smoke.bats alone without a profile", () => {
    expect(selectSuites("smoke", undefined, found)).toEqual(["smoke.bats"]);
  });

  it("runs func/ for a func run, leaving out the other profile's suite", () => {
    expect(selectSuites("func", "personal", found)).toEqual(["func/idempotency.bats", "func/personal.bats", "func/shared.bats"]);
  });

  it("adds e2e/ on an e2e run", () => {
    expect(selectSuites("e2e", "work", found)).toEqual([
      "func/idempotency.bats",
      "func/shared.bats",
      "func/work.bats",
      "e2e/apps.bats",
      "e2e/work.bats",
    ]);
  });
});

describe("findSuites", () => {
  it("lists this repo's suites", async () => {
    const suites = await findSuites(resolve(import.meta.dirname, "../.."));
    expect(suites.func).toContain("shared.bats");
  });
});
