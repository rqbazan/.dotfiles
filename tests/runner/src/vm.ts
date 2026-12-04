// The throwaway VM: Tart, and the disk mise's cache gets.
import { execa } from "execa";
import { RunError } from "./output.ts";

// macOS runs at most two macOS VMs at once, and a third one never gets an IP.
export const MAX_MACOS_VMS = 2;

// Runs tart with the given arguments and returns what it prints.
export type Tart = (args: string[]) => Promise<string>;
export const tart: Tart = async (args) => (await execa("tart", args)).stdout;

type Listed = { Name: string; Running: boolean };
type Details = { OS?: string };

// The local macOS VMs running now, by name.
export async function runningMacosVms(run: Tart = tart): Promise<string[]> {
  const listed = JSON.parse(await run(["list", "--source", "local", "--format", "json"])) as Listed[];
  const names: string[] = [];
  for (const vm of listed.filter((each) => each.Running)) {
    let details: Details;
    try {
      details = JSON.parse(await run(["get", vm.Name, "--format", "json"])) as Details;
    } catch {
      continue; // deleted since the list
    }
    if (details.OS === "darwin") names.push(vm.Name);
  }
  return names;
}

// Stops the run before cloning when another macOS VM couldn't start.
export async function checkRoomForAVm(run: Tart = tart): Promise<void> {
  const running = await runningMacosVms(run);
  if (running.length >= MAX_MACOS_VMS) {
    throw new RunError(
      `${running.length} macOS VMs are running already (${running.join(", ")}), and macOS runs at most ` +
        `${MAX_MACOS_VMS}: wait for one to end (tart list)`,
    );
  }
}

// The size of each VM's disk. The base image's 50 GB leave macOS 27 about 11 GB free, less than the apps take; macOS
// grows into a bigger disk at boot. Tart's disks are sparse: this Mac gives only what the VM writes.
export const VM_DISK_GB = 80;

// A disk of its own for mise's cache, so the app installers it keeps (about 6 GB) stay off the VM's disk. A sparse
// image takes only what's written, and goes away with the VM. It's formatted here, so the guest mounts it at boot:
// a blank disk makes macOS ask what to do with it.
export async function makeCacheDisk(path: string): Promise<void> {
  await execa("mkfile", ["-n", "40g", path]);
  const attached = await execa("hdiutil", ["attach", "-imagekey", "diskimage-class=CRawDiskImage", "-nomount", path]);
  const device = attached.stdout.split("\n")[0]?.split(/\s+/)[0];
  if (!device) throw new RunError("could not attach the disk for mise's cache");
  try {
    await execa("diskutil", ["eraseDisk", "APFS", "MiseCache", "GPT", device]);
  } catch {
    throw new RunError("could not format the disk for mise's cache");
  } finally {
    await execa("hdiutil", ["detach", device], { reject: false });
  }
}
