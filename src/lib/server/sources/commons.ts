/**
 * Wikimedia Commons — the bytes of a company's logo, which Wikidata names.
 *
 * The page never loads a Commons URL itself, because `/api/*` is the only
 * thing it talks to; `/api/logo/:symbol` reads the file through here. The
 * route is keyed by symbol, never by file name, so it cannot be asked to
 * fetch anything Wikidata did not name as that company's logo.
 *
 * `Special:FilePath` redirects to the file on upload.wikimedia.org; the two
 * hosts share one gate (`http.ts`). An SVG is read as it is — a mark drawn
 * small should stay sharp — and a raster is asked for at 256px wide, which
 * Commons renders, so a 4000px PNG is not carried to be drawn at 40.
 *
 * What comes back is served only when its first bytes are the image type its
 * name says (`imageTypeOf`). Anything else is no logo: an answer, not a
 * failure — and so is a `404`, a file Commons does not have. A week in memory, capped at 512 KB a file: a logo on Commons is
 * replaced by uploading a new file under a new name, which Wikidata then
 * points to, and the profile that names it is re-read daily.
 */

import { imageTypeOf, type ImageType } from "$lib/domain/profile";
import { cached } from "../cache";
import { TooLarge, upstream, UpstreamError } from "../http";
import { secUserAgent } from "./sec";

const WEEK_MS = 7 * 24 * 60 * 60_000;
export const LOGO_LIMIT = 512 * 1024;

export interface LogoImage {
  type: ImageType;
  bytes: Buffer;
}

export async function logoImage(file: string): Promise<LogoImage | null> {
  return cached(`commons:logo:${file}`, { ttl: WEEK_MS }, async () => {
    const svg = /\.svg$/i.test(file);
    const url = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}${svg ? "" : "?width=256"}`;
    let bytes: Buffer;
    try {
      bytes = await upstream<Buffer>(url, {
        source: "commons",
        accept: "binary",
        maxBytes: LOGO_LIMIT,
        headers: { "User-Agent": secUserAgent(), Accept: "image/*" },
      });
    } catch (e) {
      if (e instanceof TooLarge) return null;
      // No such file on Commons is no logo — an answer, held like one. A
      // refusal (403, 429) or an outage stays a failure.
      if (e instanceof UpstreamError && e.status === 404) return null;
      throw e;
    }
    // A raster's thumbnail is its own type or, for some sources, a PNG.
    const type =
      imageTypeOf(bytes, file) ??
      (svg ? undefined : imageTypeOf(bytes, "thumb.png"));
    return type ? { type, bytes } : null;
  });
}
