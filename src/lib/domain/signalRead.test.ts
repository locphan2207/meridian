import { describe, expect, it } from "vitest";

import type {
  ApiBar,
  ApiCompany,
  ApiCrowd,
  ApiEarningsHistory,
  ApiInsiderTrade,
  ApiOwnership,
} from "$lib/data/api";
import {
  emptyView,
  withCompany,
  withSnapshot,
  type SymbolView,
} from "$lib/data/view";
import { checksFor } from "./checks";
import {
  CHECK_COUNT,
  meterOf,
  readFor,
  tallyOf,
  type ReadInputs,
} from "./signalRead";
import { read } from "./theRead";

/**
 * The watchlist rail draws a meter beside every name, and the promise it makes
 * is that the meter is the band's: the same eleven verdicts the terminal shows
 * when that name is open. These pin the two halves of that promise — that
 * `readFor` is exactly the read the terminal page assembled by hand before it
 * called this, and that the server's view (the company record alone) reads the
 * same as the page's (a live price folded in) — and that the reduction the rail
 * receives is a copy of `read()`'s meter rather than a computation of its own.
 */

const NOW = Date.parse("2026-10-22T15:00:00Z");

/** A year of weekdays ending yesterday, so the earnings reaction has sessions to read. */
function bars(closes: number[]): ApiBar[] {
  const out: ApiBar[] = [];
  let day = Date.parse("2026-10-21T00:00:00Z");
  for (let i = closes.length - 1; i >= 0; i--) {
    while ([0, 6].includes(new Date(day).getUTCDay())) day -= 86_400_000;
    const close = closes[i];
    out.unshift({
      date: new Date(day).toISOString().slice(0, 10),
      open: close,
      high: close,
      low: close,
      close,
    });
    day -= 86_400_000;
  }
  return out;
}

/** A long advance with a recent pullback: above the 200-day, below the 20-day. */
const dip = [
  ...Array.from({ length: 240 }, (_, i) => 100 + i * 0.5),
  ...Array.from({ length: 20 }, (_, i) => 220 - i * 1.5),
];

const company = {
  symbol: "NVDA",
  name: "NVIDIA Corporation",
  assetClass: "stocks",
  targets: {
    mean: 250,
    consensus: "Strong Buy",
    analystCount: 40,
    buy: 35,
    hold: 4,
    sell: 1,
  },
  shortInterest: {
    shares: 1e8,
    percentOfShares: 1.2,
    settlementDate: "2026-09-30",
    changePct: -25,
  },
  positioning: { putCallOI: 1.4 },
  volatility: { iv30: 0.5, rankVsRealised: 60 },
  returns: { relative5d: -2.5 },
  earnings: { date: "2026-11-19", hour: "after" },
  partial: [],
  at: NOW,
} as unknown as ApiCompany;

const trade = (
  insider: string,
  kind: ApiInsiderTrade["kind"],
  date = "2026-10-01",
): ApiInsiderTrade => ({
  insider,
  relation: "Officer",
  date,
  type: kind,
  kind,
  shares: 1000,
  direct: true,
});

const ownership = {
  symbol: "NVDA",
  trades: [trade("A", "market-sell"), trade("B", "market-sell")],
  partial: [],
  at: NOW,
} as unknown as ApiOwnership;

const earnings = {
  symbol: "NVDA",
  prints: [
    {
      period: "Jul 2026",
      reported: "2026-08-27",
      epsEstimate: 1.0,
      epsActual: 1.1,
    },
  ],
  quarters: 1,
  origin: "surprise",
  at: NOW,
} as unknown as ApiEarningsHistory;

const crowd: ApiCrowd = {
  symbol: "NVDA",
  bullish: 50,
  bearish: 50,
  tagged: 40,
  messages: 30,
} as ApiCrowd;

const FULL: ReadInputs = {
  daily: bars(dip),
  crowd,
  ownership,
  earnings,
  now: NOW,
};

/** Every way the inputs the rail sees can come back, from nothing to everything. */
const CASES: [string, SymbolView, ReadInputs][] = [
  ["everything", withCompany(emptyView("NVDA"), company), FULL],
  ["no company record", emptyView("NVDA"), FULL],
  [
    "no bars",
    withCompany(emptyView("NVDA"), company),
    { ...FULL, daily: undefined },
  ],
  [
    "failed ownership and earnings",
    withCompany(emptyView("NVDA"), company),
    {
      ...FULL,
      ownership: undefined,
      ownershipFailure: { message: "Access Denied", status: 403 },
      earnings: undefined,
      earningsFailure: { message: "timed out", status: 502 },
    },
  ],
  [
    "nothing at all",
    emptyView("NVDA"),
    {
      daily: undefined,
      crowd: undefined,
      ownership: undefined,
      earnings: undefined,
      now: NOW,
    },
  ],
];

describe("readFor", () => {
  it.each(CASES)(
    "is the read the terminal assembled by hand · %s",
    (_, view, inputs) => {
      // The page's own assembly, as it stood before `readFor` existed.
      const byHand = read(
        checksFor({
          view,
          daily: inputs.daily,
          positioning: view.company?.positioning,
          volatility: view.company?.volatility,
          targets: view.company?.targets,
          crowd: inputs.crowd,
          ownership: inputs.ownership,
          ownershipFailure: inputs.ownershipFailure,
          earnings: inputs.earnings,
          earningsFailure: inputs.earningsFailure,
          now: inputs.now,
        }),
        view,
      );
      expect(readFor(view, inputs)).toEqual(byHand);
    },
  );

  /*
   * The server has no live price — it builds the view from the company record
   * alone — while the page's view has the snapshot, the extended print and the
   * crowd folded in. The checks read none of those, so the verdicts must match
   * cell for cell; if a check ever starts reading `view.px`, this is what fails.
   */
  it("reads the same from the record alone as from a view with a live price folded in", () => {
    const server = withCompany(emptyView("NVDA"), company);
    const page: SymbolView = {
      ...withSnapshot(server, {
        symbol: "NVDA",
        px: 140,
        pct: -3.2,
        open: 145,
        high: 146,
        low: 139,
        prevClose: 144.6,
        volume: 1e7,
        iv30: 0.55,
        source: "nasdaq",
        at: NOW,
        basis: "live",
      }),
      crowd,
      extended: {
        symbol: "NVDA",
        session: "post",
        last: 141,
        change: 1,
        changePct: 0.7,
        at: NOW,
      } as unknown as SymbolView["extended"],
    };
    expect(readFor(page, FULL).checks).toEqual(readFor(server, FULL).checks);
  });

  it("produces every verdict kind on the full fixture, so the cases above test something", () => {
    const meter = readFor(withCompany(emptyView("NVDA"), company), FULL).meter;
    expect(new Set(meter)).toEqual(new Set(["BULLISH", "BEARISH", "NEUTRAL"]));
    const thin = readFor(emptyView("NVDA"), {
      ...FULL,
      daily: undefined,
    }).meter;
    expect(thin).toContain("ABSENT");
  });
});

describe("meterOf — what the rail receives", () => {
  it.each(CASES)(
    "is read()'s meter and counts, unchanged · %s",
    (_, view, inputs) => {
      const r = readFor(view, inputs);
      const m = meterOf(r);
      expect(m.meter).toEqual(r.meter);
      expect(m.meter).toHaveLength(CHECK_COUNT);
      expect([m.bullish, m.bearish, m.neutral, m.absent]).toEqual([
        r.bullishCount,
        r.bearishCount,
        r.neutralCount,
        r.absentCount,
      ]);
      expect(m.stance).toBe(r.stance);
    },
  );

  it("draws a missing input as absent, never as neutral", () => {
    const m = meterOf(
      readFor(emptyView("NVDA"), {
        ...FULL,
        ownership: undefined,
        ownershipFailure: { message: "down" },
      }),
    );
    expect(m.meter[9]).toBe("ABSENT");
  });

  it("copies the meter rather than sharing it", () => {
    const r = readFor(emptyView("NVDA"), FULL);
    expect(meterOf(r).meter).not.toBe(r.meter);
  });
});

describe("CHECK_COUNT", () => {
  it("is the number of checks the band draws", () => {
    expect(CHECK_COUNT).toBe(11);
  });
});

describe("tallyOf", () => {
  it("says the band's tally, naming no data only when there is some", () => {
    const base = {
      meter: [],
      stance: "",
      bullish: 7,
      bearish: 2,
      neutral: 2,
      absent: 0,
    };
    expect(tallyOf("NVDA", base)).toBe(
      "NVDA signals: 7 bullish, 2 bearish, 2 neutral",
    );
    expect(tallyOf("NVDA", { ...base, neutral: 0, absent: 2 })).toBe(
      "NVDA signals: 7 bullish, 2 bearish, 0 neutral, 2 no data",
    );
  });

  it("counts only the absence when nothing answered", () => {
    expect(
      tallyOf("XYZ", {
        meter: [],
        stance: "",
        bullish: 0,
        bearish: 0,
        neutral: 0,
        absent: 11,
      }),
    ).toBe("XYZ signals: 11 no data");
  });
});
