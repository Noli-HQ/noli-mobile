import type { NavigationState } from "@react-navigation/native";
import { describe, expect, it } from "vite-plus/test";

import {
  restoreSettingsLinkState,
  selectedSettingsSidebarPage,
  settingsLinkAction,
} from "./settings-navigation";

describe("settings-navigation Mesh child links & sidebar selection", () => {
  it("inserts SettingsEnvironments beneath cold deep links to SettingsMeshRemote and SettingsEnvironmentDetail", () => {
    const remoteState = restoreSettingsLinkState(
      { routes: [{ name: "SettingsMeshRemote" }] },
      "SettingsEnvironments",
    );
    expect(remoteState?.routes.map((r) => r.name)).toEqual([
      "Settings",
      "SettingsEnvironments",
      "SettingsMeshRemote",
    ]);
    expect(remoteState?.index).toBe(2);

    const detailState = restoreSettingsLinkState(
      { routes: [{ name: "SettingsEnvironmentDetail", params: { environmentId: "env-1" } }] },
      "SettingsEnvironments",
    );
    expect(detailState?.routes.map((r) => r.name)).toEqual([
      "Settings",
      "SettingsEnvironments",
      "SettingsEnvironmentDetail",
    ]);
  });

  it("inserts SettingsEnvironments on warm deep links and reuses an existing parent route key", () => {
    const current = {
      key: "root-stack",
      index: 2,
      routeNames: ["Home", "Settings", "SettingsEnvironments", "SettingsMeshRemote"],
      stale: false,
      type: "stack",
      routes: [
        { key: "home-1", name: "Home" },
        { key: "settings-1", name: "Settings" },
        { key: "mesh-existing-key", name: "SettingsEnvironments" },
      ],
    } as unknown as NavigationState;

    const action = settingsLinkAction({ routes: [{ name: "SettingsMeshRemote" }] }, current);
    expect(action?.type).toBe("RESET");
    expect(action?.payload.routes.map((r) => r.name)).toEqual([
      "Home",
      "Settings",
      "SettingsEnvironments",
      "SettingsMeshRemote",
    ]);
    expect(action?.payload.routes[2]?.key).toBe("mesh-existing-key");
  });

  it("maps direct Mesh child routes to SettingsEnvironments while preserving Maintenance on ordinary pushes", () => {
    expect(
      selectedSettingsSidebarPage([
        { name: "Home" },
        { name: "Settings" },
        { name: "SettingsMeshRemote" },
      ]),
    ).toBe("SettingsEnvironments");

    expect(
      selectedSettingsSidebarPage([
        { name: "Home" },
        { name: "Settings" },
        { name: "SettingsMeshMachineDetail" },
      ]),
    ).toBe("SettingsEnvironments");

    expect(
      selectedSettingsSidebarPage([
        { name: "Home" },
        { name: "Settings" },
        { name: "SettingsEnvironmentMaintenance" },
        { name: "SettingsEnvironmentDetail" },
      ]),
    ).toBe("SettingsEnvironmentMaintenance");
  });
});
