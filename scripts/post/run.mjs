/**
 * The X poster: what Meridian posts to its X account, posted — or, until the
 * X API is set up, sent to a Discord channel as drafts to post by hand.
 *
 *   node scripts/post/run.mjs                 # X once approved, unless X_POSTING=off; else Discord with its webhook
 *   node scripts/post/run.mjs --dry-run       # never sends; writes each post to --out
 *   node scripts/post/run.mjs --force --only=map,signals --dry-run   # ignore the hours, two kinds
 *
 * Run by `.github/workflows/post-x.yml` on a schedule; nothing on the VM runs
 * it. It is a reader of the public site like any other: it reads `/api/*` to
 * decide what to post (`domain/socialPost.ts` — every rule and every word is
 * there, and tested), opens the page whose share card it attaches in a
 * headless Chromium, presses **Copy image** and takes the PNG off the
 * clipboard — the very bytes a reader would paste, drawn by the card the
 * owner designed for X — and posts it with the API, the link in a reply.
 *
 * ## Options
 *
 * - Where a run sends its posts, the first that applies:
 *   1. `--dry-run`: nowhere. Each post is written to `--out`; nothing is recorded, though the run counts its drafts against the day's cap as a live run counts its posts.
 *   2. **X**, when `X_OAUTH2_TOKEN` is set and `X_POSTING` is not `off`: an
 *      OAuth 2.0 access token for the account, which the workflow's "Sign in
 *      to X" step makes from the refresh token Approve X kept (`x-token.mjs`,
 *      `domain/xAuth.ts`) — so posting is on once the owner has approved.
 *      `X_POSTING=off` is the kill switch (owner, 4 December 2026). With a Discord webhook too, each
 *      post's link is sent there.
 *   3. **Discord**, when `DISCORD_WEBHOOK_URL` is set: each draft is two
 *      messages in the webhook's channel — the post's text with its card,
 *      then the reply — ready to copy into X by hand. A draft sent is
 *      recorded like a post, so it is never sent twice and the daily cap holds.
 *   4. Otherwise nowhere, as `--dry-run`.
 * - Which kind may post is `mayPost`: a flow first, whenever there is one; at
 *   the close, with nothing posted, the day's fallback — the map when SPY
 *   moved 1.5% or QQQ 2.0% either way in today's session (`indexDay`, read
 *   from `/api/snapshots` as the map card's header reads them), else the
 *   signals; at most one post a day; nothing at weekends (owner, 4 December
 *   2026).
 * - `--force` ignores each kind's hours (`WINDOWS`), but not which fallback
 *   the day has. Every other rule holds.
 * - `--manual` is a run someone started by hand (the workflow passes it for
 *   `workflow_dispatch`): the day's cap does not stop it, and it stops after
 *   one post — one a day is the schedule's rule, each manual run posts one
 *   more. Every other rule holds; the post is recorded, so the schedule counts it.
 * - `--only=map,flow,signals` limits the kinds. A fallback named here posts
 *   whatever the day's fallback is, so `--force --only=map` drafts the map on
 *   a quiet day.
 * - `--base=` the site (`MERIDIAN_BASE`, default https://meridianstock.app).
 * - `--state=` the record of what was posted (default `state/posted.json`),
 *   written after every live post so a run that dies never posts twice.
 * - `--out=` where every post's text, reply and PNG are written (default `out/`).
 * - `--card=flow:/terminal/AAPL/earnings` captures that one card into `--out`
 *   and posts nothing — for checking a card, or how one looks now.
 *
 * Playwright is not a dependency of this project, as for `check:ui`: it is
 * looked for at `PLAYWRIGHT_ROOT`, then here, `/tmp/` and the global root.
 */

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const require = createRequire(join(ROOT, 'package.json'));

/* ---- Arguments ------------------------------------------------------------------ */

const args = Object.fromEntries(
	process.argv.slice(2).map((a) => {
		const [k, ...v] = a.replace(/^--/, '').split('=');
		return [k, v.length ? v.join('=') : true];
	})
);
const BASE = (args.base || process.env.MERIDIAN_BASE || 'https://meridianstock.app').replace(/\/$/, '');
const STATE = args.state || join(ROOT, 'state/posted.json');
const OUT = args.out || join(ROOT, 'out');
const FORCE = Boolean(args.force);
const MANUAL = Boolean(args.manual);
/** The kinds, in the order a run tries them: `ORDER` in `socialPost.ts`, checked below. */
const KINDS = ['flow', 'map', 'signals'];
const NAMED = args.only ? new Set(String(args.only).split(',')) : new Set();
const ONLY = args.only ? NAMED : new Set(KINDS);
for (const k of ONLY) if (!KINDS.includes(k)) fail(`--only: no kind "${k}"; the kinds are ${KINDS.join(', ')}`);

/** The account's OAuth 2.0 access token, two hours long: `x-token.mjs` makes it. */
const TOKEN = process.env.X_OAUTH2_TOKEN?.trim() || undefined;
/** The kill switch: `X_POSTING=off` posts nothing to X, approved or not. */
const X_OFF = process.env.X_POSTING?.trim() === 'off';

/**
 * A channel's webhook: `https://discord.com/api/webhooks/{id}/{token}`. An
 * invite (`discord.gg/…`) or anything else is refused by name, so a pasted
 * invite fails the run at once rather than every draft one by one.
 */
const DISCORD = process.env.DISCORD_WEBHOOK_URL?.trim() || undefined;
if (DISCORD && !/^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(DISCORD)) {
	fail('DISCORD_WEBHOOK_URL is not a webhook URL (https://discord.com/api/webhooks/…): an invite link will not do — make one under the channel\'s Edit Channel → Integrations → Webhooks');
}

/** Where this run sends its posts: see the docblock. */
const MODE = args['dry-run'] ? 'dry' : TOKEN && !X_OFF ? 'x' : DISCORD ? 'discord' : 'dry';
const LIVE = MODE === 'x';

/** Flow posts a run, at most, and statements checked a run. */
const FLOW_PER_RUN = 2;
const FLOW_CHECKS = 30;
/** Trending names whose read is tried before the kind gives up. */
const SIGNALS_TRIES = 5;

function fail(message) {
	console.error(`[post] ${message}`);
	process.exit(2);
}
const log = (line) => console.log(`[post] ${line}`);

/* ---- The domain, through Vite (as check:api loads it) ---------------------------------- */

const { createServer } = require('vite');
const vite = await createServer({ configFile: join(ROOT, 'vite.config.ts'), server: { middlewareMode: true }, logLevel: 'error' });
const social = await vite.ssrLoadModule('/src/lib/domain/socialPost.ts');
const { easternOf } = await vite.ssrLoadModule('/src/lib/domain/intraday.ts');
await vite.close();
if (social.ORDER.join() !== KINDS.join()) fail(`KINDS (${KINDS}) is not socialPost's ORDER (${social.ORDER})`);

/* ---- Reading the site -------------------------------------------------------------- */

/**
 * The poster's token (`design/plus.md` §3). The Flow — `/api/income` and the
 * Earnings tab's card — is Meridian Plus while billing is on, and the poster
 * has no account: `POSTER_TOKEN` in the `x-meridian-poster` header entitles
 * its GETs to the four market features and nothing else. Sent on its own
 * fetches and, in the browser, only to this site's `/api/**` (`capture`), never
 * to the fonts or images the page loads from other hosts. Unset, it is not
 * sent; under 32 characters, the server treats it as unset.
 */
const POSTER_TOKEN = process.env.POSTER_TOKEN?.trim() || '';
const POSTER_HEADER = 'x-meridian-poster';

/**
 * A read of the site. A failure below HTTP — Node's bare "fetch failed" over a
 * reset or refused connection, its reason in `cause` — is tried once more
 * after two seconds, and its cause is named if it fails again: on 15
 * December 2026 one such blip on the runner cost the day's only post, and
 * the log said only "fetch failed". An HTTP answer is never retried.
 */
async function api(path) {
	const headers = { accept: 'application/json', 'user-agent': 'MeridianPoster/1.0' };
	if (POSTER_TOKEN) headers[POSTER_HEADER] = POSTER_TOKEN;
	let r;
	for (let attempt = 0; ; attempt++) {
		try {
			r = await fetch(`${BASE}${path}`, { headers });
			break;
		} catch (e) {
			const cause = e.cause?.code ?? e.cause?.message ?? e.name;
			if (attempt >= 1) throw new Error(`${path}: ${e.message}${cause && cause !== e.message ? ` (${cause})` : ''}`);
			log(`${path}: ${e.message}${cause && cause !== e.message ? ` (${cause})` : ''} — trying once more`);
			await new Promise((resolve) => setTimeout(resolve, 2000));
		}
	}
	const body = await r.json().catch(() => ({}));
	if (r.status === 402) {
		throw new Error(`${path} answered 402 (${body.error ?? 'payment required'}): POSTER_TOKEN is ${POSTER_TOKEN ? 'not accepted' : 'missing'}`);
	}
	if (!r.ok) throw new Error(`${path} answered ${r.status}: ${body.error ?? r.statusText}`);
	return body;
}

let capsRead;
/** Every listing of $10B or more: symbol → market cap and name, from the screener. */
function caps() {
	capsRead ??= (async () => {
		const cap = new Map();
		const name = new Map();
		for (let page = 1, pages = 1; page <= pages; page++) {
			const s = await api(`/api/screen?f=cap:gt:${social.SIGNALS_MIN_CAP}&page=${page}`);
			pages = s.pages;
			for (const r of s.rows) {
				if (r.marketCap !== undefined) cap.set(r.symbol, r.marketCap);
				name.set(r.symbol, r.name);
			}
		}
		return { cap, name };
	})();
	return capsRead;
}

/* ---- What to post ----------------------------------------------------------------- */

const now = easternOf(Date.now());
const today = now.date;

async function plan(kind, state) {
	switch (kind) {
		case 'map':
			return [social.mapPost(await api('/api/overview'), today)];
		case 'flow': {
			const { cap, name } = await caps();
			const dates = [];
			for (let d = 0; d < social.FLOW_CALENDAR_DAYS; d++) {
				const date = social.addDays(today, -d);
				const day = social.weekday(date);
				if (day !== 0 && day !== 6) dates.push(date);
			}
			const days = [];
			for (let i = 0; i < dates.length; i += 4) {
				const wave = await Promise.allSettled(dates.slice(i, i + 4).map((d) => api(`/api/reports/${d}`)));
				for (const r of wave) {
					if (r.status === 'fulfilled') days.push(r.value);
					else log(`flow: ${r.reason.message}`);
				}
			}
			const out = [];
			for (const c of social.flowCandidates(days, cap, state).slice(0, FLOW_CHECKS)) {
				if (out.filter((p) => !social.isSkip(p)).length >= FLOW_PER_RUN) break;
				try {
					const [income, history] = await Promise.all([api(`/api/income/${c.symbol}`), api(`/api/earnings/${c.symbol}`)]);
					// A locked answer is not the history a post is written from.
					if (history.locked) {
						throw new Error(`/api/earnings/${c.symbol} answered locked: POSTER_TOKEN is ${POSTER_TOKEN ? 'not accepted' : 'missing'}`);
					}
					out.push(social.flowPost(c, name.get(c.symbol), income, history, today));
				} catch (e) {
					out.push({ skip: `${c.symbol}: ${e.message}` });
				}
			}
			return out.length ? out : [{ skip: 'no large company reported in the window' }];
		}
		case 'signals': {
			// A holiday is no session: the map's own read says so (`closedToday`).
			const closed = social.closedToday(await api('/api/overview'), today);
			if (closed) return [closed];
			const { cap } = await caps();
			const rows = social.signalsCandidates(await api('/api/social'), cap, state, today);
			const out = [];
			for (const row of rows.slice(0, SIGNALS_TRIES)) {
				try {
					const p = social.signalsPost(row, await api(`/api/read/${row.symbol}`), today);
					out.push(p);
					if (!social.isSkip(p)) break;
				} catch (e) {
					out.push({ skip: `${row.symbol}: ${e.message}` });
				}
			}
			return out.length ? out : [{ skip: 'nothing to post today' }];
		}
	}
}

/* ---- The card ----------------------------------------------------------------------- */

/** Each card's Share button, as `check:ui`'s `shareCards` suite finds it. */
const SHARE_BUTTON = {
	map: 'button[aria-haspopup="dialog"][aria-label^="Share"]',
	flow: 'button[aria-haspopup="dialog"][aria-label$="earnings"]',
	signals: 'button[aria-haspopup="dialog"][aria-label$="signals"]'
};

let browserOpen;
function browser() {
	browserOpen ??= (async () => {
		const roots = [process.env.PLAYWRIGHT_ROOT && join(process.env.PLAYWRIGHT_ROOT, 'x.js'), join(ROOT, 'x.js'), '/tmp/x.js'];
		try {
			roots.push(join(execSync('npm root -g').toString().trim(), 'x.js'));
		} catch {
			/* no global root */
		}
		for (const root of roots.filter(Boolean)) {
			for (const pkg of ['playwright', 'playwright-core']) {
				try {
					const { chromium } = createRequire(root)(pkg);
					return await chromium.launch();
				} catch (e) {
					if (e.code !== 'MODULE_NOT_FOUND') throw e;
				}
			}
		}
		throw new Error('playwright not found: cd /tmp && npm i playwright && npx playwright install chromium');
	})();
	return browserOpen;
}

/**
 * The card as a PNG: the page opened in New York's zone (so its stamps say
 * the market's time, not the runner's UTC), its Share panel opened, Copy
 * image pressed, and the PNG read back off the clipboard.
 */
async function capture(card) {
	const b = await browser();
	const ctx = await b.newContext({
		viewport: { width: 1440, height: 900 },
		timezoneId: 'America/New_York',
		locale: 'en-US',
		permissions: ['clipboard-read', 'clipboard-write']
	});
	// The token rides only this site's API reads — not `extraHTTPHeaders`,
	// which Playwright sends to every host the page touches.
	if (POSTER_TOKEN) {
		await ctx.route(`${BASE}/api/**`, (route) =>
			route.continue({ headers: { ...route.request().headers(), [POSTER_HEADER]: POSTER_TOKEN } })
		);
	}
	try {
		const page = await ctx.newPage();
		await page.goto(`${BASE}${card.path}`, { waitUntil: 'domcontentloaded' });
		const selector = SHARE_BUTTON[card.kind];
		await page.waitForFunction(
			(s) => {
				const el = document.querySelector(s);
				return el && !el.disabled && el.getAttribute('aria-disabled') !== 'true';
			},
			selector,
			{ timeout: 60_000 }
		);
		await page.locator(selector).first().click();
		await page.waitForSelector('[role="dialog"] svg[data-share-card]', { timeout: 20_000 });
		const copy = page.locator('[role="dialog"] button.primary');
		await page.waitForFunction(() => document.querySelector('[role="dialog"] button.primary')?.disabled === false, null, { timeout: 60_000 });
		// The card lays out again once its faces land and its last reads settle.
		await page.waitForTimeout(2500);
		await copy.click();
		await page.waitForFunction(
			() => /copied|could not|can’t/.test(document.querySelector('[role="dialog"] button.primary')?.textContent ?? ''),
			null,
			{ timeout: 30_000 }
		);
		const label = (await copy.textContent())?.trim();
		if (!/copied/.test(label ?? '')) throw new Error(`Copy image said "${label}"`);
		const b64 = await page.evaluate(async () => {
			const [item] = await navigator.clipboard.read();
			const bytes = new Uint8Array(await (await item.getType('image/png')).arrayBuffer());
			let s = '';
			for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
			return btoa(s);
		});
		return Buffer.from(b64, 'base64');
	} finally {
		await ctx.close();
	}
}

/* ---- Posting ------------------------------------------------------------------------- */

const X = 'https://api.x.com/2';

async function x(method, url, body, contentType) {
	const headers = { authorization: `Bearer ${TOKEN}` };
	if (contentType) headers['content-type'] = contentType;
	const r = await fetch(url, { method, headers, body });
	const answer = await r.json().catch(() => ({}));
	if (!r.ok) {
		const words = answer.detail ?? answer.title ?? answer.errors?.map((e) => e.message).join('; ') ?? r.statusText;
		const e = new Error(`X answered ${r.status} to ${url.replace(X, '')}: ${words}`);
		e.status = r.status;
		throw e;
	}
	return answer;
}

async function upload(png) {
	const form = new FormData();
	form.append('media', new Blob([png], { type: 'image/png' }), 'card.png');
	form.append('media_category', 'tweet_image');
	form.append('media_type', 'image/png');
	const answer = await x('POST', `${X}/media/upload`, form);
	const id = answer.data?.id ?? answer.media_id_string;
	if (!id) throw new Error(`X's upload answered no media id: ${JSON.stringify(answer).slice(0, 200)}`);
	return id;
}

async function publish(post, png) {
	const media = png ? await upload(png) : undefined;
	const main = await x(
		'POST',
		`${X}/tweets`,
		JSON.stringify({ text: post.text, ...(media ? { media: { media_ids: [media] } } : {}) }),
		'application/json'
	);
	const id = main.data.id;
	try {
		await x('POST', `${X}/tweets`, JSON.stringify({ text: post.reply, reply: { in_reply_to_tweet_id: id } }), 'application/json');
	} catch (e) {
		// The post is out; it is recorded so it is never posted again.
		log(`${post.key}: posted as ${id}, but its reply failed — ${e.message}`);
		failures++;
	}
	return id;
}

/* ---- Discord ------------------------------------------------------------------------- */

/** One webhook message, with a PNG if given; mentions off; a 429 waits as told, twice at most. */
async function discord(payload, file) {
	for (let attempt = 0; attempt < 3; attempt++) {
		const form = new FormData();
		form.append(
			'payload_json',
			JSON.stringify({ allowed_mentions: { parse: [] }, ...payload, ...(file ? { attachments: [{ id: 0, filename: file.name }] } : {}) })
		);
		if (file) form.append('files[0]', new Blob([file.bytes], { type: 'image/png' }), file.name);
		const r = await fetch(`${DISCORD}?wait=true`, { method: 'POST', body: form });
		if (r.status === 429) {
			const body = await r.json().catch(() => ({}));
			await new Promise((resolve) => setTimeout(resolve, Math.ceil((body.retry_after ?? 1) * 1000)));
			continue;
		}
		if (!r.ok) {
			const e = new Error(`Discord answered ${r.status}: ${(await r.text().catch(() => '')).slice(0, 200)}`);
			e.status = r.status;
			throw e;
		}
		return;
	}
	const e = new Error('Discord kept answering 429');
	e.status = 429;
	throw e;
}

/** Suppress the link's preview, so the reply is a line to copy, not a card. */
const SUPPRESS_EMBEDS = 1 << 2;

/**
 * A draft as two messages, each exactly what goes into X so a long-press
 * copies it whole: the post's text with its card, then the reply. The
 * sender's name says which kind it is.
 */
async function deliver(post, png, slug) {
	const username = `Meridian draft · ${post.kind}`;
	await discord({ username, content: post.text }, png ? { name: `${slug}.png`, bytes: png } : undefined);
	await discord({ username, content: post.reply, flags: SUPPRESS_EMBEDS });
}

/* ---- The run ----------------------------------------------------------------------- */

// What the site sells, and whether this run can read the Flow (§3 of design/plus.md).
try {
	const terms = await api('/api/plus');
	log(
		!terms.billable
			? 'billing off — nothing gated'
			: POSTER_TOKEN
				? 'billing on, POSTER_TOKEN set'
				: 'billing on, POSTER_TOKEN unset — flow posts will be refused'
	);
} catch (e) {
	log(`plan terms: ${e.message}`);
}
if (args.card) {
	const [kind, ...path] = String(args.card).split(':');
	if (!SHARE_BUTTON[kind]) fail(`--card: no card "${kind}"; the cards are ${Object.keys(SHARE_BUTTON).join(', ')}`);
	mkdirSync(OUT, { recursive: true });
	const png = await capture({ kind, path: path.join(':') });
	const file = join(OUT, `card-${kind}.png`);
	writeFileSync(file, png);
	log(`${file}: ${png.length} bytes`);
	await (await browserOpen).close();
	process.exit(0);
}

let state = social.parseState(readText(STATE));
let failures = 0;
let made = 0;
mkdirSync(OUT, { recursive: true });

function readText(path) {
	try {
		return readFileSync(path, 'utf8');
	} catch {
		return undefined;
	}
}

log(`${{ x: 'LIVE to X', discord: 'drafts to Discord', dry: 'dry run' }[MODE]} · ${BASE} · New York ${today} ${String(Math.floor(now.minutes / 60)).padStart(2, '0')}:${String(now.minutes % 60).padStart(2, '0')} · ${social.postedOn(state, today)} posted today`);
if (MODE === 'dry' && !args['dry-run']) log(`sending nowhere: ${X_OFF ? 'X_POSTING is off' : 'X is not approved yet (no X_OAUTH2_TOKEN)'} and DISCORD_WEBHOOK_URL is not set`);

/** Today's index moves, which choose the fallback; a failed read is not a big day. */
let day;
try {
	day = social.indexDay(await api('/api/snapshots?symbols=SPY,QQQ'), today);
} catch (e) {
	day = { big: false };
	log(`index moves: ${e.message}`);
}
const fmt = (v) => (v === undefined ? 'not today’s' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`);
log(`index moves: SPY ${fmt(day.spy)}, QQQ ${fmt(day.qqq)} · ${day.big ? 'a big day' : 'not a big day'}: the fallback is the ${social.fallbackKind(day)}`);

run: for (const kind of KINDS) {
	if (!ONLY.has(kind)) continue;
	const may = social.mayPost(kind, now, state, { day, force: FORCE, named: NAMED.has(kind), manual: MANUAL, madeInRun: made });
	if (may !== true) {
		log(`${kind}: ${may.skip}`);
		continue;
	}
	let posts;
	try {
		posts = await plan(kind, state);
	} catch (e) {
		log(`${kind}: ${e.message}`);
		failures++;
		continue;
	}
	for (const post of posts) {
		if (social.isSkip(post)) {
			log(`${kind}: ${post.skip}`);
			continue;
		}
		if ((MANUAL ? made : social.postedOn(state, today)) >= social.DAILY_CAP) {
			log(`stopping: ${social.DAILY_CAP} posts ${MANUAL ? 'this run' : 'today'} already`);
			break run;
		}
		let png;
		if (post.card) {
			try {
				png = await capture(post.card);
			} catch (e) {
				// The card is the post; no card, no post.
				log(`${post.key}: the card did not copy — ${e.message}`);
				failures++;
				continue;
			}
		}
		const slug = `${String(++made).padStart(2, '0')}-${post.key.replace(/[^A-Za-z0-9-]+/g, '_')}`;
		writeFileSync(join(OUT, `${slug}.txt`), `${post.text}\n\n--- reply ---\n${post.reply}\n`);
		if (png) writeFileSync(join(OUT, `${slug}.png`), png);
		// On a GitHub runner, the run's page shows each draft ready to copy;
		// the cards are in the run's `drafts` artifact under the same name.
		if (process.env.GITHUB_STEP_SUMMARY) {
			appendFileSync(
				process.env.GITHUB_STEP_SUMMARY,
				`### ${post.kind}${png ? ` · card \`${slug}.png\`` : ''}\n\n\`\`\`text\n${post.text}\n\`\`\`\n\nReply:\n\n\`\`\`text\n${post.reply}\n\`\`\`\n\n`
			);
		}

		if (MODE === 'dry') {
			log(`${post.key}: would post (${social.postLength(post.text)} chars${png ? `, card ${png.length} bytes` : ''}) → ${slug}`);
			// Held in memory only, so the rest of the run decides as a live one would.
			state = social.recorded(state, { key: post.key, kind: post.kind, date: post.date, symbol: post.symbol, at: Date.now() }, today);
			continue;
		}
		try {
			let id;
			if (MODE === 'x') id = await publish(post, png);
			else await deliver(post, png, slug);
			const { key, kind: k, date, symbol } = post;
			state = social.recorded(state, { key, kind: k, date, symbol, id, via: MODE, at: Date.now() }, today);
			mkdirSync(dirname(STATE), { recursive: true });
			writeFileSync(STATE, `${JSON.stringify(state, null, '\t')}\n`);
			if (MODE === 'x') {
				log(`${post.key}: posted https://x.com/i/status/${id}`);
				if (DISCORD) {
					await discord({ username: `Meridian · ${post.kind}`, content: `Posted to X: https://x.com/i/status/${id}` }).catch((e) =>
						log(`${post.key}: the Discord note failed — ${e.message}`)
					);
				}
			} else {
				log(`${post.key}: sent to Discord → ${slug}`);
			}
		} catch (e) {
			log(`${post.key}: ${e.message}`);
			failures++;
			// A refusal of the account or webhook (401/403/404), no credit left (402) or its rate (429) is not this post's fault: stop.
			if ([401, 402, 403, 404, 429].includes(e.status)) break run;
		}
	}
}

if (browserOpen) await (await browserOpen).close();
log(`done: ${made} ${{ x: 'posted', discord: 'sent to Discord', dry: 'drafted' }[MODE]}, ${failures} failed`);
process.exit(failures ? 1 : 0);
