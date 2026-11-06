import { describe, expect, it } from "vitest";

import {
  PRO_FEATURES,
  SUBSCRIPTION_STATUSES,
  type SubscriptionStatus,
} from "$lib/data/api";
import {
  allows,
  denialFor,
  entitlements,
  FREE_WATCHLIST,
  isSubscriptionStatus,
  planOf,
  PRO_WATCHLIST,
  statusEntitles,
  supersedes,
} from "./billing";

/**
 * The paid tier's pure half.
 *
 * Everything here is a question with a security consequence, so the tests are
 * written to fail closed. Three themes:
 *
 * **An unknown status must not entitle.** The mapping is exhaustive over the
 * statuses Stripe publishes today, and the guard rejects anything else — so a
 * status invented in a later API version arrives as "not one of ours" rather
 * than falling through a default that happens to grant the product away.
 *
 * **Access is derived, never stored.** `planOf` is the only thing that turns a
 * subscription into a plan, so a lapsed subscription stops entitling without
 * anything having to remember to clear a flag.
 *
 * **Out-of-order webhooks must not resurrect a cancelled subscription.**
 * `supersedes` is what stands between Stripe's at-least-once, unordered
 * delivery and an account that cancelled last week still being served.
 */

const sub = (status: SubscriptionStatus) => ({ status });

describe("subscription status", () => {
  it("accepts every status Stripe publishes", () => {
    for (const status of SUBSCRIPTION_STATUSES) {
      expect(isSubscriptionStatus(status)).toBe(true);
    }
  });

  it("rejects anything else, including near-misses", () => {
    for (const value of [
      "ACTIVE",
      "Active",
      "live",
      "pro",
      "",
      "active ",
      null,
      undefined,
      1,
      {},
    ]) {
      expect(isSubscriptionStatus(value)).toBe(false);
    }
  });

  it("entitles only active, trialing and past_due", () => {
    const entitling = SUBSCRIPTION_STATUSES.filter(statusEntitles);
    expect([...entitling].sort()).toEqual(["active", "past_due", "trialing"]);
  });

  /*
   * Spelled out one by one rather than as the complement of the list above, so
   * that adding a status to `ENTITLING` cannot quietly satisfy both assertions.
   */
  it("does not entitle a subscription that never completed, lapsed or paused", () => {
    expect(statusEntitles("incomplete")).toBe(false);
    expect(statusEntitles("incomplete_expired")).toBe(false);
    expect(statusEntitles("canceled")).toBe(false);
    expect(statusEntitles("unpaid")).toBe(false);
    expect(statusEntitles("paused")).toBe(false);
  });
});

describe("planOf", () => {
  it("is free with no subscription at all", () => {
    expect(planOf(undefined)).toBe("free");
    expect(planOf(null)).toBe("free");
  });

  it("is pro while paying, trialing, or inside the retry window", () => {
    expect(planOf(sub("active"))).toBe("pro");
    expect(planOf(sub("trialing"))).toBe("pro");
    expect(planOf(sub("past_due"))).toBe("pro");
  });

  it("drops back to free once the retries are exhausted or it is cancelled", () => {
    expect(planOf(sub("unpaid"))).toBe("free");
    expect(planOf(sub("canceled"))).toBe("free");
    expect(planOf(sub("incomplete"))).toBe("free");
    expect(planOf(sub("paused"))).toBe("free");
  });
});

describe("entitlements", () => {
  it("gives free nothing that is gated", () => {
    expect(entitlements("free").features).toEqual([]);
    for (const feature of PRO_FEATURES)
      expect(allows("free", feature)).toBe(false);
  });

  it("gives pro every gated feature", () => {
    for (const feature of PRO_FEATURES)
      expect(allows("pro", feature)).toBe(true);
  });

  /*
   * The free cap is the one the app already shipped with. Raising it for Pro is
   * additive; lowering it for free would take something away from every account
   * that already exists, which this pins against.
   */
  it("leaves the free watchlist cap where it was and raises it for pro", () => {
    expect(entitlements("free").watchlistSize).toBe(FREE_WATCHLIST);
    expect(entitlements("pro").watchlistSize).toBe(PRO_WATCHLIST);
    expect(PRO_WATCHLIST).toBeGreaterThan(FREE_WATCHLIST);
  });

  it("has a sentence for every gated feature, naming what is behind the wall", () => {
    for (const feature of PRO_FEATURES) {
      const sentence = denialFor(feature);
      expect(sentence).toMatch(/Meridian Pro/);
      // A refusal that does not say what it is guarding reads as a bug.
      expect(sentence.length).toBeGreaterThan("Meridian Pro".length);
    }
  });
});

describe("supersedes", () => {
  it("applies the first event for a subscription", () => {
    expect(supersedes(1000, undefined)).toBe(true);
  });

  it("applies a newer event", () => {
    expect(supersedes(2000, 1000)).toBe(true);
  });

  /*
   * The case that matters: Stripe delivers out of order, so a `deleted` can be
   * followed by the `updated` that preceded it. Applying that stale update
   * would leave a cancelled subscription looking active.
   */
  it("refuses an event older than what is stored", () => {
    expect(supersedes(1000, 2000)).toBe(false);
  });

  /*
   * Redelivery is Stripe retrying something we already applied. It lands here
   * as a no-op, which is what makes the webhook idempotent without a
   * processed-event table.
   */
  it("treats a redelivery as applying the same state again, not as a rollback", () => {
    expect(supersedes(1000, 1000)).toBe(true);
  });
});
