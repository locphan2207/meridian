import { describe, expect, it } from "vitest";

import { isRefusal, outcome } from "./failure";

/**
 * The precedence a failable panel draws in.
 *
 * The case these exist for is the last one: a settled read with no value is
 * "none" — "no listed options", "not being discussed" — only when nothing
 * failed. Before failures were kept, a 502 and a 402 both arrived there.
 */

const outage = { message: "cboe 502", status: 502 };
const paywall = {
  message: "The option chain is part of Meridian Pro",
  status: 402,
};

describe("outcome", () => {
  it("draws data in hand even when a refresh behind it failed", () => {
    expect(outcome(true, false, outage)).toBe("data");
    expect(outcome(true, true, undefined)).toBe("data");
  });

  it("draws a skeleton while nothing is known and a request is out", () => {
    expect(outcome(false, true, undefined)).toBe("pending");
  });

  it("tells a paywall from an outage", () => {
    expect(outcome(false, false, paywall)).toBe("refused");
    expect(outcome(false, false, outage)).toBe("failed");
  });

  it("treats a failure with no status — a network error — as a failure", () => {
    expect(outcome(false, false, { message: "Failed to fetch" })).toBe(
      "failed",
    );
  });

  it('says "none" only when the read settled and nothing failed', () => {
    expect(outcome(false, false, undefined)).toBe("none");
  });
});

describe("isRefusal", () => {
  it("is the 402 and nothing else", () => {
    expect(isRefusal(paywall)).toBe(true);
    expect(isRefusal(outage)).toBe(false);
    expect(isRefusal({ message: "Sign in to continue", status: 401 })).toBe(
      false,
    );
    expect(isRefusal(undefined)).toBe(false);
  });
});
