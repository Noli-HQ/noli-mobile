import { expect, it } from "vite-plus/test";
import { ledgerTrace, traceDrawing, traceIndex, traceStacks } from "./usageTrace";

it("aligns partial weeks to UTC Monday, keeps the gap and excludes the end", () => {
  const monday = Date.UTC(2026, 11, 7);
  const week = 7 * 86400000;
  expect(
    ledgerTrace(
      {
        sinceMs: monday + 1,
        untilMs: monday + 3 * week,
        points: [
          { startMs: monday, turns: 2 },
          { startMs: monday + 2 * week, turns: 9 },
        ],
      },
      "week",
    ),
  ).toEqual([
    { startMs: monday, turns: 2 },
    { startMs: monday + week, turns: 0 },
    { startMs: monday + 2 * week, turns: 9 },
  ]);
});
it("keeps empty hours and partial days", () => {
  expect(ledgerTrace({ sinceMs: 1, untilMs: 3600001, points: [] }, "hour")).toHaveLength(2);
  expect(ledgerTrace({ sinceMs: 1, untilMs: 3600001, points: [] }, "day")).toHaveLength(1);
});
it("preserves the total height across providers and a nonzero floor", () => {
  expect(
    traceStacks(
      [
        [1, 99],
        [50, 0],
        [0, 0],
        [0, 0.1],
        [1, 1],
      ],
      10,
    ),
  ).toEqual([
    [1, 9],
    [5, 0],
    [0, 0],
    [0, 1],
    [1, 0],
  ]);
});
it("uses one path per ink and a fixed slot per day, even on a narrow screen", () => {
  const values = Array.from({ length: 90 }, (_, i) => [i, 90 - i]);
  const drawing = traceDrawing(values, 270, 144)!;
  expect(drawing.slot).toBe(3);
  expect(drawing.paths).toHaveLength(2);
  expect(drawing.radius).toBeLessThan(1.5);
  expect(traceDrawing([], 0, 0)).toBeNull();
  expect(traceDrawing([[0]], 40, 18)?.paths[0]?.[0]).toBe(-1);
});
it("uses the drawn period at both edges and a slot boundary", () => {
  expect(traceIndex(12, 0, 7)).toBeNull();
  expect(traceIndex(-4, 300, 30)).toBe(0);
  expect(traceIndex(10, 300, 30)).toBe(1);
  expect(traceIndex(300, 300, 30)).toBe(29);
});
