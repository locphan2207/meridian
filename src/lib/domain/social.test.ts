import { describe, expect, it } from "vitest";

import {
  appendPoint,
  hourBucket,
  hourKey,
  HOUR_MS,
  mentionDelta,
  mergeSocial,
  missingHours,
  packPoints,
  packSnapshot,
  rowFor,
  trackable,
  unpackPoints,
  unpackSnapshot,
  withholdHistory,
  type SocialPoint,
  type SocialRow,
} from "./social";

/**
 * The chatter layer's pure half.
 *
 * Two themes run through these, and they are the same two that run through the
 * rest of `domain/`:
 *
 * **A missing tone is missing, not neutral.** Most names carry no sentiment
 * score, and the tests below pin that it arrives as `undefined` and survives a
 * storage round trip as `undefined` — while a score of exactly `0`, which is a
 * real reading of "balanced", survives as `0`. Collapsing those two is the bug
 * this whole module is shaped to prevent.
 *
 * **An hour we did not collect is not an hour with no posts.** Unlike the
 * Stocktwits sample, which is complete over its own span, this series has real
 * holes in it, and `missingHours` reports them rather than letting a gap render
 * as a quiet market.
 */

const at = (hour: number) => Date.UTC(2026, 7, 16, hour);

const point = (
  hour: number,
  mentions: number,
  score?: number,
): SocialPoint => ({
  at: at(hour),
  mentions,
  upvotes: mentions * 10,
  ...(score === undefined ? {} : { score }),
});

describe("mergeSocial", () => {
  it("joins tone onto mentions by symbol", () => {
    const rows = mergeSocial(
      [{ symbol: "NVDA", mentions: 45, upvotes: 101 }],
      [{ symbol: "NVDA", score: 0.5, comments: 21 }],
    );

    expect(rows).toEqual([
      { symbol: "NVDA", mentions: 45, upvotes: 101, score: 0.5, comments: 21 },
    ]);
  });

  it("leaves score absent — not zero — for a name with no tone", () => {
    const [row] = mergeSocial(
      [{ symbol: "AAPL", mentions: 6, upvotes: 37 }],
      [],
    );

    expect(row.score).toBeUndefined();
    expect("score" in row).toBe(false);
  });

  it("drops a scored name that nobody mentioned", () => {
    // Tradestie matches tickers out of comment text and occasionally finds one
    // ApeWisdom never saw. Admitting it would mean inventing a mention count.
    const rows = mergeSocial(
      [],
      [{ symbol: "GHOST", score: 0.9, comments: 4 }],
    );

    expect(rows).toEqual([]);
  });

  it("orders by mentions, then upvotes, then symbol", () => {
    const rows = mergeSocial(
      [
        { symbol: "B", mentions: 5, upvotes: 1 },
        { symbol: "A", mentions: 5, upvotes: 1 },
        { symbol: "C", mentions: 5, upvotes: 9 },
        { symbol: "D", mentions: 40, upvotes: 0 },
      ],
      [],
    );

    expect(rows.map((r) => r.symbol)).toEqual(["D", "C", "A", "B"]);
  });
});

describe("hourBucket and hourKey", () => {
  it("truncates to the top of the hour", () => {
    expect(hourBucket(at(14) + 59 * 60_000)).toBe(at(14));
  });

  it("renders a sortable UTC key", () => {
    expect(hourKey(at(14))).toBe("2026-08-16T14");
  });

  it("keys sort in chronological order as strings", () => {
    // This is what lets the store fetch a range of hours by key ordering
    // instead of carrying an index on a timestamp field.
    const keys = [at(9), at(14), at(3)].map(hourKey);

    expect([...keys].sort()).toEqual([
      hourKey(at(3)),
      hourKey(at(9)),
      hourKey(at(14)),
    ]);
  });
});

describe("appendPoint", () => {
  it("adds a point in order", () => {
    const series = appendPoint([point(9, 4)], point(10, 7));

    expect(series.map((p) => p.mentions)).toEqual([4, 7]);
  });

  it("replaces rather than duplicates when the hour is already present", () => {
    // A scheduler retrying a request whose response was lost is ordinary, so
    // re-ingesting an hour has to be a no-op rather than a doubling.
    const once = appendPoint([point(9, 4)], point(10, 7));
    const twice = appendPoint(once, point(10, 7));

    expect(twice).toEqual(once);
  });

  it("sorts an out-of-order arrival into place", () => {
    const series = appendPoint([point(10, 7)], point(9, 4));

    expect(series.map((p) => p.at)).toEqual([at(9), at(10)]);
  });

  it("trims to the window, keeping the newest", () => {
    let series: SocialPoint[] = [];
    for (let h = 0; h < 10; h++) series = appendPoint(series, point(h, h), 4);

    expect(series.map((p) => p.mentions)).toEqual([6, 7, 8, 9]);
  });
});

describe("mentionDelta", () => {
  it("compares the latest bucket to the mean of the ones before it", () => {
    // Prior mean is 10; latest is 15.
    expect(
      mentionDelta([point(9, 10), point(10, 10), point(11, 15)]),
    ).toBeCloseTo(50);
  });

  it("excludes the latest bucket from its own baseline", () => {
    expect(mentionDelta([point(9, 10), point(10, 20)])).toBeCloseTo(100);
  });

  it("is undefined with a single point", () => {
    expect(mentionDelta([point(9, 10)])).toBeUndefined();
  });

  it("is undefined rather than infinite when the baseline is zero", () => {
    expect(mentionDelta([point(9, 0), point(10, 5)])).toBeUndefined();
  });
});

describe("missingHours", () => {
  it("is zero for a complete run", () => {
    expect(missingHours([point(9, 1), point(10, 1), point(11, 1)])).toBe(0);
  });

  it("counts hours the series never observed", () => {
    // 09:00 and 12:00 present, 10:00 and 11:00 never collected.
    expect(missingHours([point(9, 1), point(12, 1)])).toBe(2);
  });

  it("is zero for a series too short to have a gap", () => {
    expect(missingHours([point(9, 1)])).toBe(0);
  });
});

describe("packing", () => {
  const snapshot = {
    at: at(14),
    rows: [
      { symbol: "NVDA", mentions: 45, upvotes: 101, score: 0.5, comments: 21 },
      { symbol: "AAPL", mentions: 6, upvotes: 37 },
    ] satisfies SocialRow[],
  };

  it("round-trips a snapshot", () => {
    expect(unpackSnapshot(packSnapshot(snapshot))).toEqual(snapshot);
  });

  it("keeps an untoned row untoned through the round trip", () => {
    const back = unpackSnapshot(packSnapshot(snapshot));

    expect(back?.rows[1].score).toBeUndefined();
  });

  it("preserves a score of exactly zero, which is a real reading", () => {
    const zeroed = {
      at: at(14),
      rows: [{ symbol: "F", mentions: 4, upvotes: 2, score: 0, comments: 9 }],
    };
    const back = unpackSnapshot(packSnapshot(zeroed));

    expect(back?.rows[0].score).toBe(0);
  });

  it("is dramatically smaller than the object form", () => {
    // The reason packing exists at all: an hourly write of the whole market
    // has to fit in one document.
    const rows = Array.from({ length: 800 }, (_, i) => ({
      symbol: `SYM${i}`,
      mentions: 5,
      upvotes: 20,
    }));
    const objectForm = JSON.stringify({ at: at(14), rows }).length;
    const packedForm = JSON.stringify(
      packSnapshot({ at: at(14), rows }),
    ).length;

    expect(packedForm).toBeLessThan(objectForm / 2);
    expect(packedForm).toBeLessThan(1_048_576);
  });

  it("drops a malformed row rather than coercing it", () => {
    const back = unpackSnapshot({
      at: at(14),
      rows: [
        "OK 3 4",
        "BAD",
        "SHORT 3",
        "NAN NaN 2",
        "EMPTY  2",
        ["OLD", 3, 4],
        42,
      ],
    });

    expect(back?.rows.map((r) => r.symbol)).toEqual(["OK"]);
  });

  it("rejects a document with no timestamp", () => {
    expect(unpackSnapshot({ rows: [] })).toBeNull();
    expect(unpackSnapshot(null)).toBeNull();
  });

  it("is a document Firestore will store", () => {
    // "Nested arrays are not allowed". The memory driver accepts anything,
    // so this is the only check that runs before a real database does.
    expect(nestsArrays(packSnapshot(snapshot))).toBe(false);
  });
});

describe("point packing", () => {
  const points: SocialPoint[] = [
    { at: at(9), mentions: 4, upvotes: 12 },
    { at: at(10), mentions: 7, upvotes: 30, score: 0.25 },
    { at: at(11), mentions: 2, upvotes: 1, score: 0 },
  ];

  it("round-trips a series, untoned points untoned and a zero score kept", () => {
    expect(unpackPoints(packPoints(points))).toEqual(points);
  });

  it("returns points in time order whatever order they were stored in", () => {
    const back = unpackPoints([...packPoints(points)].reverse());

    expect(back.map((p) => p.at)).toEqual(points.map((p) => p.at));
  });

  it("drops a malformed point rather than coercing it", () => {
    const back = unpackPoints([
      `${at(9)} 4 12`,
      `${at(10)} 4`,
      "x 1 2",
      `${at(11)} NaN 2`,
      [at(12), 1, 2],
    ]);

    expect(back).toEqual([{ at: at(9), mentions: 4, upvotes: 12 }]);
  });

  it("reads a missing field as no points", () => {
    expect(unpackPoints(undefined)).toEqual([]);
  });

  it("is a document Firestore will store", () => {
    expect(nestsArrays({ symbol: "NVDA", points: packPoints(points) })).toBe(
      false,
    );
  });
});

/** True when an array directly contains an array, the one shape Firestore refuses. */
function nestsArrays(value: unknown): boolean {
  if (Array.isArray(value))
    return value.some((v) => Array.isArray(v) || nestsArrays(v));
  if (value && typeof value === "object")
    return Object.values(value).some(nestsArrays);
  return false;
}

describe("trackable", () => {
  it("keeps only names at or above the floor", () => {
    const rows: SocialRow[] = [
      { symbol: "A", mentions: 9, upvotes: 0 },
      { symbol: "B", mentions: 3, upvotes: 0 },
      { symbol: "C", mentions: 2, upvotes: 0 },
    ];

    expect(trackable(rows).map((r) => r.symbol)).toEqual(["A", "B"]);
  });
});

describe("rowFor", () => {
  const snapshot = {
    at: at(14),
    rows: [
      { symbol: "SPY", mentions: 59, upvotes: 1200 },
      { symbol: "NVDA", mentions: 45, upvotes: 101 },
    ] satisfies SocialRow[],
  };

  it("finds a name and reports its 1-based rank", () => {
    expect(rowFor(snapshot, "NVDA")?.rank).toBe(2);
  });

  it("matches case-insensitively", () => {
    expect(rowFor(snapshot, "nvda")?.row.mentions).toBe(45);
  });

  it("is null for a name nobody mentioned", () => {
    expect(rowFor(snapshot, "QQQ")).toBeNull();
  });
});

describe("HOUR_MS", () => {
  it("is an hour", () => {
    expect(HOUR_MS).toBe(3_600_000);
  });
});

describe("withholdHistory", () => {
  const reading = {
    symbol: "SPY",
    at: at(14),
    mentions: 178,
    upvotes: 900,
    rank: 3,
    series: [point(12, 120), point(14, 178)],
    delta: 48,
    gaps: 1,
  };
  const sentence = "Chatter history is part of Meridian Pro";

  it("keeps the current hour — mentions, rank and delta are not what is sold", () => {
    const out = withholdHistory(reading, sentence);
    expect(out.mentions).toBe(178);
    expect(out.rank).toBe(3);
    expect(out.delta).toBe(48);
  });

  it("takes out the series and the gaps that describe it", () => {
    const out = withholdHistory(reading, sentence);
    expect(out.series).toEqual([]);
    expect(out.gaps).toBe(0);
  });

  it('says why, so an empty series cannot read as "nothing collected"', () => {
    expect(withholdHistory(reading, sentence).withheld).toBe(sentence);
  });

  it("leaves an unmentioned name unmentioned rather than zeroed", () => {
    const quiet = { symbol: "AEHL", at: at(14), series: [], gaps: 0 };
    const out = withholdHistory(quiet, sentence);
    expect("mentions" in out).toBe(false);
  });

  it("does not touch the reading it was given", () => {
    withholdHistory(reading, sentence);
    expect(reading.series).toHaveLength(2);
  });
});
