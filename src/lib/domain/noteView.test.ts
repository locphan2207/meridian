import { describe, expect, it } from "vitest";
import {
  completeTag,
  markSpans,
  noteMetaParts,
  stepTag,
  tagQuery,
} from "./noteView";
import { sentimentOf, tagSpans } from "./notes";

const NY = "America/New_York";
// 2026-11-30 15:00 New York.
const WRITTEN = Date.UTC(2026, 10, 30, 20, 0);

describe("noteMetaParts", () => {
  const full = {
    price: 341,
    basis: "close" as const,
    meridian: "tilt bearish",
    about: "2026-11-19",
    writtenAt: WRITTEN,
  };

  it("draws every part, in order, as the design words them", () => {
    const parts = noteMetaParts(full, 355.58, { timeZone: NY });
    expect(parts.map((p) => `${p.label} ${p.value}`)).toEqual([
      "at 341.00 close",
      "since +4.28%",
      "Meridian then: tilt bearish",
      "about Nov 19",
    ]);
    expect(parts[1]).toMatchObject({ kind: "since", direction: "up" });
  });

  it("signs a loss with a real minus and says so", () => {
    const since = noteMetaParts(full, 300, { timeZone: NY }).find(
      (p) => p.kind === "since",
    );
    expect(since).toMatchObject({ value: "−12.02%", direction: "down" });
  });

  it("words each basis as the header does, and a live price takes none", () => {
    const at = (basis: "live" | "close" | "pre" | "post") =>
      noteMetaParts({ ...full, basis }, undefined, { timeZone: NY })[0].value;
    expect(at("live")).toBe("341.00");
    expect(at("close")).toBe("341.00 close");
    expect(at("post")).toBe("341.00 after hours");
    expect(at("pre")).toBe("341.00 pre-market");
    expect(
      noteMetaParts({ ...full, price: 1234.5, basis: undefined }, undefined)[0]
        .value,
    ).toBe("1,234.50");
  });

  it("leaves out every absent part rather than drawing a dash", () => {
    const none = noteMetaParts(
      { about: "2026-11-30", writtenAt: WRITTEN },
      355,
      { timeZone: NY },
    );
    expect(none).toEqual([]);
    const noHeadline = noteMetaParts(full, undefined, { timeZone: NY });
    expect(noHeadline.map((p) => p.kind)).toEqual(["at", "meridian", "about"]);
    const noPrice = noteMetaParts({ ...full, price: undefined }, 355, {
      timeZone: NY,
    });
    expect(noPrice.map((p) => p.kind)).toEqual(["meridian", "about"]);
    const blankStance = noteMetaParts({ ...full, meridian: "  " }, 355, {
      timeZone: NY,
    });
    expect(blankStance.map((p) => p.kind)).not.toContain("meridian");
    expect(
      noteMetaParts({ ...full, about: "nope" }, 355, { timeZone: NY }).map(
        (p) => p.kind,
      ),
    ).not.toContain("about");
  });

  it('omits "since" for the kept-as-saved line', () => {
    expect(
      noteMetaParts(full, 355, { since: false, timeZone: NY }).map(
        (p) => p.kind,
      ),
    ).toEqual(["at", "meridian", "about"]);
  });

  it('draws "about" only when the day differs from the day written, on the reader\'s clock', () => {
    const today = { ...full, about: "2026-11-30" };
    expect(
      noteMetaParts(today, undefined, { timeZone: NY }).map((p) => p.kind),
    ).not.toContain("about");
    // 20:00 UTC on the 30th is already the 1st in Tokyo.
    expect(
      noteMetaParts(today, undefined, { timeZone: "Asia/Tokyo" }).at(-1),
    ).toMatchObject({
      kind: "about",
      value: "Nov 30",
    });
  });
});

describe("tagQuery", () => {
  it("opens on a bare # and offers the three tags in the buttons' order", () => {
    expect(tagQuery("Bounced #")).toEqual({
      start: 8,
      end: 9,
      query: "",
      matches: ["bullish", "neutral", "bearish"],
    });
  });

  it("narrows by prefix in any letter case", () => {
    expect(tagQuery("off the 20-day #bu")?.matches).toEqual(["bullish"]);
    expect(tagQuery("#B")?.matches).toEqual(["bullish", "bearish"]);
    expect(tagQuery("#NE")?.query).toBe("NE");
  });

  it("closes when nothing matches, when a whole tag is written, or mid-word", () => {
    expect(tagQuery("#x")).toBeUndefined();
    expect(tagQuery("#bullish")).toBeUndefined();
    expect(tagQuery("#Bearish")).toBeUndefined();
    expect(tagQuery("foo#bu")).toBeUndefined();
    expect(tagQuery("no hash")).toBeUndefined();
    expect(tagQuery("#bu", 2)).toBeUndefined(); // the word continues after the caret
  });

  it("reads at the caret, not the end", () => {
    expect(tagQuery("a #ne b", 5)).toMatchObject({
      start: 2,
      end: 5,
      matches: ["neutral"],
    });
    expect(tagQuery("a #ne b", 7)).toBeUndefined();
  });
});

describe("completeTag", () => {
  it("completes the fragment, adds a space and puts the caret after it", () => {
    const q = tagQuery("off the 20-day #bu")!;
    const edit = completeTag("off the 20-day #bu", q, "bullish");
    expect(edit).toEqual({ text: "off the 20-day #bullish ", cursor: 24 });
    expect(sentimentOf(edit.text)).toBe("bullish");
  });

  it("reuses whitespace that already follows", () => {
    const text = "a #ne b";
    expect(completeTag(text, tagQuery(text, 5)!, "neutral")).toEqual({
      text: "a #neutral b",
      cursor: 11,
    });
  });

  it("makes the completed tag the one that counts", () => {
    const text = "#bearish then #bu";
    expect(
      sentimentOf(completeTag(text, tagQuery(text)!, "bullish").text),
    ).toBe("bullish");
  });
});

describe("markSpans", () => {
  it("is one plain run a span with no query", () => {
    const out = markSpans(tagSpans("Out #bullish"), "");
    expect(out.map((o) => o.runs)).toEqual([
      [{ text: "Out ", mark: false }],
      [{ text: "#bullish", mark: false }],
    ]);
  });

  it("marks every match in any letter case", () => {
    const out = markSpans(tagSpans("Margin held; margins up"), "MARGIN");
    expect(out[0].runs).toEqual([
      { text: "Margin", mark: true },
      { text: " held; ", mark: false },
      { text: "margin", mark: true },
      { text: "s up", mark: false },
    ]);
  });

  it("marks both sides of a match across the tag's edge", () => {
    const out = markSpans(tagSpans("Out #bullish now"), "t #bu");
    expect(
      out.map((o) => o.runs.filter((r) => r.mark).map((r) => r.text)),
    ).toEqual([["t "], ["#bu"], []]);
    expect(out[1].span.tag).toBe("bullish");
  });
});

describe("stepTag", () => {
  it("moves with the arrows, wrapping, and jumps with Home and End", () => {
    expect(stepTag(0, "ArrowRight")).toBe(1);
    expect(stepTag(2, "ArrowDown")).toBe(0);
    expect(stepTag(0, "ArrowLeft")).toBe(2);
    expect(stepTag(1, "ArrowUp")).toBe(0);
    expect(stepTag(1, "Home")).toBe(0);
    expect(stepTag(0, "End")).toBe(2);
    expect(stepTag(0, " ")).toBeUndefined();
  });
});
