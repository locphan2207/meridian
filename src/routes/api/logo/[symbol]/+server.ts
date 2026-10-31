/**
 * `GET /api/logo/INTC` — the company's logo, as an image, for the `<img>` on
 * the profile.
 *
 * Keyed by symbol, never by file: the file is the one the profile's
 * Wikidata read names (`server/profile.ts`), so this route cannot be pointed
 * at anything else on Commons, let alone off it. The bytes are served only
 * when they are the image type their name says (`domain/profile.ts`,
 * `imageTypeOf`).
 *
 * An SVG can carry script. An `<img>` never runs it, but the URL can be
 * opened on its own, so every answer forbids everything an image does not
 * need — `default-src 'none'`, inline styles only, and a sandbox — and
 * `nosniff` stops a browser second-guessing the type.
 *
 * No logo is a 404, held like any unknown thing; the profile only names this
 * route when it has a logo, so a 404 is the rare case of the file not being
 * an image. A day at the edge, the profile's own TTL: the file a company's
 * logo is can change when the profile does, and not before.
 */

import { profile } from "$lib/server/profile";
import { failed, notFound } from "$lib/server/respond";
import { logoImage } from "$lib/server/sources/commons";
import type { RequestHandler } from "./$types";

export const prerender = false;

const DAY_S = 24 * 60 * 60;

export const GET: RequestHandler = async ({ params }) => {
  const symbol = params.symbol?.toUpperCase() ?? "";
  if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol))
    return notFound(symbol || "symbol");

  try {
    const file = (await profile(symbol)).logo?.file;
    if (!file) return notFound(`${symbol} logo`);
    const image = await logoImage(file);
    if (!image) return notFound(`${symbol} logo`);
    return new Response(new Uint8Array(image.bytes), {
      headers: {
        "Content-Type": image.type,
        "Content-Length": String(image.bytes.byteLength),
        "Cache-Control": `public, max-age=${DAY_S}, stale-while-revalidate=${DAY_S}`,
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return failed(e);
  }
};
