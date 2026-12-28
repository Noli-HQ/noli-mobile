import { expect, it } from "vite-plus/test";
import { formatPlanRatio, formatUsageCost } from "./usageAmounts";

it("reports sub-cent values and does not round lower bounds up", () => {
  expect(formatUsageCost(1, "en", false)).toBe("$0.000001");
  expect(formatUsageCost(19_999, "en", true)).toBe("$0.01");
  expect(formatUsageCost(19_999, "en", false)).toBe("$0.02");
  expect(formatPlanRatio(1.999, "en", true)).toBe("≥1.99×");
  expect(formatPlanRatio(0.00033, "en", false)).toBe("0.00033×");
  expect(formatPlanRatio(4.62, "de", false)).toBe("4,62×");
});
