import { STATUS_GLYPHS } from "@noli/shared/brand/glyphs";
import { BrailleGlyph, IdlePair } from "../../components/brand/BrailleGlyph";
import { BrailleSpinner } from "../../components/brand/BrailleSpinner";
import type { SubagentRowTone } from "./threadAgentsPresentation";

export const SUBAGENT_TONE_TEXT_CLASS = {
  working: "text-instrument-lit-ink",
  completed: "text-success",
  failed: "text-danger-foreground",
  stopped: "text-foreground-muted",
} as const satisfies Record<SubagentRowTone, string>;

export function SubagentStatusDot({
  tone,
  placement = "inline",
}: {
  readonly tone: SubagentRowTone;
  readonly placement?: "inline" | "sheet";
}) {
  const size = placement === "sheet" ? 16 : 13;
  const tintColorClassName = SUBAGENT_TONE_TEXT_CLASS[tone];
  if (tone === "working")
    return <BrailleSpinner size={size} running tintColorClassName={tintColorClassName} />;
  if (tone === "stopped") return <IdlePair size={size} tintColorClassName={tintColorClassName} />;
  return (
    <BrailleGlyph
      pattern={tone === "completed" ? STATUS_GLYPHS.done : STATUS_GLYPHS.failed}
      size={size}
      tintColorClassName={tintColorClassName}
    />
  );
}
