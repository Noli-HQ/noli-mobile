import { machineIconLabel, machineLookLabel } from "@noli/client-runtime/machine-icon-labels";
import { type KnownMachineIconId, MACHINE_ICONS } from "@noli/contracts/machineIcons";
import { MESH_LOOK_PATH } from "@noli/contracts/mesh";
import { resolveMachineIcon } from "@noli/contracts/server";
import { mSource } from "gt-react-native";
import { describe, expect, it } from "vite-plus/test";

import { LOOK_PATH } from "../../modules/noli-mesh/src/machines";
import { machineGlyph, type MachineIconOwner, machineIconSections } from "./machineIcons";

const ids = Object.keys(MACHINE_ICONS) as KnownMachineIconId[];
const offered = (slot: "icon" | "badge", owner: MachineIconOwner, query = "") =>
  machineIconSections({ slot, owner, query, resolve: mSource }).flatMap((section) => section.icons);

describe("machine icons", () => {
  it("has a drawing of its own for every icon", () => {
    const fallback = machineGlyph("server");
    expect(ids.filter((id) => id !== "server" && machineGlyph(id) === fallback)).toEqual([]);
  });

  it("draws a machine's fallback for an icon this build does not know", () => {
    const icon = resolveMachineIcon({
      environment: { platform: { os: "linux", arch: "x64", machine: "laptop" } },
      settings: { environmentIcon: "from-a-newer-build" },
    });
    expect(icon).toBe("laptop");
    expect(machineGlyph(icon)).toBe(machineGlyph("laptop"));
  });

  it("names an icon and its badge", () => {
    expect(machineLookLabel({ icon: "thinkpad", badge: "ubuntu" }, mSource)).toBe(
      "ThinkPad, Ubuntu",
    );
    expect(machineLookLabel({ icon: "cat", badge: null }, mSource)).toBe("Cat");
    expect(machineIconLabel("mac-studio", mSource)).toBe("Workstation");
  });

  it("offers phone icons to this device only, and only systems as badges", () => {
    const machine = offered("icon", "machine");
    expect(machine).not.toContain("iphone");
    expect(machine).not.toContain("android");
    expect(machine).toContain("cat");
    const device = offered("icon", "device");
    expect(device.slice(0, 4)).toEqual(["iphone", "ipad", "android-phone", "android-tablet"]);
    expect(device).not.toContain("android");
    expect(offered("badge", "machine")).toContain("ubuntu");
    expect(offered("badge", "machine")).not.toContain("android");
    expect(offered("badge", "machine")).not.toContain("cat");
    expect(offered("badge", "device")).toContain("android");
  });

  it("finds an icon by its translated name, its English one and its extra terms", () => {
    expect(offered("icon", "machine", "ThinkP")).toContain("thinkpad");
    expect(offered("icon", "machine", "notebook")).toContain("laptop");
    expect(offered("icon", "machine", "no such icon")).toEqual([]);
    const translated = machineIconSections({
      slot: "icon",
      owner: "machine",
      query: "werkstation",
      resolve: ((message: unknown) =>
        mSource(message as string) === "Workstation" ? "Werkstation" : "") as typeof mSource,
    });
    expect(translated.flatMap((section) => section.icons)).toEqual(["mac-studio"]);
  });
});

describe("the look path", () => {
  it("is the one the servers answer on", () => {
    expect(LOOK_PATH).toBe(MESH_LOOK_PATH);
  });
});
