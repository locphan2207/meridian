import { describe, expect, it } from "vitest";

import {
  daysBetween,
  monthsApart,
  nextQuarterEnd,
  SEARCH_TO,
  searchDays,
} from "./reportDay";

/**
 * The report days these are pinned against were read off Nasdaq's earnings
 * calendar on 21 October 2026: JPMorgan's September quarter on 13 October,
 * Walmart's July quarter on 20 August, Apple's June quarter on 30 July.
 */
describe("searchDays", () => {
  it("starts at the lag and works outward, earlier first on a tie", () => {
    // Walmart's July quarter, searched from the twenty-day lag of the
    // quarter before it: the 20th (Thursday) is the first day read.
    expect(searchDays("2026-07-31", "2026-10-21", 20).slice(0, 3)).toEqual([
      "2026-08-20",
      "2026-08-19",
      "2026-08-21",
    ]);
  });

  it("never reads a weekend", () => {
    const days = searchDays("2026-06-27", "2026-10-21");
    expect(
      days.every(
        (d) => ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()),
      ),
    ).toBe(true);
  });

  it("runs from one week to ten after the quarter end", () => {
    const days = searchDays("2026-06-30", "2026-12-31").sort();
    expect(days[0]).toBe("2026-07-07");
    expect(
      daysBetween("2026-06-30", days[days.length - 1]),
    ).toBeLessThanOrEqual(SEARCH_TO);
    expect(days).toHaveLength(46);
  });

  it("stops at today, because a day that has not happened lists no print", () => {
    // JPMorgan's September quarter, asked on the 21st.
    const days = searchDays("2026-09-30", "2026-10-21", 13);
    expect(days[0]).toBe("2026-10-13");
    expect(days.every((d) => d <= "2026-10-21")).toBe(true);
    expect(days).toHaveLength(11);
  });

  it("finds Apple within its first wave from the lag of its next report", () => {
    // Apple's next report is 2 November for the quarter ending 26 September:
    // 37 days. June's quarter closed 27 June and reported 30 July, 33 days out.
    const lag = daysBetween("2026-09-26", "2026-11-02")!;
    expect(lag).toBe(37);
    const days = searchDays("2026-06-27", "2026-10-21", lag);
    expect(days.indexOf("2026-07-30")).toBeLessThan(6);
  });

  it("answers nothing for a date it cannot read", () => {
    expect(searchDays("June", "2026-10-21")).toEqual([]);
  });
});

describe("nextQuarterEnd", () => {
  it("steps a month-end quarter to the month-end three on", () => {
    expect(nextQuarterEnd("2026-06-30")).toBe("2026-09-30");
    expect(nextQuarterEnd("2026-07-31")).toBe("2026-10-31");
    expect(nextQuarterEnd("2025-11-30")).toBe("2026-02-28");
  });

  it("steps a 52/53-week quarter thirteen weeks", () => {
    expect(nextQuarterEnd("2026-06-27")).toBe("2026-09-26");
    expect(nextQuarterEnd("2026-07-26")).toBe("2026-10-25");
  });
});

describe("monthsApart", () => {
  it("is the distance between two fiscal months, across a year end", () => {
    expect(monthsApart("2025-12", "2026-01")).toBe(1);
    expect(monthsApart("2026-06", "2026-09")).toBe(3);
    expect(monthsApart("2026-06", undefined)).toBeUndefined();
  });
});

describe("searchDays on a known weekday", () => {
  it("reads the company's weekday a week either side of the lag before the days beside it", () => {
    // NVIDIA reports Wednesdays at a lag of 24 to 31 days. Found at 31
    // (26 August for July), its April quarter — 20 May, 24 days — is in
    // the first three days read.
    const days = searchDays("2026-04-26", "2026-10-21", 31, 3);
    expect(days.slice(0, 3)).toEqual([
      "2026-05-27",
      "2026-05-20",
      "2026-06-03",
    ]);
  });
});
