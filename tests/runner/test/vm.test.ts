import { describe, expect, it } from "vitest";
import { RunError } from "../src/output.ts";
import { checkRoomForAVm, runningMacosVms, type Tart } from "../src/vm.ts";

// A tart that answers `list` and `get` from the VMs given; a VM missing from `os` was deleted after the list.
function fakeTart(vms: { name: string; running: boolean }[], os: Record<string, string>): Tart {
  return async (args) => {
    if (args[0] === "list") return JSON.stringify(vms.map((vm) => ({ Name: vm.name, Running: vm.running })));
    const name = args[1] ?? "";
    if (args[0] === "get" && name in os) return JSON.stringify({ OS: os[name] });
    throw new Error(`no VM ${name}`);
  };
}

describe("runningMacosVms", () => {
  it("counts the running macOS VMs only", async () => {
    const tart = fakeTart(
      [
        { name: "neo-base", running: false },
        { name: "neo-func-personal-1", running: true },
        { name: "ubuntu", running: true },
        { name: "gone", running: true },
      ],
      { "neo-base": "darwin", "neo-func-personal-1": "darwin", ubuntu: "linux" },
    );
    expect(await runningMacosVms(tart)).toEqual(["neo-func-personal-1"]);
  });
});

describe("checkRoomForAVm", () => {
  it("lets a run start next to one macOS VM", async () => {
    await expect(checkRoomForAVm(fakeTart([{ name: "a", running: true }], { a: "darwin" }))).resolves.toBeUndefined();
  });

  it("stops a run while two macOS VMs run, and names them", async () => {
    const two = fakeTart(
      [
        { name: "a", running: true },
        { name: "b", running: true },
      ],
      { a: "darwin", b: "darwin" },
    );
    await expect(checkRoomForAVm(two)).rejects.toThrow(RunError);
    await expect(checkRoomForAVm(two)).rejects.toThrow("2 macOS VMs are running already (a, b)");
  });
});
