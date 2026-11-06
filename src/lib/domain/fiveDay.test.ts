import { describe, expect, it } from "vitest";
import type {
  ApiBar,
  ApiIntradayHistory,
  ApiIntradaySession,
} from "$lib/data/api";
import {
  FALLBACK_NOTES,
  fiveDay,
  fiveDaySpark,
  fiveDayTicks,
  sessionPath,
  type FiveDayInput,
} from "./fiveDay";
import { easternInstant, easternOf, easternStamp } from "./intraday";

/** A stored session as the route answers it: 26 points, closes rising from `base`. */
function stored(
  date: string,
  base: number,
  closeMinute = 960,
): ApiIntradaySession {
  const points = [];
  for (let m = 570; m < closeMinute; m += 15) {
    points.push({
      at: easternStamp(easternInstant(date, m)),
      close: base + (m - 570) / 1000,
    });
  }
  return {
    date,
    closeAt: easternStamp(easternInstant(date, closeMinute)),
    points,
  };
}

/** `1D` five-minute bars for a session, to `until` (exclusive). */
function oneDay(date: string, base: number, until = 960): ApiBar[] {
  const out: ApiBar[] = [];
  for (let m = 570; m < until; m += 5) {
    const close = base + (m - 570) / 1000;
    out.push({
      date: new Date(easternInstant(date, m)).toISOString(),
      open: close,
      high: close,
      low: close,
      close,
    });
  }
  return out;
}

const daily = (dates: string[]): ApiBar[] =>
  dates.map((date, i) => ({
    date,
    open: 100 + i,
    high: 101 + i,
    low: 99 + i,
    close: 100.5 + i,
  }));

// Across 2026's clock change (Sunday 1 November): three summer sessions, two winter.
const WEEK = [
  "2026-10-27",
  "2026-10-28",
  "2026-10-29",
  "2026-10-30",
  "2026-11-02",
];

const history = (
  sessions: ApiIntradaySession[],
  extra: Partial<ApiIntradayHistory> = {},
): ApiIntradayHistory => ({
  symbol: "AAPL",
  durable: true,
  interval: 15,
  sessions,
  gaps: [],
  ...extra,
});

const input = (over: Partial<FiveDayInput> = {}): FiveDayInput => ({
  history: history(WEEK.slice(0, 4).map((d, i) => stored(d, 100 + i))),
  historyFailed: false,
  today: oneDay("2026-11-02", 104),
  todayFailed: false,
  daily: daily(["2026-10-26", ...WEEK]),
  marketOpen: false,
  ...over,
});

describe("fiveDay", () => {
  it("draws four stored sessions and today from the 1D read, across a clock change", () => {
    const f = fiveDay(input())!;
    expect(f.kind).toBe("intraday");
    if (f.kind !== "intraday") return;

    expect(f.sessions.map((s) => s.date)).toEqual(WEEK);
    expect(f.points).toHaveLength(130);
    // Each session starts at 09:30 on its own clock, at the start of its fifth.
    f.sessions.forEach((s, i) => {
      expect(s.x).toBe(i / 5);
      expect(f.xs[s.start]).toBeCloseTo(i / 5);
      expect(easternOf(Date.parse(f.points[s.start].date))).toEqual({
        date: s.date,
        minutes: 570,
      });
    });
    expect(fiveDayTicks(f).map((t) => t.label)).toEqual([
      "Oct 27",
      "Oct 28",
      "Oct 29",
      "Oct 30",
      "Nov 02",
    ]);
  });

  it("ends every session on its daily close, so 5D agrees with 1M", () => {
    const f = fiveDay(input())!;
    if (f.kind !== "intraday") throw new Error(f.kind);
    const ends = f.sessions.map(
      (s, k) =>
        f.points[(f.sessions[k + 1]?.start ?? f.points.length) - 1].close,
    );
    expect(ends).toEqual([101.5, 102.5, 103.5, 104.5, 105.5]);
  });

  it("leaves today on the live price while the market is open, so 5D agrees with 1D", () => {
    const today = oneDay("2026-11-02", 104, 700);
    const f = fiveDay(input({ today, marketOpen: true }))!;
    if (f.kind !== "intraday") throw new Error(f.kind);
    expect(f.points.at(-1)!.close).toBe(today.at(-1)!.close);
    // A session in progress stops partway across its fifth.
    expect(f.xs.at(-1)!).toBeLessThan(0.9);
  });

  it("uses 1D for the session it is drawing, not the store’s copy of it", () => {
    const sessions = [
      ...WEEK.slice(0, 4).map((d, i) => stored(d, 100 + i)),
      stored("2026-11-02", 900),
    ];
    const f = fiveDay(input({ history: history(sessions), marketOpen: true }))!;
    if (f.kind !== "intraday") throw new Error(f.kind);
    expect(f.points.at(-1)!.close).toBeLessThan(200);
  });

  it("draws a half-day as the session it was", () => {
    const days = [
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-27",
      "2026-11-30",
    ];
    const f = fiveDay(
      input({
        history: history([
          stored(days[0], 1),
          stored(days[1], 1),
          stored(days[2], 1),
          stored(days[3], 1, 780),
        ]),
        today: oneDay(days[4], 1),
        daily: daily(days),
      }),
    )!;
    if (f.kind !== "intraday") throw new Error(f.kind);
    const half = f.sessions[3];
    expect(f.sessions[4].start - half.start).toBe(14);
    // 13:00 is 3.5 of the 6.5 hours its fifth spans.
    expect(f.xs[f.sessions[4].start - 1]).toBeLessThan(0.6 + 0.2 * (3.5 / 6.5));
  });

  it("draws one subpath per session: no line across an overnight", () => {
    const f = fiveDay(input())!;
    if (f.kind !== "intraday") throw new Error(f.kind);
    const path = sessionPath(
      f,
      (x) => x * 500,
      (c) => c,
    );
    expect(path.match(/M/g)).toHaveLength(5);
    expect(fiveDaySpark(f)!.breaks).toEqual([26, 52, 78, 104]);
  });

  it("does not count a holiday as a missing session — the daily bars are the calendar", () => {
    // 26 November is Thanksgiving: no daily bar, no session expected.
    const days = [
      "2026-11-20",
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-27",
    ];
    const f = fiveDay(
      input({
        history: history(days.slice(0, 4).map((d) => stored(d, 1))),
        today: oneDay(days[4], 1, 780),
        daily: daily(days),
      }),
    )!;
    expect(f.kind).toBe("intraday");
  });

  describe("falls back to five daily closes, and says why", () => {
    const fallbackOf = (over: Partial<FiveDayInput>) => {
      const f = fiveDay(input(over))!;
      if (f.kind !== "daily") throw new Error("drew intraday");
      return f;
    };

    it("with too few sessions collected", () => {
      const f = fallbackOf({
        history: history(WEEK.slice(1, 4).map((d) => stored(d, 1))),
      });
      expect(f.reason).toBe("collecting");
      expect(f.note).toBe(FALLBACK_NOTES.collecting);
      expect(f.bars.map((b) => b.date)).toEqual(WEEK);
    });

    it("with a session this name was not collected for", () => {
      const sessions = WEEK.slice(0, 4)
        .map((d) => stored(d, 1))
        .filter((s) => s.date !== "2026-10-28");
      const f = fallbackOf({
        history: history(sessions, { gaps: ["2026-10-28"] }),
      });
      expect(f.reason).toBe("gap");
    });

    it("with no store at all", () => {
      expect(
        fallbackOf({ history: history([], { durable: false }) }).reason,
      ).toBe("not-kept");
    });

    it("when the store did not answer", () => {
      expect(
        fallbackOf({ history: undefined, historyFailed: true }).reason,
      ).toBe("unavailable");
    });

    it("never as a mix: one missing day is all five as daily closes", () => {
      const f = fallbackOf({ today: [], todayFailed: true });
      expect(f.reason).toBe("collecting");
      expect(f.bars).toHaveLength(5);
    });
  });

  it("is nothing until every read has answered, rather than the fallback for a moment", () => {
    expect(fiveDay(input({ history: undefined }))).toBeUndefined();
    expect(fiveDay(input({ today: undefined }))).toBeUndefined();
    expect(fiveDay(input({ daily: undefined }))).toBeUndefined();
  });
});
