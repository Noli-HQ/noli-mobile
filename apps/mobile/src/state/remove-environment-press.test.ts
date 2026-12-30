import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Cause from "effect/Cause";
import { describe, expect, it } from "vite-plus/test";

import {
  executeRemoveEnvironmentPress,
  type RemoveEnvironmentOutcome,
  type RemoveEnvironmentPressOutcome,
} from "./remove-environment-press";

describe("executeRemoveEnvironmentPress", () => {
  it("reports forgotten, takenOver, moved, and changed through onOutcome without alerting", async () => {
    const outcomes: RemoveEnvironmentOutcome[] = ["forgotten", "takenOver", "moved", "changed"];
    for (const outcome of outcomes) {
      const seen: Array<{ outcome: RemoveEnvironmentPressOutcome; notice: string | null }> = [];
      let alerted = false;
      await executeRemoveEnvironmentPress({
        machine: "studio",
        confirm: async (onConfirm) => {
          await onConfirm();
        },
        remove: async () => AsyncResult.success(outcome),
        alertNothingDeleted: () => {
          alerted = true;
        },
        options: {
          onOutcome: (reported, notice) => seen.push({ outcome: reported, notice }),
        },
      });
      expect(alerted).toBe(false);
      expect(seen).toHaveLength(1);
      expect(seen[0]!.outcome).toBe(outcome);
      if (outcome === "forgotten") {
        expect(seen[0]!.notice).toBeNull();
      } else {
        expect(seen[0]!.notice).toBeTruthy();
      }
    }
  });

  it("reports cancelled when confirmation is cancelled or dismissed", async () => {
    const seen: Array<{ outcome: RemoveEnvironmentPressOutcome; notice: string | null }> = [];
    await executeRemoveEnvironmentPress({
      machine: "studio",
      confirm: async (_onConfirm, onCancel) => {
        onCancel?.();
      },
      remove: async () => AsyncResult.success("forgotten" as const),
      alertNothingDeleted: () => {},
      options: {
        onOutcome: (reported, notice) => seen.push({ outcome: reported, notice }),
      },
    });
    expect(seen).toEqual([{ outcome: "cancelled", notice: null }]);
  });

  it("reports failed when removeEnvironment returns Failure OR confirm rejects (e.g., readUnsentCounts fails)", async () => {
    const seen1: Array<{ outcome: RemoveEnvironmentPressOutcome; notice: string | null }> = [];
    await executeRemoveEnvironmentPress({
      machine: "studio",
      confirm: async (onConfirm) => {
        await onConfirm();
      },
      remove: async () => AsyncResult.failure(Cause.fail(new Error("boom"))),
      alertNothingDeleted: () => {},
      options: {
        onOutcome: (reported, notice) => seen1.push({ outcome: reported, notice }),
      },
    });
    expect(seen1).toHaveLength(1);
    expect(seen1[0]!.outcome).toBe("failed");
    expect(seen1[0]!.notice).toBeTruthy();

    const seen2: Array<{ outcome: RemoveEnvironmentPressOutcome; notice: string | null }> = [];
    await executeRemoveEnvironmentPress({
      machine: "studio",
      confirm: async () => {
        throw new Error("storage unreadable");
      },
      remove: async () => AsyncResult.success("forgotten" as const),
      alertNothingDeleted: () => {},
      options: {
        onOutcome: (reported, notice) => seen2.push({ outcome: reported, notice }),
      },
    });
    expect(seen2).toHaveLength(1);
    expect(seen2[0]!.outcome).toBe("failed");
    expect(seen2[0]!.notice).toBeTruthy();
  });

  it("preserves default alertNothingDeleted behavior when onOutcome is omitted", async () => {
    const alerts: string[] = [];
    await executeRemoveEnvironmentPress({
      machine: "studio",
      confirm: async (onConfirm) => {
        await onConfirm();
      },
      remove: async () => AsyncResult.success("moved" as const),
      alertNothingDeleted: (notice) => alerts.push(notice),
    });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain("studio");
  });
});
