import { describe, expect, it } from "vitest";

import { rsi } from "./indicators";
import {
  alignClosings,
  beta,
  mean,
  percentileRank,
  realisedVol,
  returns,
  rollingVol,
  sma,
  stdev,
  trailingReturn,
} from "./stats";

/**
 * The statistics behind the checks, the IV rank and the screener's columns.
 *
 * The theme running through these: **too little history returns `undefined`,
 * never a number computed from what happened to be there.** A 20-day mean of
 * six days is not a 20-day mean, and the version this replaced had no way to
 * express that because its price series was generated to whatever length was
 * asked for.
 */

const ramp = (n: number, from: number, step: number) =>
  Array.from({ length: n }, (_, i) => from + i * step);

describe("returns", () => {
  it("is one shorter than the series it came from", () => {
    expect(returns([100, 110, 121])).toHaveLength(2);
  });

  it("computes simple period returns", () => {
    const [first, second] = returns([100, 110, 121]);
    expect(first).toBeCloseTo(0.1);
    expect(second).toBeCloseTo(0.1);
  });

  it("skips a zero close rather than dividing by it", () => {
    expect(returns([0, 100]).every(Number.isFinite)).toBe(true);
  });
});

describe("mean and stdev", () => {
  it("averages", () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
  });

  it("has no deviation without at least two samples", () => {
    expect(stdev([5])).toBe(0);
    expect(stdev([])).toBe(0);
  });

  /* n−1, because these are samples of a process rather than a population. */
  it("uses the sample denominator", () => {
    // Population sd of [2,4] is 1; sample sd is √2.
    expect(stdev([2, 4])).toBeCloseTo(Math.SQRT2);
  });
});

describe("sma", () => {
  it("refuses a mean it does not have the history for", () => {
    expect(sma(ramp(19, 100, 1), 20)).toBeUndefined();
    expect(sma(ramp(20, 100, 1), 20)).toBeDefined();
  });

  it("averages only the last period", () => {
    expect(sma([1, 1, 1, 10, 20, 30], 3)).toBe(20);
  });
});

describe("realisedVol", () => {
  it("needs a full window plus the bar that seeds the first return", () => {
    expect(realisedVol(ramp(30, 100, 1), 30)).toBeUndefined();
    expect(realisedVol(ramp(31, 100, 1), 30)).toBeDefined();
  });

  /*
   * Annualised as a fraction — the same units implied vol is quoted in. The
   * two are only comparable if they are scaled the same way, which is what
   * makes the IV-vs-realised rank meaningful at all.
   */
  it("returns a fraction, not a percentage", () => {
    const noisy = Array.from(
      { length: 200 },
      (_, i) => 100 * (1 + 0.02 * Math.sin(i)),
    );
    const vol = realisedVol(noisy, 30);
    expect(vol).toBeDefined();
    expect(vol!).toBeGreaterThan(0);
    expect(vol!).toBeLessThan(5);
  });

  it("is flat for a series that never moves", () => {
    expect(realisedVol(Array(60).fill(100), 30)).toBeCloseTo(0);
  });
});

describe("rollingVol", () => {
  it("yields one observation per completed window", () => {
    // 100 closes -> 99 returns -> 99 − 30 + 1 windows.
    expect(rollingVol(ramp(100, 100, 1), 30)).toHaveLength(70);
  });

  it("is empty when the series is shorter than one window", () => {
    expect(rollingVol(ramp(10, 100, 1), 30)).toHaveLength(0);
  });
});

describe("percentileRank", () => {
  it("places a value inside a sample", () => {
    expect(percentileRank(5, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toBe(50);
    expect(percentileRank(0, [1, 2, 3, 4])).toBe(0);
    expect(percentileRank(99, [1, 2, 3, 4])).toBe(100);
  });

  it("has no rank against an empty sample", () => {
    expect(percentileRank(5, [])).toBeUndefined();
  });
});

describe("beta", () => {
  /*
   * Sixty paired sessions minimum. Below that the covariance is noise wearing
   * a decimal point, and a beta is one of the figures a reader is least likely
   * to sanity-check.
   */
  it("refuses to compute on too few paired sessions", () => {
    const short = returns(ramp(40, 100, 1));
    expect(beta(short, short)).toBeUndefined();
  });

  it("is 1 for a series against itself", () => {
    const r = returns(
      Array.from({ length: 200 }, (_, i) => 100 + Math.sin(i) * 5),
    );
    expect(beta(r, r)).toBeCloseTo(1);
  });

  it("is 2 for a series that moves twice as hard", () => {
    const bench = returns(
      Array.from({ length: 200 }, (_, i) => 100 + Math.sin(i) * 5),
    );
    const levered = bench.map((x) => x * 2);
    expect(beta(levered, bench)).toBeCloseTo(2);
  });

  it("has no answer when the benchmark never moved", () => {
    const flat = Array(200).fill(0);
    const asset = returns(
      Array.from({ length: 201 }, (_, i) => 100 + Math.sin(i)),
    );
    expect(beta(asset, flat)).toBeUndefined();
  });
});

describe("trailingReturn", () => {
  it("measures over the sessions it names", () => {
    expect(trailingReturn([100, 100, 100, 100, 100, 110], 5)).toBeCloseTo(10);
  });

  it("is absent when the window is longer than the history", () => {
    expect(trailingReturn([100, 110], 5)).toBeUndefined();
  });
});

describe("alignClosings", () => {
  /*
   * A holiday one exchange takes and the other does not would otherwise shift
   * every subsequent pair by a day and quietly produce a beta near zero.
   */
  it("reduces two series to the sessions they share", () => {
    const a = [
      { date: "2026-01-02", close: 1 },
      { date: "2026-01-03", close: 2 },
      { date: "2026-01-05", close: 3 },
    ];
    const b = [
      { date: "2026-01-02", close: 10 },
      { date: "2026-01-05", close: 30 },
    ];

    const { a: alignedA, b: alignedB } = alignClosings(a, b);
    expect(alignedA).toEqual([1, 3]);
    expect(alignedB).toEqual([10, 30]);
    expect(alignedA).toHaveLength(alignedB.length);
  });
});

describe("rsi", () => {
  it("runs to its extremes on an unbroken advance and an unbroken decline", () => {
    const up = rsi(ramp(60, 100, 1), 14);
    const down = rsi(ramp(60, 160, -1), 14);
    // A window with no down day caps RS at 100 rather than dividing by zero,
    // so a pure advance reads 99.0 instead of a textbook 100.
    expect(up[up.length - 1]).toBeCloseTo(99.01);
    expect(down[down.length - 1]).toBeCloseTo(0);
  });

  /*
   * The warm-up. Emitting a value before a full window has accumulated is how
   * a four-day-old listing ends up with an "RSI 14" averaged over four
   * changes, sitting in the same column as one averaged over fourteen.
   */
  it("produces nothing from history too short to fill a window", () => {
    expect(rsi(ramp(10, 100, 1), 14)).toHaveLength(0);
    expect(rsi(ramp(14, 100, 1), 14)).toHaveLength(0);
  });

  it("starts emitting on the first close that completes a window", () => {
    expect(rsi(ramp(15, 100, 1), 14)).toHaveLength(1);
    expect(rsi(ramp(20, 100, 1), 14)).toHaveLength(6);
  });
});
