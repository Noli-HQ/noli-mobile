import { RETIRED_AUTO_MODEL_INSTANCE_ID } from "@noli/contracts/autoSelection";
import type { ModelSelection } from "@noli/contracts/modelSelection";

/** Older drafts and outbox entries can still carry this marker. Never offer it as a provider. */
export function isRetiredAutoModel(selection: Pick<ModelSelection, "instanceId">): boolean {
  return selection.instanceId === RETIRED_AUTO_MODEL_INSTANCE_ID;
}
