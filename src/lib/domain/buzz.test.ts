import { describe, expect, it } from "vitest";

import { hourlyBuzz } from "./buzz";

const H = 60 * 60_000;
const NOW = Date.UTC(2026, 9, 21, 14, 40);
const hoursAgo = (h: number) => NOW - h * H;

describe("hourlyBuzz", () => {
  it("has nothing to draw without messages", () => {
    expect(hourlyBuzz([], NOW, 14)).toEqual({ buzz: [] });
  });

  it("ends at the hour of the read, not at the newest message", () => {
    // The MINT case: a thin name last mentioned weeks ago.
    const r = hourlyBuzz(
      [hoursAgo(4 * 24 * 7), hoursAgo(4 * 24 * 7 + 1)],
      NOW,
      14,
    );

    expect(r.buzz).toHaveLength(14);
    expect(r.buzz.at(-1)?.date).toBe("2026-10-21T14:00:00.000Z");
    expect(r.buzz.every((b) => b.count === 0)).toBe(true);
  });

  it("states no trend when nothing was posted in the hours before the latest", () => {
    const stale = hourlyBuzz([hoursAgo(700)], NOW, 14);
    expect(stale.buzzDelta).toBeUndefined();

    // One message this hour after thirteen silent ones is still not a rate.
    expect(
      hourlyBuzz([hoursAgo(700), hoursAgo(0.1)], NOW, 14).buzzDelta,
    ).toBeUndefined();
  });

  it("compares the latest hour with the mean of the ones before it", () => {
    const stamps = [
      hoursAgo(2.5),
      hoursAgo(1.5),
      hoursAgo(0.2),
      hoursAgo(0.1),
      hoursAgo(0.05),
    ];
    const r = hourlyBuzz(stamps, NOW, 14);

    expect(r.buzz.map((b) => b.count)).toEqual([1, 1, 3]);
    expect(r.buzzDelta).toBe(200);
  });

  it("keeps quiet hours inside the sample as zeros", () => {
    const r = hourlyBuzz([hoursAgo(3.5), hoursAgo(0.5)], NOW, 14);

    expect(r.buzz.map((b) => b.count)).toEqual([1, 0, 0, 1]);
  });

  it("never reaches back past the oldest message", () => {
    expect(hourlyBuzz([hoursAgo(0.2)], NOW, 14).buzz).toHaveLength(1);
  });

  it("measures the span from the oldest message to the read", () => {
    expect(
      hourlyBuzz([hoursAgo(30), hoursAgo(20)], NOW, 14).spanHours,
    ).toBeCloseTo(30);
  });

  it("keeps a message stamped after the read rather than dropping it", () => {
    const r = hourlyBuzz([hoursAgo(1), NOW + 2 * H], NOW, 14);

    expect(r.buzz.at(-1)?.count).toBe(1);
    expect(r.buzz.reduce((sum, b) => sum + b.count, 0)).toBe(2);
  });
});
