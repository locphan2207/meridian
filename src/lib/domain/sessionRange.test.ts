import { describe, expect, it } from "vitest";
import { sessionRange } from "./sessionRange";

const bar = (
  iso: string,
  open: number,
  high: number,
  low: number,
  session?: "pre" | "post",
) => ({
  date: iso,
  open,
  high,
  low,
  ...(session ? { session } : {}),
});

/** Wednesday 4 November 2026, Eastern: 09:30, 09:35, 15:55, and the hours either side. */
const day = [
  bar("2026-11-04T13:00:00Z", 64, 70, 60, "pre"),
  bar("2026-11-04T14:30:00Z", 66, 66.5, 65.8),
  bar("2026-11-04T14:35:00Z", 66.2, 67.4, 66.1),
  bar("2026-11-04T20:55:00Z", 67.3, 67.6, 67),
  bar("2026-11-04T22:00:00Z", 67.5, 71, 59, "post"),
];

describe("sessionRange", () => {
  it("opens on the first regular bar and spans the regular bars alone", () => {
    expect(sessionRange(day, 67.5, "2026-11-04")).toEqual({
      open: 66,
      high: 67.6,
      low: 65.8,
    });
  });

  it("widens the range by a price newer than the read", () => {
    expect(sessionRange(day, 68.1, "2026-11-04")).toEqual({
      open: 66,
      high: 68.1,
      low: 65.8,
    });
    expect(sessionRange(day, 65.2, "2026-11-04")).toEqual({
      open: 66,
      high: 67.6,
      low: 65.2,
    });
  });

  it("is absent for another session's bars, or none", () => {
    expect(sessionRange(day, 67.5, "2026-11-05")).toBeUndefined();
    expect(sessionRange([], 67.5, "2026-11-04")).toBeUndefined();
    expect(sessionRange(undefined, 67.5, "2026-11-04")).toBeUndefined();
  });

  it("is absent with only pre-market bars: a pre-market is not a range", () => {
    expect(sessionRange(day.slice(0, 1), 67.5, "2026-11-04")).toBeUndefined();
  });

  it("is absent with no day to check the bars against", () => {
    expect(sessionRange(day, 67.5, undefined)).toBeUndefined();
  });
});
