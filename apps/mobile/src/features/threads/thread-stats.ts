import { createThreadStatsAtomFamily } from "@noli/client-runtime/state/thread-stats";
import { AuthOrchestrationReadScope } from "@noli/contracts/auth";
import type { ScopedThreadRef } from "@noli/contracts/environment";

import { connectionAtomRuntime } from "../../connection/runtime";
import { useEnvironmentServerConfig } from "../../state/entities";
import { useEnvironmentConnection } from "../../state/presentation";
import { useEnvironmentQuery } from "../../state/query";
import { useEnvironmentScope } from "../../state/session";
import { threadStatsReading, threadStatsRequest } from "./thread-token-usage";

const threadStats = createThreadStatsAtomFamily(connectionAtomRuntime);

/** Mounted only while viewing a saved thread's usage. Older hosts still provide context locally. */
export function useThreadStats(target: ScopedThreadRef) {
  const canRead = useEnvironmentScope(target.environmentId, AuthOrchestrationReadScope);
  const config = useEnvironmentServerConfig(target.environmentId);
  const request = threadStatsRequest(target, canRead, config?.environment.capabilities.threadStats);
  const offline = useEnvironmentConnection(target.environmentId).connection?.phase !== "connected";
  const query = useEnvironmentQuery(request && !offline ? threadStats(request) : null);
  const display = threadStatsReading(
    target.threadId,
    request && query.isSuccess ? query.data : null,
  );
  return {
    ...display,
    offline,
    pending: request !== null && !offline && !query.isSuccess && query.error === null,
    failed: request !== null && (query.error !== null || display.mismatch),
  };
}
