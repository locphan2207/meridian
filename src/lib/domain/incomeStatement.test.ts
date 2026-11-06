import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  filingsOf,
  incomeStatementOf,
  type CompanyFacts,
  type RawFact,
} from "./incomeStatement";

/*
 * Trimmed real `companyfacts` documents, fetched from data.sec.gov on
 * 28 October 2026: only the concepts `CONCEPTS` reads, only facts ending
 * after June 2024, every field as the SEC sent it. MSFT's keeps the DEF 14A
 * facts that make the form filter necessary; TSM's keeps only the shape of a
 * 20-F filer (no us-gaap at all).
 *
 * Fixtures rather than a live fetch because the selection is the fragile
 * part and the network is not what is being tested. `npm run check:api`
 * puts the real documents on the wire.
 */
const facts = (symbol: string): CompanyFacts =>
  JSON.parse(
    readFileSync(
      new URL(`./fixtures/companyfacts/${symbol}.json`, import.meta.url),
      "utf8",
    ),
  );

const NOW = Date.parse("2026-10-28T12:00:00Z");
const read = (symbol: string) => incomeStatementOf(symbol, facts(symbol), NOW);

describe("incomeStatementOf — the latest quarter and its year-ago", () => {
  it("reads META's September quarter and the split S&M and G&A, as filed", () => {
    const s = read("META").statement!;
    expect(s).toMatchObject({
      period: "2026-09-30",
      start: "2026-07-01",
      form: "10-Q",
      filed: "2026-10-22",
      fiscalQuarter: 3,
      fiscalYear: 2026,
    });
    expect(s.lines).toEqual({
      revenue: 64_601_000_000,
      costOfRevenue: 13_369_000_000,
      researchAndDevelopment: 20_054_000_000,
      sellingAndMarketing: 3_333_000_000,
      generalAndAdministrative: 14_857_000_000,
      operatingIncome: 12_988_000_000,
      nonOperating: 13_000_000,
      pretaxIncome: 13_001_000_000,
      incomeTax: 3_141_000_000,
      netIncome: 9_860_000_000,
    });
    expect(s.derived).toEqual([]);
    expect(s.prev?.period).toBe("2025-09-30");
    expect(s.prev?.lines.incomeTax).toBe(18_954_000_000);
  });

  it("leaves a line the filer does not tag absent — never zero", () => {
    const s = read("META").statement!;
    // META files no GrossProfit and no OperatingExpenses total.
    expect("grossProfit" in s.lines).toBe(false);
    expect("operatingExpenses" in s.lines).toBe(false);
    expect("sellingGeneralAndAdministrative" in s.lines).toBe(false);
  });

  it("reads NVDA's combined SG&A, filed gross profit, and a 52/53-week year-ago quarter", () => {
    const s = read("NVDA").statement!;
    expect(s.period).toBe("2026-07-26");
    expect(s.lines.revenue).toBe(96_221_000_000);
    expect(s.lines.grossProfit).toBe(72_142_000_000);
    expect(s.lines.sellingGeneralAndAdministrative).toBe(1_354_000_000);
    expect(s.lines.sellingAndMarketing).toBeUndefined();
    // The year-ago quarter ended a day later in the calendar: found, not missed.
    expect(s.prev?.period).toBe("2025-07-27");
    expect(s.prev?.lines.revenue).toBe(46_743_000_000);
  });

  it("reads AMZN's MarketingExpense as its sales & marketing line", () => {
    const s = read("AMZN").statement!;
    expect(s.lines.sellingAndMarketing).toBe(11_698_000_000);
    expect(s.lines.generalAndAdministrative).toBe(2_788_000_000);
    expect(s.lines.researchAndDevelopment).toBeUndefined();
  });

  it("reads JPM's bank lines, and its revenue net of interest expense", () => {
    const s = read("JPM").statement!;
    expect(s.lines).toMatchObject({
      revenue: 57_347_000_000,
      netInterestIncome: 25_511_000_000,
      noninterestIncome: 31_836_000_000,
      noninterestExpense: 27_316_000_000,
      creditProvision: 2_515_000_000,
      pretaxIncome: 27_516_000_000,
    });
    expect(s.lines.costOfRevenue).toBeUndefined();
    expect(s.lines.operatingIncome).toBeUndefined();
  });

  it("keeps RIVN's losses and its tax benefit signed as filed", () => {
    const s = read("RIVN").statement!;
    expect(s.lines.operatingIncome).toBe(-836_000_000);
    expect(s.lines.incomeTax).toBe(-1_000_000);
    expect(s.lines.netIncome).toBe(-833_000_000);
    expect(s.prev?.lines.grossProfit).toBe(-206_000_000);
  });

  it("derives MSFT's fiscal Q4 as the year less nine months, names every derived line, and ignores the proxy", () => {
    const r = read("MSFT");
    const s = r.statement!;
    // The DEF 14A filed 21 October carries net income too; a 10-K is the anchor.
    expect(s).toMatchObject({
      form: "10-K",
      filed: "2026-07-29",
      period: "2026-06-30",
      fiscalQuarter: 4,
    });
    expect(s.start).toBe("2026-04-01");
    expect(s.derived).toContain("revenue");
    expect(s.derived).toContain("netIncome");
    expect(s.derived.length).toBe(Object.keys(s.lines).length);
    expect(s.prev?.lines.revenue).toBe(76_441_000_000);
    expect(s.prev?.derived).toContain("revenue");
  });
});

describe("incomeStatementOf — absence is stated, not failed", () => {
  it("a filer with no companyfacts (a fund) is no-facts", () => {
    expect(incomeStatementOf("SPY", null, NOW)).toEqual({
      symbol: "SPY",
      at: NOW,
      absent: "no-facts",
    });
  });

  it("a 20-F filer with no US GAAP quarters is no-quarters", () => {
    const r = read("TSM");
    expect(r.absent).toBe("no-quarters");
    expect(r.statement).toBeUndefined();
    expect(r.filer).toMatch(/Taiwan Semiconductor/);
  });

  it("a filer whose latest quarter is over a year old is stale", () => {
    expect(
      incomeStatementOf("META", facts("META"), Date.parse("2028-01-15")).absent,
    ).toBe("stale");
  });
});

describe("incomeStatementOf — selection rules on a hand-built filer", () => {
  const fact = (over: Partial<RawFact>): RawFact => ({
    start: "2026-04-01",
    end: "2026-06-30",
    val: 0,
    accn: "q2",
    fy: 2026,
    fp: "Q2",
    form: "10-Q",
    filed: "2026-07-30",
    ...over,
  });
  const doc = (concepts: Record<string, RawFact[]>): CompanyFacts => ({
    entityName: "Test Co",
    facts: {
      "us-gaap": Object.fromEntries(
        Object.entries(concepts).map(([c, f]) => [c, { units: { USD: f } }]),
      ),
    },
  });

  it("prefers the first concept on the list, and takes the latest-filed restatement", () => {
    const r = incomeStatementOf(
      "TEST",
      doc({
        Revenues: [
          fact({ val: 100 }),
          fact({ val: 105, accn: "q2a", form: "10-Q/A", filed: "2026-09-01" }),
        ],
        RevenueFromContractWithCustomerExcludingAssessedTax: [
          fact({ val: 90 }),
        ],
        NetIncomeLoss: [fact({ val: 10 })],
      }),
      NOW,
    );
    expect(r.statement?.lines.revenue).toBe(105);
    expect(r.statement?.form).toBe("10-Q");
  });

  it("does not read a six-month figure as a quarter", () => {
    const r = incomeStatementOf(
      "TEST",
      doc({
        NetIncomeLoss: [
          fact({ val: 10 }),
          fact({ start: "2026-01-01", val: 25 }),
        ],
        Revenues: [fact({ val: 100 }), fact({ start: "2026-01-01", val: 190 })],
      }),
      NOW,
    );
    expect(r.statement?.lines).toEqual({ revenue: 100, netIncome: 10 });
  });

  it("gives no Q4 when the nine months are not filed beside the year", () => {
    const r = incomeStatementOf(
      "TEST",
      doc({
        NetIncomeLoss: [
          fact({
            start: "2025-07-01",
            end: "2026-06-30",
            val: 40,
            form: "10-K",
            fp: "FY",
          }),
        ],
      }),
      NOW,
    );
    expect(r.absent).toBe("no-quarters");
  });

  it("has no prev when nothing a year back was filed", () => {
    const r = incomeStatementOf(
      "TEST",
      doc({ NetIncomeLoss: [fact({ val: 10 })] }),
      NOW,
    );
    expect(r.statement?.prev).toBeUndefined();
  });
});

describe("filingsOf — where a statement's segments are filed", () => {
  it("a 10-Q quarter is in its own filing", () => {
    const s = read("META").statement!;
    expect(filingsOf(facts("META"), s)).toEqual([s.accession]);
  });

  it("a fiscal Q4 is the 10-K and the third quarter’s 10-Q, whose nine months it is less", () => {
    const s = read("MSFT").statement!;
    expect(s.derived.length).toBeGreaterThan(0);
    const filings = filingsOf(facts("MSFT"), s);
    expect(filings).toHaveLength(2);
    expect(filings[0]).toBe(s.accession);
    const nine = facts("MSFT").facts!["us-gaap"]![
      "RevenueFromContractWithCustomerExcludingAssessedTax"
    ]!.units!.USD!.find((f) => f.accn === filings[1]);
    expect(nine?.form).toBe("10-Q");
  });
});
