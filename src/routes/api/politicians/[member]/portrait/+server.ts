/**
 * `GET /api/politicians/P000197/portrait` — a member of Congress's portrait,
 * as an image, for the `<img>` on the Politicians tab.
 *
 * Keyed by bioguide ID, never by file: the file is the one Wikidata's image
 * statement (P18) names for that ID, chosen as the profile chooses a logo
 * (`domain/congressMembers.ts`, `portraitsOf`), and only for an ID on one of
 * the chambers' current lists. So this route cannot be pointed at anything
 * else on Commons. The bytes are read through `sources/commons.ts` exactly as
 * `/api/logo` reads them — 256px wide, served only when they are the type
 * their name says — under the same headers, for the same reason: the URL can
 * be opened on its own, so it forbids everything an image does not need.
 *
 * A malformed ID, no such current member, or no portrait Wikidata can be sure
 * of is a 404. A chamber list or Wikidata that failed is its own status, never
 * "no portrait". A day at the edge, the portrait read's own TTL.
 */

import { BIOGUIDE } from '$lib/domain/congressMembers';
import { failed, notFound } from '$lib/server/respond';
import { logoImage } from '$lib/server/sources/commons';
import { portraitFile } from '$lib/server/sources/congressMembers';
import type { RequestHandler } from './$types';

export const prerender = false;

const DAY_S = 24 * 60 * 60;

export const GET: RequestHandler = async ({ params }) => {
	const id = params.member ?? '';
	if (!BIOGUIDE.test(id)) return notFound(id || 'member');

	try {
		const file = await portraitFile(id);
		if (file === undefined) return notFound(id);
		if (!file) return notFound(`${id} portrait`);
		const image = await logoImage(file.file);
		if (!image) return notFound(`${id} portrait`);
		return new Response(new Uint8Array(image.bytes), {
			headers: {
				'Content-Type': image.type,
				'Content-Length': String(image.bytes.byteLength),
				'Cache-Control': `public, max-age=${DAY_S}, stale-while-revalidate=${DAY_S}`,
				'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; sandbox",
				'X-Content-Type-Options': 'nosniff'
			}
		});
	} catch (e) {
		return failed(e);
	}
};
