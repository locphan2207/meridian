import { describe, expect, it } from "vitest";

import type { ApiScreenRow } from "$lib/data/api";
import { toRow } from "./screenerQuery";

const wire = (over: Partial<ApiScreenRow> = {}): ApiScreenRow => ({
  symbol: "AAA",
  name: "A Company",
  sector: "Technology",
  marketCap: 50e9,
  ...over,
});

describe("toRow", () => {
  it("keeps an unpriced, unwarmed listing absent rather than zero", () => {
    const row = toRow(wire());
    expect(row.sym).toBe("AAA");
    expect(row.cap).toBe(50e9);
    expect(row.px).toBeUndefined();
    expect(row.pct).toBeUndefined();
    expect(row.rsi).toBeUndefined();
    expect(row.verdict).toBeUndefined();
  });

  it("carries the warmer columns and ranks the consensus", () => {
    const row = toRow(
      wire({
        px: 10,
        pct: 1,
        peTTM: 22.5,
        rsi14: 61,
        consensus: "Buy",
        verdict: "BULLISH",
      }),
    );
    expect(row.pe).toBe(22.5);
    expect(row.rsi).toBe(61);
    expect(row.ci).toBe(0);
    expect(row.verdict).toBe("BULLISH");
  });
});
