import { describe, expect, it } from "vitest";
import { getLocalTodayIso, resolveTodayOrFirstDay } from "./date";

const sampleDays = [
  { id: "d-1", date: "2026-10-12" },
  { id: "d-2", date: "2026-10-13" },
  { id: "d-3", date: "2026-10-14" },
];

describe("date utils", () => {
  it("formats local YYYY-MM-DD with zero-padded month and day", () => {
    expect(getLocalTodayIso(new Date(2026, 0, 5, 23, 59, 0))).toBe("2026-01-05");
  });

  it.each<[string, typeof sampleDays, string | null]>([
    ["inside range", sampleDays, "d-2"],
    ["before range", sampleDays, "d-1"],
    ["after range", sampleDays, "d-1"],
    ["empty days", [], null],
  ])("resolveTodayOrFirstDay handles %s", (label, days, expectedId) => {
    const today = label === "inside range" ? "2026-10-13" : label === "before range" ? "2026-10-01" : "2026-10-20";
    expect(resolveTodayOrFirstDay(days, today)?.id ?? null).toBe(expectedId);
  });
});
