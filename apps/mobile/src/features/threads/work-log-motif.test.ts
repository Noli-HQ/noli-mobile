import { LIVE_TOOL_SCAN } from "@noli/shared/brand/glyphs";
import { describe, expect, it } from "vite-plus/test";
import {
  SCAN_BAND_WIDTH,
  SCAN_DOT_PITCH,
  isScanningTool,
  scanBandOffset,
  workGroupSymbol,
} from "./work-log-motif";

describe("work-log group glyphs", () => {
  it("uses desktop's read, edit, command and local search letters, keeping web searches distinct", () => {
    expect(workGroupSymbol("read")).toEqual({ toolLetter: "read" });
    expect(workGroupSymbol("edit")).toEqual({ toolLetter: "edit" });
    expect(workGroupSymbol("command")).toEqual({ toolLetter: "command" });
    expect(workGroupSymbol("file-search")).toEqual({ toolLetter: "search" });
    expect(workGroupSymbol("code-search")).toEqual({ toolLetter: "search" });
    expect(workGroupSymbol("search")).toEqual({ ios: "globe", android: "public" });
  });

  it("preserves source-specific marks and the agent ghost", () => {
    expect(workGroupSymbol("thread-create")).toBe("noli-code");
    expect(workGroupSymbol("watch-pr")).toBe("pull-request");
    expect(workGroupSymbol("agent-tool")).toBe("ghost");
    expect(workGroupSymbol("reasoning")).toBe("brain");
  });
});

describe("live tool scan", () => {
  it("only scans tools", () => {
    expect(isScanningTool("command_execution")).toBe(true);
    expect(isScanningTool("file_change")).toBe(true);
    expect(isScanningTool("file_search")).toBe(true);
    expect(isScanningTool("web_search")).toBe(true);
    expect(isScanningTool("dynamic_tool")).toBe(true);
    expect(isScanningTool("reasoning")).toBe(false);
    expect(isScanningTool("compaction")).toBe(false);
    expect(isScanningTool("notification")).toBe(false);
    expect(isScanningTool("approval_request")).toBe(false);
  });

  it("steps a fixed band on the dot pitch and starts over exactly when desktop does", () => {
    const { durationMs, steps } = LIVE_TOOL_SCAN;
    const width = 223.5;
    const frames = Array.from({ length: durationMs }, (_, ms) => scanBandOffset(ms, width));
    expect(new Set(frames).size).toBe(steps);
    expect(frames[0]).toBe(-SCAN_BAND_WIDTH);
    expect(frames[Math.floor(durationMs / steps)]).toBe(frames[0]);
    expect(frames[Math.ceil(durationMs / steps)]).toBeGreaterThan(frames[0]!);
    expect(frames.every((x) => x % SCAN_DOT_PITCH === 0)).toBe(true);
    expect(scanBandOffset(durationMs, width)).toBe(frames[0]);
    expect(scanBandOffset(durationMs * 1.5, width)).toBe(frames[durationMs / 2]);
  });
});
