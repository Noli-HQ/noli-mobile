import { RETIRED_AUTO_MODEL_INSTANCE_ID, type ModelSelection } from "@noli/contracts";

/** Older drafts and outbox entries can still carry this marker. Never offer it as a provider. */
export function isRetiredAutoModel(selection: Pick<ModelSelection, "instanceId">): boolean {
  return selection.instanceId === RETIRED_AUTO_MODEL_INSTANCE_ID;
}
