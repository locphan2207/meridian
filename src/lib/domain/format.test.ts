import { describe, expect, it } from "vitest";

import {
  NONE,
  ago,
  readerClock,
  cap,
  duration,
  marketCap,
  monthDay,
  monthDayYear,
  numOr,
  pctOr,
  rangePosition,
  shareVolume,
  shares,
  signedOr,
  slowPriceTime,
  tickDirection,
  usd,
  volPct,
  yieldPct,
} from "./format";

/**
 * These cover the formatting decisions that are *load-bearing* rather than
 * cosmetic — the ones where a wrong answer is a plausible-looking number
 * instead of an obviously broken one.
 */

describe("absent-safe wrappers", () => {
  it("renders absence as a dash rather than a zero", () => {
    expect(numOr(undefined)).toBe(NONE);
    expect(numOr(null)).toBe(NONE);
    expect(pctOr(undefined)).toBe(NONE);
    expect(signedOr(undefined)).toBe(NONE);
  });

  it("treats NaN as absent, since a division upstream can produce one", () => {
    expect(numOr(0 / 0)).toBe(NONE);
    expect(numOr(Infinity)).toBe(NONE);
  });

  /*
   * The distinction the whole data layer is built on. A zero is a *reading* —
   * a stock that did not move is a fact — and must never collapse into the
   * dash that means "we asked and there is none".
   */
  it("keeps zero as a value, not an absence", () => {
    expect(numOr(0)).toBe("0.00");
    // Signed, per `pct`: an unmoved stock reads "+0.00%", not a dash.
    expect(pctOr(0)).toBe("+0.00%");
    expect(signedOr(0)).toBe("+0.00");
  });

  /*
   * A typographic minus (U+2212), not a hyphen. It aligns with the digits in
   * the tabular figures the tables are set in, which a hyphen does not.
   */
  it("signs negatives with a real minus sign", () => {
    expect(pctOr(-2.36)).toBe("−2.36%");
    expect(signedOr(-4.28)).toBe("−4.28");
    expect(pctOr(2.36)).toBe("+2.36%");
  });
});

describe("cap and marketCap take different units", () => {
  /*
   * The million-fold trap. `cap` takes whole units (what Meridian's API
   * returns) and `marketCap` takes millions (the legacy vendor unit). Both
   * produce a plausible `4.57T`-shaped string from the wrong input, so the
   * only thing that catches a mix-up is a test that states both.
   */
  it("agrees on the same company through different units", () => {
    const wholeUnits = 4_572_794_419_400;
    expect(cap(wholeUnits)).toBe("4.57T");
    expect(marketCap(wholeUnits / 1e6)).toBe("4.57T");
  });

  it("scales each band", () => {
    expect(cap(2_730_000_000)).toBe("2.7B");
    expect(cap(812_000_000)).toBe("812.0M");
    expect(marketCap(273_100)).toBe("273.1B");
    expect(shareVolume(182.4)).toBe("182.4M");
  });

  it("reads a non-positive or missing cap as absent", () => {
    expect(cap(0)).toBe(NONE);
    expect(cap(-1)).toBe(NONE);
    expect(cap(undefined)).toBe(NONE);
  });
});

describe("shares", () => {
  it("scales whole share counts", () => {
    expect(shares(1_200_000_000)).toBe("1.20B");
    expect(shares(59_400_000)).toBe("59.4M");
    expect(shares(4_300)).toBe("4.3K");
  });
});

describe("volPct", () => {
  /*
   * Implied vol arrives as a fraction everywhere and is displayed as a percent
   * everywhere. A call site that forgets the ×100 renders `0.23%` for a 23%
   * volatility, which looks like an unusually calm stock rather than a bug.
   */
  it("converts a fraction to a percent", () => {
    expect(volPct(0.2346)).toBe("23.5%");
    expect(volPct(1.053)).toBe("105.3%");
  });

  it("keeps a genuine zero and rejects absence", () => {
    expect(volPct(0)).toBe("0.0%");
    expect(volPct(undefined)).toBe(NONE);
  });
});

describe("yieldPct", () => {
  it("reads a non-paying company as a dash rather than 0%", () => {
    expect(yieldPct(0)).toBe(NONE);
    expect(yieldPct(undefined)).toBe(NONE);
    expect(yieldPct(0.44)).toBe("0.44%");
  });
});

describe("monthDay", () => {
  /*
   * Split rather than parsed on purpose: `new Date('2026-08-27')` is midnight
   * UTC, so formatting it in any western timezone renders the 26th. This test
   * is the reason the implementation may not "simplify" to a Date.
   */
  it("does not shift the day in a western timezone", () => {
    expect(monthDay("2026-08-27")).toBe("Aug 27");
    expect(monthDay("2026-01-01")).toBe("Jan 01");
    expect(monthDay("2026-12-31")).toBe("Dec 31");
  });

  it("rejects a malformed date rather than guessing", () => {
    expect(monthDay("")).toBe(NONE);
    expect(monthDay("2026-13-01")).toBe(NONE);
  });
});

describe("monthDayYear", () => {
  /*
   * The earnings table spans four quarters and therefore two calendar years,
   * where `Feb 20` above `Nov 19` reads as the wrong order without the year.
   */
  it("carries the year, and does not shift the day", () => {
    expect(monthDayYear("2026-08-27")).toBe("Aug 27 2026");
    expect(monthDayYear("2025-01-01")).toBe("Jan 01 2025");
    expect(monthDayYear("2023-12-31")).toBe("Dec 31 2023");
  });

  it("rejects a malformed date rather than guessing", () => {
    expect(monthDayYear("")).toBe(NONE);
    expect(monthDayYear("2026-13-01")).toBe(NONE);
  });
});

describe("rangePosition", () => {
  it("places a price inside its own range", () => {
    expect(rangePosition(150, 100, 200)).toBeCloseTo(50);
  });

  /*
   * Clamped to 3–97 rather than 0–100, so the marker dot never clips off
   * either end of its track. A price sitting exactly on its 52-week low is
   * therefore 3, not 0 — the deliberate cost of keeping the dot visible.
   */
  it("holds the marker inside its track at and beyond both ends", () => {
    expect(rangePosition(100, 100, 200)).toBe(3);
    expect(rangePosition(200, 100, 200)).toBe(97);
    expect(rangePosition(50, 100, 200)).toBe(3);
    expect(rangePosition(250, 100, 200)).toBe(97);
  });

  it("survives a degenerate range without dividing by zero", () => {
    expect(Number.isFinite(rangePosition(100, 100, 100))).toBe(true);
  });
});

describe("ago", () => {
  const now = Date.parse("2026-08-14T15:00:00Z");

  it("describes recent instants in the units a reader expects", () => {
    expect(ago(now - 30_000, now)).toMatch(/now|s/i);
    expect(ago(now - 5 * 60_000, now)).toMatch(/5m/);
    expect(ago(now - 3 * 3_600_000, now)).toMatch(/3h/);
  });
});

describe("tickDirection", () => {
  it("answers only when the price actually moved", () => {
    expect(tickDirection(100, 100.01)).toBe("up");
    expect(tickDirection(100, 99.99)).toBe("down");
    expect(tickDirection(100, 100)).toBeUndefined();
  });

  it("says nothing about a symbol's first price", () => {
    // Skeleton to price is not a tick. Treating it as one flashes every row
    // on the first wave, which is the whole rail at once.
    expect(tickDirection(undefined, 100)).toBeUndefined();
  });

  it("says nothing when a price goes away", () => {
    expect(tickDirection(100, undefined)).toBeUndefined();
    expect(tickDirection(undefined, undefined)).toBeUndefined();
  });

  it("reads a fall to zero as a fall, not as absence", () => {
    // The repo's "absent means absent" rule cuts both ways: 0 is a number
    // here, and only `undefined` means there is nothing to compare.
    expect(tickDirection(0.01, 0)).toBe("down");
    expect(tickDirection(0, 0.01)).toBe("up");
  });
});

describe("duration", () => {
  it('gives a window under an hour in minutes, never "0h"', () => {
    expect(duration(0.33)).toBe("20m");
    expect(duration(0)).toBe("1m");
    expect(duration(0.995)).toBe("1h");
  });

  it("keeps hours while they are short enough to read", () => {
    expect(duration(9.4)).toBe("9h");
    expect(duration(47)).toBe("47h");
  });

  it("moves to days, months and years as the window grows", () => {
    expect(duration(48)).toBe("2d");
    expect(duration(24 * 59)).toBe("59d");
    expect(duration(9317)).toBe("13mo");
    expect(duration(25677)).toBe("3y");
  });
});

describe("usd", () => {
  it("signs a loss with a real minus rather than dashing it, unlike cap", () => {
    expect(usd(-836_000_000)).toBe("−$836M");
    expect(cap(-836_000_000)).toBe(NONE);
  });

  it("scales a statement line", () => {
    expect(usd(64_601_000_000)).toBe("$64.6B");
    expect(usd(4_572_794_419_400)).toBe("$4.57T");
    expect(usd(13_000_000)).toBe("$13M");
    expect(usd(undefined)).toBe(NONE);
  });
});

describe("slowPriceTime", () => {
  const at = Date.parse("2026-11-04T15:35:20Z");

  it("labels a slow-tier price with its time on the reader's clock", () => {
    expect(slowPriceTime("slow", at, "America/New_York")).toBe("10:35");
    expect(slowPriceTime("slow", at, "America/Los_Angeles")).toBe("07:35");
    expect(slowPriceTime("slow", at, "Europe/London")).toBe("15:35");
  });

  it("labels nothing for a fast-tier price, or one with no tier or time", () => {
    expect(slowPriceTime("fast", at)).toBeUndefined();
    expect(slowPriceTime(undefined, at)).toBeUndefined();
    expect(slowPriceTime("slow", undefined)).toBeUndefined();
  });
});

describe("readerClock", () => {
  // 15:05 EDT on 16 October 2026.
  const at = Date.parse("2026-10-16T15:05:00-04:00");

  it("reads an instant on the reader's calendar and clock, with the zone's name", () => {
    expect(readerClock(at, "America/New_York")).toEqual({
      date: "2026-10-16",
      time: "15:05",
      minutes: 905,
      zone: "EDT",
    });
    expect(readerClock(at, "America/Los_Angeles")).toEqual({
      date: "2026-10-16",
      time: "12:05",
      minutes: 725,
      zone: "PDT",
    });
    expect(readerClock(at, "Asia/Tokyo")).toEqual({
      date: "2026-10-17",
      time: "04:05",
      minutes: 245,
      zone: "GMT+9",
    });
  });

  it("reads midnight as 00:00, not 24:00", () => {
    expect(
      readerClock(Date.parse("2026-11-06T15:00:00Z"), "Asia/Tokyo").time,
    ).toBe("00:00");
  });
});
