import type { FleetUsageBucket } from "@noli/contracts/fleetUsage";
import type { FleetLedger } from "@noli/client-runtime/state/fleet-ledger";
import { BRAILLE_CELL, ICON_DOT_RADIUS } from "@noli/shared/brand/braille";
import { COLUMN_PITCH, meterShareColumns, sparklineLevels } from "@noli/shared/brand/meter";

const DAY = 86_400_000;
const BUCKET_MS: Record<FleetUsageBucket, number> = { hour: 3_600_000, day: DAY, week: DAY * 7 };

/** Keep the server's empty periods. Weeks start on Monday UTC and untilMs is exclusive. */
export function ledgerTrace(
  ledger: Pick<FleetLedger, "sinceMs" | "untilMs" | "points">,
  bucket: FleetUsageBucket,
) {
  const step = BUCKET_MS[bucket];
  const offset = bucket === "week" ? DAY * 4 : 0;
  const first = Math.floor((ledger.sinceMs - offset) / step) * step + offset;
  const turns = new Map(ledger.points.map((point) => [point.startMs, point.turns]));
  const trace = [];
  for (let at = first; at < ledger.untilMs && trace.length < 400; at += step) {
    trace.push({ startMs: at, turns: turns.get(at) ?? 0 });
  }
  return trace;
}

export function traceIndex(x: number, width: number, count: number) {
  if (width <= 0 || count === 0) return null;
  return Math.max(0, Math.min(count - 1, Math.floor((x / width) * count)));
}

/** As in desktop BrailleSparkline's slot stacks, allocate height once per period,
 * then divide its dots among the providers. Tiny shares must not inflate the total. */
export function traceStacks(values: readonly (readonly number[])[], rows: number) {
  const totals = values.map((period) => period.reduce((sum, n) => sum + Math.max(0, n), 0));
  const levels = sparklineLevels(
    totals,
    totals.map((_, i) => i),
    rows,
    Math.max(0, ...totals),
  );
  return values.map((period, i) => meterShareColumns(period, levels[i] ?? 0));
}

/** One native path per ink, independent of sample count. A short round-capped
 * stroke draws a dot without mounting a separate native view for every point. */
export function traceDrawing(
  values: readonly (readonly number[])[],
  width: number,
  height: number,
) {
  if (!values.length || width <= 0 || height <= 0) return null;
  const cells = Math.max(1, Math.min(12, Math.round(height / BRAILLE_CELL.height)));
  const rows = cells * BRAILLE_CELL.rows.length;
  const scale = height / (cells * BRAILLE_CELL.height);
  const slot = width / values.length;
  const pitch = Math.min(COLUMN_PITCH * scale * 0.85, slot);
  const columns = Math.max(1, Math.min(8, 2 * Math.floor((slot / pitch - 0.6) / 2)));
  const radius = Math.min(ICON_DOT_RADIUS * scale, pitch * 0.4);
  const paths = new Map<number, string>();
  traceStacks(values, rows).forEach((shares, period) => {
    const inks = shares.flatMap((count, ink) => Array<number>(count).fill(ink));
    for (let col = 0; col < columns; col++) {
      const x = ((period + 0.5) * slot + (col - (columns - 1) / 2) * pitch).toFixed(2);
      for (let row = 0; row < rows; row++) {
        const ink = inks[row] ?? -1;
        const y =
          height -
          scale * (Math.floor(row / 4) * BRAILLE_CELL.height + BRAILLE_CELL.rows[row % 4]!);
        paths.set(ink, (paths.get(ink) ?? "") + `M${x} ${y.toFixed(2)}h0.01`);
      }
    }
  });
  return { slot, radius, paths: Array.from(paths) };
}
