import {
  type AtomCommandResult,
  squashAtomCommandFailure,
} from "@noli/client-runtime/state/runtime";
import { msg } from "gt-react-native";

import { describeProblem } from "../features/mesh/problems";
import { m, type MessageResolver } from "../i18n/messages";

export type RemoveEnvironmentOutcome = "forgotten" | "takenOver" | "moved" | "changed";
export type RemoveEnvironmentPressOutcome = RemoveEnvironmentOutcome | "cancelled" | "failed";

export interface RemoveEnvironmentPressOptions {
  readonly onOutcome?: (outcome: RemoveEnvironmentPressOutcome, notice: string | null) => void;
}

export function describeRemoveEnvironmentFailure(
  error: unknown,
  resolve: MessageResolver = m,
): string {
  const problem = describeProblem("forget", error, resolve);
  return [problem.title, problem.detail].filter(Boolean).join(". ");
}

export function removeEnvironmentOutcomeNotice(
  machine: string,
  outcome: RemoveEnvironmentOutcome,
  resolve: MessageResolver = m,
): string | null {
  switch (outcome) {
    case "takenOver":
      return resolve(
        msg`Another machine took that environment back meanwhile, so nothing was deleted.`,
      );
    case "moved":
      return resolve(
        msg`${{ machine }} moved to another environment meanwhile, so nothing was deleted. Forget it again to see what that deletes.`,
      );
    case "changed":
      return resolve(msg`That environment changed meanwhile, so nothing was deleted.`);
    case "forgotten":
      return null;
  }
}

/**
 * Runs the legacy environment-keyed Forget confirmation flow, forwarding all terminal outcomes
 * (`forgotten`, `takenOver`, `moved`, `changed`, `cancelled`, `failed`) when `onOutcome` is
 * supplied, and preserving the legacy `Dialog.alert` behavior when `onOutcome` is omitted.
 */
export function executeRemoveEnvironmentPress(input: {
  readonly machine: string;
  readonly confirm: (onConfirm: () => Promise<void>, onCancel?: () => void) => Promise<void>;
  readonly remove: () => Promise<AtomCommandResult<RemoveEnvironmentOutcome, unknown>>;
  readonly alertNothingDeleted: (notice: string) => void;
  readonly options?: RemoveEnvironmentPressOptions;
  readonly resolve?: MessageResolver;
}): Promise<void> {
  const resolve = input.resolve ?? m;
  const onOutcome = input.options?.onOutcome;
  const pending = input.confirm(
    async () => {
      const result = await input.remove();
      if (result._tag !== "Success") {
        onOutcome?.(
          "failed",
          describeRemoveEnvironmentFailure(squashAtomCommandFailure(result), resolve),
        );
        return;
      }
      const outcome = result.value;
      const notice = removeEnvironmentOutcomeNotice(input.machine, outcome, resolve);
      if (onOutcome) {
        onOutcome(outcome, notice);
        return;
      }
      if (notice !== null) input.alertNothingDeleted(notice);
    },
    onOutcome ? () => onOutcome("cancelled", null) : undefined,
  );
  if (onOutcome) {
    return pending.catch((error: unknown) => {
      onOutcome("failed", describeRemoveEnvironmentFailure(error, resolve));
    });
  }
  return pending;
}
