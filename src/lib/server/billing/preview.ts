/**
 * The owner's preview of Meridian Plus without Stripe — the server half
 * (`domain/plusPreview.ts` has the rules and the reasons).
 *
 * `previewFor` runs in `hooks.server.ts` on every request and is the only
 * thing that turns `PLUS_PREVIEW` into `locals.preview`. Everything that
 * answers differently for a preview account reads that field — `access`,
 * `gatedCache`, `plusTerms`, and the accounts layer through `session.preview`
 * — so the gate and the slices are the same code a paying deployment runs,
 * fed a state instead of a Stripe record.
 *
 * ## Why it is safe
 *
 * - **Nobody else is touched.** The switch unset, or a session whose address
 *   is not listed, returns before any read and sets nothing: no cookie, no
 *   header, no field. A browser that carries the preview cookie without a
 *   matched session has it deleted, and nothing else.
 * - **Listed is not enough.** The account's address must be verified, read
 *   from the accounts store (held a minute per uid) through `previewAccount`,
 *   which repairs a stale "unconfirmed" from Identity Platform, because anyone
 *   can sign up with an address they do not own.
 * - **Nothing is stored.** The chosen state is the reader's own cookie; the
 *   subscription it stands for is built per request and never written. No
 *   Stripe call, no `trialOwedAt`, no list or note touched.
 * - **Billing stays off for everyone else.** `billable()` is unchanged, so
 *   `/api/billing/*` still answers 404 and the memory driver still refuses
 *   production; the preview never constructs a payments driver.
 * - **Every answer it changes is `private, no-store`** (`gatedCache`,
 *   `/api/plus`), so no cache can hand a preview body to anyone else.
 */

import type { Cookies } from '@sveltejs/kit';
import type { ApiPlusPreview } from '$lib/data/api';
import {
	decodeView,
	encodeView,
	listed,
	parsePreviewList,
	PREVIEW_COOKIE,
	previewLogLine,
	previewMatches,
	type PreviewList
} from '$lib/domain/plusPreview';
import { previewAccount } from '$lib/server/accounts';
import type { Session } from '$lib/server/accounts/ports';

/** A request from a preview account: who, and the state it is viewing as. */
export interface PreviewGrant {
	uid: string;
	view: ApiPlusPreview;
}

let list: PreviewList | undefined;

/** `PLUS_PREVIEW`, parsed once; the startup line says how many addresses, never which. */
export function previewList(): PreviewList {
	if (list) return list;
	list = parsePreviewList(process.env.PLUS_PREVIEW);
	const line = previewLogLine(list);
	if (line) console.log(`[meridian] ${line}`);
	return list;
}

/** Test seam: forgets the parsed switch, and the verified memo, so a suite can vary them. */
export function resetPreview(): void {
	list = undefined;
	verified.clear();
}

/**
 * Whether a listed account's address is verified. A yes is held a minute per
 * uid; a no is not held, so the request after the owner opens the
 * verification mail is already previewed — on our action page at once, on
 * Google's hosted page within the accounts layer's minute between lookups.
 * Only listed accounts are read.
 */
const VERIFIED_MS = 60_000;
const verified = new Map<string, number>();

async function verifiedAccount(uid: string, now: number): Promise<boolean> {
	const at = verified.get(uid);
	if (at !== undefined && now - at < VERIFIED_MS) return true;
	// The stored copy, repaired from Identity Platform when it says
	// unconfirmed (at most once a minute): a link opened on Google's hosted
	// page confirms the address there and not in the store.
	const account = await previewAccount(uid);
	const ok = !!account && previewMatches(previewList(), account);
	if (ok) verified.set(uid, now);
	else verified.delete(uid);
	return ok;
}

/** The cookie's attributes: readable by the page (it holds no secret), sent only to this site. */
const COOKIE = { path: '/', httpOnly: false, sameSite: 'lax', secure: true, maxAge: 60 * 60 * 24 * 30 } as const;

function secureFor(url: URL): boolean {
	// `localhost` over http in `npm run dev`; every deployed origin is https.
	return url.protocol === 'https:';
}

/**
 * The preview for this request, or `null` — and the cookie kept in step.
 *
 * A matched session with no cookie gets one (Free), so the page knows from
 * its first response that it is previewing. No match and a cookie: deleted.
 * No cookie and no match: nothing at all.
 */
export async function previewFor(
	session: Session | null,
	cookies: Cookies,
	url: URL,
	now = Date.now()
): Promise<PreviewGrant | null> {
	const raw = cookies.get(PREVIEW_COOKIE);
	let grant: PreviewGrant | null = null;

	if (session && listed(previewList(), session.email)) {
		try {
			if (await verifiedAccount(session.uid, now)) grant = { uid: session.uid, view: decodeView(raw) };
		} catch (e) {
			// A store that did not answer: no preview this request, the cookie kept.
			console.warn('[meridian] PLUS_PREVIEW: could not read the account', e instanceof Error ? e.message : e);
			return null;
		}
	}

	if (grant && raw !== encodeView(grant.view)) setView(cookies, url, grant.view);
	if (!grant && raw !== undefined) clearView(cookies, url);
	return grant;
}

/** Writes the chosen state to the reader's browser. */
export function setView(cookies: Cookies, url: URL, view: ApiPlusPreview): void {
	cookies.set(PREVIEW_COOKIE, encodeView(view), { ...COOKIE, secure: secureFor(url) });
}

/** Removes it — on sign-out, and from any browser no longer previewing. */
export function clearView(cookies: Cookies, url: URL): void {
	cookies.delete(PREVIEW_COOKIE, { path: '/', secure: secureFor(url) });
}

/**
 * After a sign-in or sign-up answered for `user`: marks a preview account's
 * browser at once, so the page can reload into the preview rather than wait
 * for its next request. The answer already carries `emailVerified`, from the
 * store, so this reads nothing.
 */
export function markAfterAuth(cookies: Cookies, url: URL, user: { email: string; emailVerified: boolean }): void {
	if (!previewMatches(previewList(), user)) return;
	if (cookies.get(PREVIEW_COOKIE) === undefined) setView(cookies, url, decodeView(undefined));
}
