import { toolGroupSummaryIconName } from "@noli/client-runtime/work-log/entry-icon";
import type { ToolGroupSummaryKind } from "@noli/client-runtime/work-log/presentation";
import type { ThreadFeedActivity } from "@noli/client-runtime/work-log/thread-feed";
import { LIVE_TOOL_SCAN } from "@noli/shared/brand/glyphs";

// The same four desktop fallback icons stand for braille tool letters on phone and desktop.
export function workGroupSymbol(kind: ToolGroupSummaryKind) {
  const icon = toolGroupSummaryIconName(kind);
  switch (icon) {
    case "eye":
      return { toolLetter: "read" } as const;
    case "square-pen":
      return { toolLetter: "edit" } as const;
    case "terminal":
      return { toolLetter: "command" } as const;
    case "search":
      return { toolLetter: "search" } as const;
    case "bot":
      return "ghost";
    case "device":
    case "noli-code":
    case "pull-request":
    case "brain":
      return icon;
    case "browser":
    case "computer":
      return "computer";
    case "globe":
      return { ios: "globe", android: "public" } as const;
    case "wrench":
      return { ios: "wrench", android: "build" } as const;
    case "zap":
      return { ios: "bolt", android: "bolt" } as const;
    default:
      return { ios: "hammer", android: "construction" } as const;
  }
}

/** Approval prompts, thoughts and notices can be live too. Only tool calls get the scan. */
export function isScanningTool(type: ThreadFeedActivity["projectedItem"]["item"]["type"]) {
  return (
    type === "command_execution" ||
    type === "file_change" ||
    type === "file_search" ||
    type === "web_search" ||
    type === "dynamic_tool"
  );
}

export const SCAN_DOT_PITCH = 4;
export const SCAN_BAND_WIDTH = 48;

/** Step a lit band along the existing dots. Never slide the dots themselves. */
export function scanBandOffset(timeMs: number, width: number): number {
  "worklet";
  const step = Math.floor(
    ((timeMs % LIVE_TOOL_SCAN.durationMs) * LIVE_TOOL_SCAN.steps) / LIVE_TOOL_SCAN.durationMs,
  );
  const distance = ((width + SCAN_BAND_WIDTH) * step) / LIVE_TOOL_SCAN.steps;
  return Math.round(distance / SCAN_DOT_PITCH) * SCAN_DOT_PITCH - SCAN_BAND_WIDTH;
}
