import { AUTO_EFFORT_CHOICE_ID } from "@noli/contracts/autoSelection";
import type { ProviderOptionDescriptor } from "@noli/contracts/model";
import { DEFAULT_VARIANT_CHOICE_ID } from "@noli/shared/model";
import { describe, expect, it } from "vite-plus/test";
import { effortMeterRank, runEffortRank } from "./effortMeter";

const select = (ids: string[]): ProviderOptionDescriptor => ({
  id: "agent-effort",
  role: "reasoning",
  type: "select",
  label: "Reasoning",
  options: ids.map((id) => ({ id, label: id })),
});

describe("desktop effort ranks", () => {
  it("keeps named levels on the same steps across models with different scales", () => {
    const levels = ["minimal", "low", "medium", "high", "xhigh", "max"];
    const descriptor = select(levels);
    expect(levels.map((value) => effortMeterRank(descriptor, value))).toEqual([1, 2, 3, 4, 5, 6]);
    expect(effortMeterRank(select(["low", "high"]), "low")).toBe(2);
    expect(effortMeterRank(select(["low", "high"]), "ultrathink")).toBe(6);
  });

  it("reserves the wand for Auto and an empty cell for Default", () => {
    const descriptor = select(["default", AUTO_EFFORT_CHOICE_ID, "low", "high"]);
    expect(effortMeterRank(descriptor, AUTO_EFFORT_CHOICE_ID)).toBeUndefined();
    expect(effortMeterRank(descriptor, "default")).toBe(0);
    expect(effortMeterRank(descriptor, DEFAULT_VARIANT_CHOICE_ID)).toBe(0);
  });

  it("spreads custom scales in either order, ignoring workflow and automatic choices", () => {
    const levels = ["off", "begin", "continue", "review", "ultracode", AUTO_EFFORT_CHOICE_ID];
    for (const descriptor of [select(levels), select(levels.toReversed())]) {
      expect(levels.map((value) => effortMeterRank(descriptor, value))).toEqual([
        0,
        2,
        4,
        6,
        5,
        undefined,
      ]);
    }
  });

  it("never gives a meter to other options or a missing choice", () => {
    const descriptor = select(["low", "high"]);
    expect(
      effortMeterRank({ id: "mode", label: "Mode", type: "select", options: [] }, "high"),
    ).toBeUndefined();
    expect(effortMeterRank(descriptor, null)).toBeUndefined();
    expect(effortMeterRank(descriptor, "custom")).toBeUndefined();
    expect(effortMeterRank(undefined, "low")).toBeUndefined();
  });
});

describe("timeline effort", () => {
  it("draws the chosen level, including custom levels, instead of the picker’s Auto", () => {
    const descriptor = select(["basic", "deep", "maximum"]);
    const options = [{ id: descriptor.id, value: AUTO_EFFORT_CHOICE_ID }];
    expect(runEffortRank([descriptor], options, "deep")).toBe(4);
    expect(runEffortRank([descriptor], options, undefined)).toBe(0);
    expect(runEffortRank([], options, "max")).toBe(6);
  });

  it("reads explicit effort when a linked machine’s model is no longer available", () => {
    const options = [
      { id: "thinking", value: true },
      { id: "effort", value: "high" },
    ];
    expect(runEffortRank([], options, undefined)).toBe(4);
    expect(runEffortRank([], undefined, undefined)).toBe(0);
  });
});
