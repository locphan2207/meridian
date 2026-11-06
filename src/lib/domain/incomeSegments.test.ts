import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ApiIncomeSegments, ApiIncomeStatement } from "$lib/data/api";
import {
  isRegion,
  isSegmentBreakdown,
  membersOf,
  nameOfMember,
  operatingNote,
  partition,
  segmentCaption,
  segmentNote,
  segmentsOf,
  shortFiler,
  withLabels,
  type DimFact,
} from "./incomeSegments";

/*
 * Real filings, fetched from EDGAR on 28 October 2026: each fixture is the
 * statement `incomeStatementOf` read from `companyfacts`, and every segment
 * and product fact `server/xbrl.ts` kept from the filing's instance — the
 * reduction exactly as the server caches it. MSFT's is two filings, the
 * fiscal-year 10-K and the third quarter's 10-Q, because its latest quarter is
 * a Q4. Fixtures rather than the network because the selection is the
 * fragile part; `npm run check:api` puts the real documents on the wire.
 */
interface Fixture {
  symbol: string;
  filer: string;
  filings: string[];
  statement: ApiIncomeStatement;
  facts: DimFact[];
}
const fixture = (symbol: string): Fixture =>
  JSON.parse(
    readFileSync(
      new URL(`./fixtures/segments/${symbol}.json`, import.meta.url),
      "utf8",
    ),
  );
const read = (symbol: string) => {
  const f = fixture(symbol);
  return segmentsOf(f.statement, f.facts);
};
const drawn = (symbol: string): ApiIncomeSegments => {
  const r = read(symbol);
  if (!r.segments) throw new Error(`absent: ${JSON.stringify(r.absent)}`);
  return r.segments;
};
const labels = (s: ApiIncomeSegments) => s.revenue.map((r) => r.label);
const total = (xs: { value: number }[]) => xs.reduce((a, x) => a + x.value, 0);

describe("segmentsOf — the reported segments, when they sum", () => {
  it("META: Family of Apps and Reality Labs, with Advertising and Other nested where the filing nests them", () => {
    const s = drawn("META");
    expect(s.by).toBe("segment");
    expect(s.derived).toBe(false);
    expect(s.revenue.map((r) => [r.member, r.value, r.prev])).toEqual([
      ["meta:FamilyOfAppsMember", 64_158_000_000, 50_772_000_000],
      ["meta:RealityLabsMember", 443_000_000, 470_000_000],
    ]);
    expect(s.revenue[0].parts?.map((p) => [p.member, p.value, p.prev])).toEqual(
      [
        ["us-gaap:AdvertisingMember", 63_061_000_000, 50_082_000_000],
        ["us-gaap:ServiceOtherMember", 1_097_000_000, 690_000_000],
      ],
    );
    expect(s.revenue[1].parts).toBeUndefined();
    // Read off the members until the labels arrive.
    expect(labels(s)).toEqual(["Family of Apps", "Reality Labs"]);
    expect(s.operating?.map((o) => [o.label, o.value, o.prev])).toEqual([
      ["Family of Apps", 17_117_000_000, 24_967_000_000],
      ["Reality Labs", -4_129_000_000, -4_432_000_000],
    ]);
  });

  it("NVDA: two segments tagged as operating segments, the same as untagged ones", () => {
    const s = drawn("NVDA");
    expect(s.revenue.map((r) => [r.label, r.value])).toEqual([
      ["Compute and Networking", 88_299_000_000],
      ["Graphics", 7_922_000_000],
    ]);
    expect(total(s.revenue)).toBe(fixture("NVDA").statement.lines.revenue);
    // Its product axis — Data Center, Hyperscale — is a different breakdown, and not nested.
    expect(s.revenue.every((r) => !r.parts)).toBe(true);
    expect(s.operating?.map((o) => o.value)).toEqual([
      62_696_000_000, 3_899_000_000,
    ]);
  });

  it("AMZN: three segments; North America and International are regions, AWS is not, so they stay segments", () => {
    const s = drawn("AMZN");
    expect(s.by).toBe("segment");
    expect(labels(s)).toEqual([
      "North America",
      "International",
      "Amazon Web Services",
    ]);
    expect(s.revenue.map((r) => r.prev)).toEqual([
      100_068_000_000, 36_761_000_000, 30_873_000_000,
    ]);
    expect(s.operating).toHaveLength(3);
  });

  it("GOOGL: three segments 0.09% short of revenue are drawn; the parts are the finest set that sums", () => {
    const s = drawn("GOOGL");
    const rev = fixture("GOOGL").statement.lines.revenue!;
    expect(Math.abs(total(s.revenue) - rev) / rev).toBeGreaterThan(0.0005);
    expect(labels(s)).toEqual(["Google Services", "Google Cloud", "All Other"]);
    // Advertising is Search + YouTube + Network: the three are drawn, not their total.
    expect(s.revenue[0].parts?.map((p) => p.member)).toEqual([
      "goog:GoogleSearchOtherMember",
      "goog:YouTubeAdvertisingRevenueMember",
      "goog:GoogleNetworkMember",
      "goog:SubscriptionsPlatformsAndDevicesRevenueMember",
    ]);
    expect(total(s.revenue[0].parts!)).toBe(s.revenue[0].value);
  });

  it("TSLA: segments filed under a different revenue concept than its statement line are still found", () => {
    const s = drawn("TSLA");
    expect(labels(s)).toEqual(["Automotive", "Energy Generation and Storage"]);
    // It reports segment gross profit, not operating income: no callout.
    expect(s.operating).toBeUndefined();
  });

  it("MSFT: a fiscal Q4 is the 10-K year less the 10-Q nine months, segment by segment", () => {
    const f = fixture("MSFT");
    expect(f.filings).toHaveLength(2);
    const s = drawn("MSFT");
    expect(s.derived).toBe(true);
    const pbp = f.facts.filter(
      (x) =>
        x.concept === "RevenueFromContractWithCustomerExcludingAssessedTax" &&
        x.dims.StatementBusinessSegmentsAxis ===
          "msft:ProductivityAndBusinessProcessesMember" &&
        !x.dims.ProductOrServiceAxis,
    );
    const year = pbp.find(
      (x) => x.end === "2026-06-30" && x.start === "2025-07-01",
    )!;
    const nine = pbp.find(
      (x) => x.end === "2026-03-31" && x.start === "2025-07-01",
    )!;
    expect(s.revenue[0].value).toBe(year.value - nine.value);
    expect(total(s.revenue)).toBeCloseTo(f.statement.lines.revenue!, -6);
    expect(s.revenue.every((r) => r.prev !== undefined)).toBe(true);
    expect(s.operating).toHaveLength(3);
  });
});

describe("segmentsOf — regions give way to products", () => {
  it("AAPL: five regional segments, so iPhone, Mac, iPad, Wearables and Services — and the regions’ operating income", () => {
    const s = drawn("AAPL");
    expect(s.by).toBe("product");
    // In the order the filing tags them: the statement's Services line comes first.
    expect(s.revenue.map((r) => r.member)).toEqual([
      "us-gaap:ServiceMember",
      "aapl:IPhoneMember",
      "aapl:MacMember",
      "aapl:IPadMember",
      "aapl:WearablesHomeandAccessoriesMember",
    ]);
    // Products is iPhone + Mac + iPad + Wearables, so it is not drawn beside them.
    expect(s.revenue.map((r) => r.member)).not.toContain(
      "us-gaap:ProductMember",
    );
    expect(total(s.revenue)).toBe(fixture("AAPL").statement.lines.revenue);
    expect(s.operating?.map((o) => o.label)).toEqual([
      "Americas",
      "Europe",
      "Greater China",
      "Japan",
      "Rest of Asia Pacific",
    ]);
    expect(s.revenue.every((r) => r.prev !== undefined && !r.parts)).toBe(true);
  });

  it("regional segments with no product split that sums are drawn as segments", () => {
    const f = fixture("AAPL");
    const noProducts = f.facts.filter((x) => !x.dims.ProductOrServiceAxis);
    const s = segmentsOf(f.statement, noProducts).segments!;
    expect(s.by).toBe("segment");
    expect(labels(s)[0]).toBe("Americas");
  });
});

describe("segmentsOf — no column, and why", () => {
  it("DIS: segments over revenue by its intersegment sales; the eliminations member is not a segment", () => {
    const r = read("DIS");
    expect(r.absent?.reason).toBe("unbalanced");
    if (r.absent?.reason !== "unbalanced") return;
    expect(r.absent.revenue).toBe(fixture("DIS").statement.lines.revenue);
    expect(r.absent.sum).toBeGreaterThan(r.absent.revenue * 1.005);
  });

  it("UNH: a total member beside its parts overshoots, and is not quietly dropped", () => {
    expect(read("UNH").absent?.reason).toBe("unbalanced");
  });

  it("NFLX: one reportable segment", () => {
    expect(read("NFLX").absent).toEqual({ reason: "single" });
  });

  it("V: a product split but no segments — the products are not drawn in their place", () => {
    expect(read("V").absent).toEqual({ reason: "none" });
  });

  it("nothing filed", () => {
    expect(segmentsOf(fixture("META").statement, []).absent).toEqual({
      reason: "none",
    });
  });
});

describe("the breakdowns read", () => {
  const seg = { StatementBusinessSegmentsAxis: "x:AMember" };
  it("segment, product, both — and the operating-segments tag changes nothing", () => {
    expect(isSegmentBreakdown(seg)).toBe(true);
    expect(isSegmentBreakdown({ ProductOrServiceAxis: "x:PMember" })).toBe(
      true,
    );
    expect(
      isSegmentBreakdown({ ...seg, ProductOrServiceAxis: "x:PMember" }),
    ).toBe(true);
    expect(
      isSegmentBreakdown({
        ...seg,
        ConsolidationItemsAxis: "srt:OperatingSegmentsMember",
      }),
    ).toBe(true);
  });

  it("not eliminations, corporate, a region, a customer, or no breakdown at all", () => {
    expect(isSegmentBreakdown({})).toBe(false);
    expect(
      isSegmentBreakdown({
        ConsolidationItemsAxis: "srt:OperatingSegmentsMember",
      }),
    ).toBe(false);
    expect(
      isSegmentBreakdown({
        ...seg,
        ConsolidationItemsAxis: "srt:IntersegmentEliminationMember",
      }),
    ).toBe(false);
    expect(
      isSegmentBreakdown({
        ConsolidationItemsAxis: "us-gaap:CorporateNonSegmentMember",
      }),
    ).toBe(false);
    expect(
      isSegmentBreakdown({ ...seg, StatementGeographicalAxis: "country:US" }),
    ).toBe(false);
    expect(
      isSegmentBreakdown({
        ...seg,
        MajorCustomersAxis: "x:ExternalCustomersMember",
      }),
    ).toBe(false);
  });
});

describe("partition — the largest set that sums, or nothing", () => {
  const c = (member: string, value: number) => ({ member, value });

  it("drops a member that is the sum of others drawn beside it", () => {
    const got = partition(
      [
        c("Products", 80),
        c("Services", 30),
        c("iPhone", 55),
        c("Mac", 15),
        c("iPad", 10),
      ],
      110,
    );
    expect(got?.map((x) => x.member)).toEqual([
      "Services",
      "iPhone",
      "Mac",
      "iPad",
    ]);
  });

  it("within half a percent, not more", () => {
    expect(partition([c("a", 60), c("b", 39.6)], 100)).toHaveLength(2);
    expect(partition([c("a", 60), c("b", 39.4)], 100)).toBeUndefined();
  });

  it("refuses when two different sets of the largest size both sum: the filing has not said which", () => {
    expect(
      partition([c("a", 50), c("b", 50), c("c", 50)], 100),
    ).toBeUndefined();
  });

  it("cannot draw a negative member, so a split that needs one is not drawn", () => {
    expect(
      partition([c("fees", 70), c("data", 50), c("incentives", -20)], 100),
    ).toBeUndefined();
  });

  it("needs two parts at least, and gives up past twenty-two candidates", () => {
    expect(partition([c("a", 100)], 100)).toBeUndefined();
    const many = Array.from({ length: 23 }, (_, i) => c(`m${i}`, i + 1));
    expect(partition(many, 276)).toBeUndefined();
  });
});

describe("names", () => {
  it("reads a member as words", () => {
    expect(nameOfMember("meta:FamilyOfAppsMember")).toBe("Family of Apps");
    expect(nameOfMember("nvda:ComputeAndNetworkingSegmentMember")).toBe(
      "Compute and Networking",
    );
    expect(nameOfMember("nvda:AICloudsIndustrialEnterpriseMember")).toBe(
      "AI Clouds Industrial Enterprise",
    );
    expect(nameOfMember("us-gaap:ServiceMember")).toBe("Service");
  });

  it("the filer’s labels win where it has them, and a trailing “Segment” goes", () => {
    const s = drawn("AMZN");
    const named = withLabels(s, {
      "amzn:AmazonWebServicesSegmentMember": "AWS",
      "amzn:NorthAmericaSegmentMember": "North America Segment",
    });
    expect(labels(named)).toEqual(["North America", "International", "AWS"]);
    expect(named.operating?.[2].label).toBe("AWS");
    expect(named.revenue[2].value).toBe(s.revenue[2].value);
  });

  it("asks for every member a column and its callout name", () => {
    expect(membersOf(drawn("META"))).toEqual([
      "meta:FamilyOfAppsMember",
      "us-gaap:AdvertisingMember",
      "us-gaap:ServiceOtherMember",
      "meta:RealityLabsMember",
      "meta:FamilyOfAppsMember",
      "meta:RealityLabsMember",
    ]);
  });

  it("knows a region from a business", () => {
    for (const r of [
      "Americas",
      "Europe",
      "Greater China",
      "Japan",
      "Rest of Asia Pacific",
      "International",
      "Europe, Middle East and Africa",
      "U.S. and Canada",
      "North America Segment",
    ])
      expect(isRegion(r), r).toBe(true);
    for (const b of [
      "Amazon Web Services",
      "Family of Apps",
      "Graphics",
      "Other",
      "Asia Pacific Consumer Banking",
      "",
    ])
      expect(isRegion(b), b).toBe(false);
  });

  it("a short filer name for the caption, and the ticker where SEC shouts", () => {
    expect(shortFiler("Apple Inc.", "AAPL")).toBe("Apple");
    expect(shortFiler("Meta Platforms, Inc.", "META")).toBe("Meta Platforms");
    expect(shortFiler("NVIDIA CORP", "NVDA")).toBe("NVDA");
    expect(shortFiler(undefined, "XYZ")).toBe("XYZ");
  });
});

describe("words", () => {
  it("captions which axis is drawn", () => {
    expect(segmentCaption(drawn("AAPL"), "Apple")).toBe(
      "By product · Apple reports its segments by region",
    );
    expect(segmentCaption(drawn("META"), "Meta Platforms")).toBe("By segment");
  });

  it("says why there is no column, with the figures where there are figures", () => {
    expect(segmentNote({ reason: "none" }, "Visa")).toMatch(
      /^No segments in this filing/,
    );
    expect(segmentNote({ reason: "single" }, "Netflix")).toMatch(
      /^Netflix reports one segment/,
    );
    expect(
      segmentNote(
        { reason: "unbalanced", sum: 25_813_000_000, revenue: 25_248_000_000 },
        "DIS",
      ),
    ).toBe(
      "Segments don’t sum to revenue ($25.8B against $25.2B), so no segment column is drawn rather than an “Other” nobody filed.",
    );
    expect(
      segmentNote(
        { reason: "too-large", bytes: 31_000_000, limit: 20_000_000 },
        "X",
      ),
    ).toMatch(/31 MB, more than the 20 MB/);
    expect(segmentNote({ reason: "failed", message: "sec 503" }, "X")).toMatch(
      /could not be read \(sec 503\)/,
    );
  });

  it("states the segments’ operating income against the company’s when they differ", () => {
    const nvda = fixture("NVDA");
    expect(
      operatingNote(
        drawn("NVDA"),
        nvda.statement.lines.operatingIncome,
        nvda.statement.lines.revenue!,
      ),
    ).toBe(
      "The segments’ operating income sums to $66.6B against $63.7B for the company: the filer reports the difference outside its segments.",
    );
    const meta = fixture("META");
    expect(
      operatingNote(
        drawn("META"),
        meta.statement.lines.operatingIncome,
        meta.statement.lines.revenue!,
      ),
    ).toBeUndefined();
  });
});
