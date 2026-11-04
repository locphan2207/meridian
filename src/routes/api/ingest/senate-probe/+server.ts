/**
 * `POST /api/ingest/senate-probe` — **TEMPORARY. Removed after one production
 * call.**
 *
 * Why it exists: the Politicians tab (issue #126, `design/politicians.md`
 * sections 3 and 11) reads only the House. The Senate's disclosure site,
 * `efdsearch.senate.gov`, wants an "I agree" step before any search, and from a
 * cloud container its Akamai front answered that POST with 403 "Access
 * Denied". The owner wants one test from the production VM's address before
 * deciding whether the Senate is buildable. The owner has agreed to the eFD
 * terms (the 5 U.S.C. § 13107(c) prohibitions) on Meridian's behalf,
 * 2026-11-01, so the probe ticks the box.
 *
 * It makes three requests, a second apart, and stops at the first that is not
 * 2xx/3xx: the search page (CSRF cookie and form token), the agreement POST,
 * and a five-row report search over the last 30 days. It answers, per step,
 * `{ step, status, ms, location?, akamai, snippet }`. No cookie value and no
 * token is ever returned or logged. No retries.
 *
 * Same `INGEST_TOKEN` check as the other ingest routes. The User-Agent is the
 * truthful one the SEC, Wikidata and Commons reads send (`secUserAgent`) —
 * `http.ts`'s own is browser-shaped and is deliberately not used. Plain
 * `fetch` rather than `http.ts`, because `upstream` neither keeps cookies nor
 * exposes redirects or the status of a non-OK answer; teaching it to would be
 * a larger change than a route that is deleted next week.
 *
 * Not in `check:api`, not on any schedule. Never cached.
 */

import { json } from '@sveltejs/kit';
import { ingestAllowed } from '$lib/server/history/config';
import { secUserAgent } from '$lib/server/sources/sec';
import {
	cookieHeader,
	efdDate,
	isAkamai,
	mergeCookies,
	parseCsrfToken,
	scrub,
	snippetOf
} from '$lib/server/senateProbe';
import type { RequestHandler } from './$types';

export const prerender = false;

const HEADER = 'x-ingest-token';
const BASE = 'https://efdsearch.senate.gov';
const PAUSE_MS = 1000;
const TIMEOUT_MS = 20_000;

const denied = () =>
	json({ error: 'not authorised' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Step {
	step: string;
	status: number;
	ms: number;
	location?: string;
	akamai: boolean;
	snippet: string;
	recordsTotal?: number;
	firstRow?: unknown;
	error?: string;
}

export const POST: RequestHandler = async ({ request }) => {
	if (!ingestAllowed(request.headers.get(HEADER))) return denied();

	const jar = new Map<string, string>();
	const steps: Step[] = [];
	let token: string | undefined;
	const secrets = () => [token, ...jar.values()];

	async function send(step: string, path: string, init: RequestInit & { headers: Record<string, string> }) {
		const started = Date.now();
		const cookie = cookieHeader(jar);
		try {
			const res = await fetch(BASE + path, {
				...init,
				redirect: 'manual',
				signal: AbortSignal.timeout(TIMEOUT_MS),
				headers: {
					'User-Agent': secUserAgent(),
					'Accept-Language': 'en-US,en;q=0.9',
					...(cookie ? { Cookie: cookie } : {}),
					...init.headers
				}
			});
			mergeCookies(jar, res.headers.getSetCookie());
			const body = await res.text();
			const location = res.headers.get('location') ?? undefined;
			const out: Step = {
				step,
				status: res.status,
				ms: Date.now() - started,
				...(location ? { location } : {}),
				akamai: isAkamai(res.headers.get('content-type'), body),
				snippet: scrub(snippetOf(body), secrets())
			};
			steps.push(out);
			return { res, body, out };
		} catch (e) {
			steps.push({
				step,
				status: 0,
				ms: Date.now() - started,
				akamai: false,
				snippet: '',
				error: scrub(e instanceof Error ? e.message : String(e), secrets())
			});
			return undefined;
		}
	}

	const ok = (r: Awaited<ReturnType<typeof send>>) => !!r && r.res.status >= 200 && r.res.status < 400;
	const done = () => json({ steps }, { headers: { 'Cache-Control': 'no-store' } });

	// 1. The search page — following the redirect to /search/home/ by hand, so the cookie rides along.
	let r = await send('1 GET /search/', '/search/', { method: 'GET', headers: { Accept: 'text/html' } });
	if (ok(r) && r!.res.status >= 300 && r!.out.location) {
		await sleep(PAUSE_MS);
		const next = new URL(r!.out.location, BASE);
		r = await send('1b GET ' + next.pathname, next.pathname + next.search, {
			method: 'GET',
			headers: { Accept: 'text/html', Referer: `${BASE}/search/` }
		});
	}
	if (!ok(r)) return done();
	token = parseCsrfToken(r!.body);
	if (!token) {
		steps[steps.length - 1].error = 'no csrfmiddlewaretoken in the form';
		return done();
	}

	// 2. Agree to the terms.
	await sleep(PAUSE_MS);
	r = await send('2 POST /search/home/', '/search/home/', {
		method: 'POST',
		headers: {
			Accept: 'text/html',
			'Content-Type': 'application/x-www-form-urlencoded',
			Origin: BASE,
			Referer: `${BASE}/search/home/`
		},
		body: new URLSearchParams({ prohibition_agreement: '1', csrfmiddlewaretoken: token })
	});
	if (!ok(r)) return done();
	// The agreement may rotate the CSRF cookie; the search header must carry the current one.
	const csrfCookie = jar.get('csrftoken');
	if (csrfCookie) token = csrfCookie;

	// 3. A five-row report search over the last 30 days.
	await sleep(PAUSE_MS);
	const now = new Date();
	const from = new Date(now.getTime() - 30 * 86_400_000);
	r = await send('3 POST /search/report/data/', '/search/report/data/', {
		method: 'POST',
		headers: {
			Accept: 'application/json, text/javascript, */*; q=0.01',
			'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
			'X-CSRFToken': token,
			'X-Requested-With': 'XMLHttpRequest',
			Origin: BASE,
			Referer: `${BASE}/search/`
		},
		body: new URLSearchParams({
			start: '0',
			length: '5',
			report_types: '[11]',
			filer_types: '[]',
			submitted_start_date: `${efdDate(from)} 00:00:00`,
			submitted_end_date: `${efdDate(now)} 23:59:59`,
			candidate_state: '',
			senator_state: '',
			office_id: '',
			first_name: '',
			last_name: ''
		})
	});
	if (r) {
		try {
			const parsed = JSON.parse(r.body) as { recordsTotal?: number; data?: unknown[] };
			if (typeof parsed.recordsTotal === 'number') r.out.recordsTotal = parsed.recordsTotal;
			if (parsed.data?.length) r.out.firstRow = parsed.data[0];
		} catch {
			// Not JSON: the snippet says what it was.
		}
	}
	return done();
};
