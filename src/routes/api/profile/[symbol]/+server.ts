/**
 * `GET /api/profile/INTC` — the company profile at the top of Overview: the
 * company's description, headquarters, inception, founders, CEO, headcount
 * and logo, from Nasdaq, the SEC and Wikidata (`server/profile.ts`).
 *
 * A fund is a 200 with most of it absent, not a 404: SPY is a real listing
 * with no founders. A malformed symbol is the 404; every read failing is
 * the first failure's own status; some failing is a 200 with `partial`.
 *
 * Public, not gated — the company record is the terminal's core. Held at the
 * edge for exactly as long as the server holds it, a day, or five minutes
 * when a read failed: `ttlOf` is the one number both read.
 */

import type { ApiProfile } from "$lib/data/api";
import { profile, ttlOf } from "$lib/server/profile";
import { failed, notFound, ok } from "$lib/server/respond";
import type { RequestHandler } from "./$types";

export const prerender = false;

export const GET: RequestHandler = async ({ params }) => {
  const symbol = params.symbol?.toUpperCase() ?? "";
  if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol))
    return notFound(symbol || "symbol");

  try {
    const answer = await profile(symbol);
    const maxAge = Math.round(ttlOf(answer) / 1000);
    return ok(answer satisfies ApiProfile, { maxAge, swr: maxAge });
  } catch (e) {
    return failed(e);
  }
};
