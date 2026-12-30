/**
 * Browser check — the real app, in a real engine, in the states a user hits.
 *
 *   npm run check:ui              every suite
 *   npm run check:ui -- --only=pending
 *   npm run check:ui -- --shots   write PNGs to /tmp/meridian-ui/
 *
 * `npm run check` typechecks, `npm run test` proves the pure functions and
 * `npm run check:api` proves the upstreams. All four passed for a long stretch
 * while the app threw `effect_update_depth_exceeded` on every page load, because
 * an infinite rune loop is not a type error, not a build error and not a
 * property of any pure function — it only exists once something renders. This is
 * the check that would have caught it in one second.
 *
 * ## Why it asserts on *states* rather than pixels
 *
 * A screenshot diff would fail every time a price moves, which here is always.
 * So the assertions are about which of the three answers a panel is giving:
 *
 *   pending  → a skeleton
 *   settled and empty → an em dash, or a stated absence
 *   failed   → an ErrorPanel
 *
 * Those are stable across sessions, market hours and price moves, and confusing
 * two of them is precisely the defect class this project keeps finding. The
 * `pending` and `error` suites manufacture the second and third states with
 * `page.route`, because otherwise a loopback dev server settles far too quickly
 * for the loading window to be observable at all.
 *
 * ## Noise that is not ours
 *
 * The TradingView embed 403s against its own support portal and cannot reach
 * `contentWindow` under a sandboxed profile. Both are external and neither is a
 * defect here, so `ours()` filters them and everything else counts.
 */

import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

// `fileURLToPath`, not `URL.pathname`: on Windows the latter yields `/C:/…`,
// which is not a path anything can `cd` to.
const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));

const require = createRequire(import.meta.url);

/*
 * playwright-core is deliberately not a dependency of this project.
 *
 * It is a 200MB-adjacent browser harness that no build, test or deploy path
 * needs, and pinning it into package.json would make every `npm ci` — including
 * the container that only ever runs `vite build` — pay for it. The driver asks
 * for it at runtime and prints the one-line install if it is missing.
 */
let chromium;
{
	// Resolved against a list rather than one path: the module legitimately lives
	// outside this project, so `require` from here would never see it.
	const roots = [
		import.meta.url,
		process.env.PLAYWRIGHT_ROOT && `file://${process.env.PLAYWRIGHT_ROOT}/`,
		'file:///tmp/',
		`file://${process.env.HOME}/`
	].filter(Boolean);

	for (const root of roots) {
		try {
			({ chromium } = createRequire(root)('playwright-core'));
			break;
		} catch {
			/* try the next root */
		}
	}

	if (!chromium) {
		console.error(
			'playwright-core not found.\n' +
				'It is intentionally not a project dependency — a browser harness that no\n' +
				'build, test or deploy path needs should not be in every `npm ci`.\n\n' +
				'  cd /tmp && npm init -y >/dev/null && npm install playwright-core\n'
		);
		process.exit(2);
	}
}

const CHROME =
	process.env.CHROME_PATH ??
	'/home/codespace/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome';

/**
 * The drawer's tabs, read out of the wire contract rather than restated.
 *
 * A second copy of this list is the bug that let the drawer draw Ownership
 * while preferences refused it, so the suite takes the list from `api.ts` and
 * checks the rendered bar against it, order and all.
 */
const DRAWER_TABS = (() => {
	const source = readFileSync(join(ROOT_DIR, 'src/lib/data/api.ts'), 'utf8');
	const body = source.match(/export const DRAWER_TABS = \[([^\]]*)\]/)?.[1];
	if (!body) throw new Error('DRAWER_TABS not found in src/lib/data/api.ts');
	return [...body.matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
})();

const PORT = Number(process.env.UI_PORT ?? 5199);
const BASE = `http://localhost:${PORT}`;
/** New York's date: what the server checks a note's `about` against, not the UTC day. */
const marketToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const SHOT_DIR = '/tmp/meridian-ui';

const argv = process.argv.slice(2);
const only = argv.find((a) => a.startsWith('--only='))?.slice('--only='.length);
const shots = argv.includes('--shots');

/* ---- Reporting -------------------------------------------------------- */

let failures = 0;
let checks = 0;

function check(label, cond, detail) {
	checks += 1;
	if (cond) {
		console.log(`  \x1b[32mok\x1b[0m   ${label}`);
	} else {
		failures += 1;
		const extra = detail === undefined ? '' : ` — ${JSON.stringify(detail)?.slice(0, 300)}`;
		console.log(`  \x1b[31mFAIL\x1b[0m ${label}${extra}`);
	}
}

const section = (name) => console.log(`\n\x1b[1m${name}\x1b[0m`);

/**
 * Whether a console message or failed response is this app's fault.
 *
 * The widget is an iframe from a third party: it logs its own warnings, fetches
 * its own support endpoints and is cross-origin by construction. Counting any of
 * that would mean this check never goes green and therefore never gets run.
 */
const ours = (text) =>
	!/tradingview|support[./]|incidentsmodel|contentWindow|SecurityError|Failed to load resource/i.test(
		text
	);

/* ---- Dev server ------------------------------------------------------- */

async function alive() {
	try {
		const r = await fetch(BASE, { signal: AbortSignal.timeout(1000) });
		return r.ok || r.status < 500;
	} catch {
		return false;
	}
}

/**
 * Starts a dev server unless one is already up on the port.
 *
 * Detached and in its own process group so that killing it later takes the Vite
 * child with it — a bare `spawn().kill()` leaves the actual server orphaned
 * holding the port, and the next run then silently tests the *previous* build.
 */
/** What a dev server this run started has printed, newest last; empty when one was reused. */
const serverLog = [];
/**
 * How many times that server has told its pages to reload — Vite's `page
 * reload` line, printed when a file it serves changes under it. Something
 * else in the same checkout rewriting `.svelte-kit/generated/` does it: a
 * second dev server starting, or `svelte-kit sync` from `npm run check`.
 * Counted so a check can say a page was reloaded under it (`assertClean`).
 */
let serverReloads = 0;

async function serve() {
	if (await alive()) {
		console.log(`  reusing dev server on ${BASE}`);
		return null;
	}

	/*
	 * Vite through Node directly, not through `npm run dev`.
	 *
	 * Going via npm means spawning `npm.cmd` on Windows, which Node 20+ refuses
	 * outright (`EINVAL`) unless `shell: true` — and `shell: true` with an args
	 * array concatenates rather than escapes them, which Node also warns about.
	 * Skipping the wrapper avoids both and starts the same process npm would.
	 */
	const proc = spawn(
		process.execPath,
		[
			join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js'),
			'dev',
			'--port',
			String(PORT),
			'--strictPort'
		],
		{ cwd: ROOT_DIR, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] }
	);
	// The server's own lines, kept for the preview suite, which reads the
	// memory driver's verification link from them (`phonePreview`).
	for (const stream of [proc.stdout, proc.stderr]) {
		stream.setEncoding('utf8');
		stream.on('data', (chunk) => {
			serverLog.push(chunk);
			serverReloads += chunk.match(/\bpage reload\b/g)?.length ?? 0;
			if (serverLog.length > 400) serverLog.splice(0, serverLog.length - 400);
		});
	}

	for (let i = 0; i < 60; i += 1) {
		await sleep(500);
		if (await alive()) {
			console.log(`  started dev server on ${BASE}`);
			return proc;
		}
	}
	throw new Error(`dev server did not come up on ${BASE}`);
}

/* ---- Page instrumentation --------------------------------------------- */

/**
 * Attaches the four recorders every suite reads.
 *
 * `apiCounts` is per-endpoint rather than a total because the failure it exists
 * to catch is a refetch storm — an effect that reads the state it writes will
 * request `/api/company` eighty times while the totals for every other endpoint
 * stay at one, and only a per-endpoint breakdown makes that visible.
 *
 * And per document: a storm is one page's effects asking again, and a page
 * that is loaded again starts every loader cold and asks for everything once
 * more, which is a first load, not a storm. Summed, a reload doubled the
 * terminal's ten `/api/bars` reads — four index funds' `1D` and `1Y`, and the
 * open name's two — to twenty, over the limit of twelve, whenever the dev
 * server reloaded the page under the check (16 December 2026: Vite's `page
 * reload .svelte-kit/generated/…` between the two loads in the trace). A new
 * main-frame document closes the counts so far into `documents` and starts
 * fresh; `assertClean` judges each document alone.
 */
function instrument(page) {
	const log = {
		errors: [],
		warnings: [],
		failed: [],
		outages: [],
		pending: [],
		apiCounts: new Map(),
		// Each earlier document's `apiCounts`, closed when the next one began.
		documents: [],
		// The dev server's reload count when the page was opened.
		reloadsAtOpen: serverReloads,
		// Every status `/api/chain` answered, newest last (`chainAsAnswered`).
		chain: []
	};

	page.on('pageerror', (e) => log.errors.push(String(e.message ?? e)));

	page.on('console', (m) => {
		const type = m.type();
		if (type !== 'error' && type !== 'warning') return;
		const text = m.text();
		if (!ours(text)) return;
		(type === 'error' ? log.errors : log.warnings).push(text);
	});

	page.on('response', (r) => {
		const url = r.url();
		const status = r.status();
		if (/\/api\/chain\//.test(new URL(url).pathname)) log.chain.push(status);
		if (status < 400 || !ours(url)) return;

		/*
		 * `/api/chain` answers 404 for a symbol with no listed options, and that
		 * is the design rather than a fault — the route's docblock says so, and
		 * `data/meridian.ts` turns a 404 into `null` precisely so the tab can
		 * report an absence instead of an error. Most listings have no options,
		 * so counting it would make this check red on ordinary names.
		 */
		if (status === 404 && /\/api\/chain\//.test(url)) return;

		/*
		 * `GET /api/me` answers 401 to a visitor who is not signed in, and every
		 * page here opens signed out. The shell asks once on mount and
		 * `loadAccount` in `data/account.ts` turns that 401 into `null` — "no
		 * account", not "something broke". Only that read: a 401 from a write or
		 * from `/api/me/lists` is still a fault.
		 */
		if (
			status === 401 &&
			r.request().method() === 'GET' &&
			new URL(url).pathname === '/api/me'
		)
			return;

		/*
		 * A 502 from our own `/api/*` that carries the documented failure body —
		 * `{ error, source, status }`, in the upstream's own words — is an
		 * upstream outage reported honestly, which is what `respond.failed` is
		 * for and what CLAUDE.md asks of every route. This suite renders the
		 * app; whether Nasdaq is answering is `check:api`'s question,
		 * and red here on a day an upstream is down says nothing about the
		 * page. So it is noted rather than failed, and the note is printed so
		 * the outage stays on screen.
		 *
		 * Still a failure: any 500, which is a bug in our own code; any other
		 * 4xx; and a 502 without that body — plain text, a gateway's HTML page,
		 * JSON missing `error` or `source` — because nothing of ours sent it.
		 * The body is read asynchronously, and `assertClean` waits for it.
		 */
		const path = new URL(url).pathname;

		/*
		 * A 402 from our own `/api/*` with the Plus body — `{ source: 'plus',
		 * code: 'payment_required' }`, `requireFeature`'s — is the paywall
		 * answering a reader who is not entitled, which the page draws as the
		 * lock (a member page, the income statement). Not a failure; any other
		 * 402 still is. Only reachable with billing on (#361).
		 */
		if (status === 402 && path.startsWith('/api/')) {
			log.pending.push(
				r
					.json()
					.then((body) => {
						if (body?.source !== 'plus' || body?.code !== 'payment_required') log.failed.push(`${status} ${url}`);
					})
					.catch(() => log.failed.push(`${status} ${url}`))
			);
			return;
		}
		if (status === 502 && path.startsWith('/api/')) {
			log.pending.push(
				r
					.json()
					.then((body) => {
						if (typeof body?.error === 'string' && typeof body?.source === 'string') {
							log.outages.push(`502 ${path} (${body.source}: ${body.error})`);
						} else {
							log.failed.push(`${status} ${url}`);
						}
					})
					.catch(() => log.failed.push(`${status} ${url}`))
			);
			return;
		}

		log.failed.push(`${status} ${url}`);
	});

	page.on('request', (r) => {
		if (r.isNavigationRequest() && r.frame() === page.mainFrame()) {
			if (log.apiCounts.size > 0) log.documents.push(log.apiCounts);
			log.apiCounts = new Map();
			return;
		}
		const { pathname } = new URL(r.url());
		if (!pathname.startsWith('/api/')) return;
		// Collapse to the endpoint: /api/company/AAPL and /api/company/NVDA are
		// one endpoint asked twice, which is normal; eighty is not.
		// An image is keyed by its whole path: the feed's portraits are one
		// image per member on screen, not one endpoint asked again — but the
		// same portrait asked twice still counts against itself.
		// The bars' two sub-routes, `/api/bars/{SYM}/extended` and `/sessions`,
		// are routes of their own with their own resources, and `1D` overnight
		// reads both beside the bars themselves, so each is counted apart.
		const parts = pathname.split('/');
		const sub = parts[2] === 'bars' && (parts[4] === 'extended' || parts[4] === 'sessions') ? `/*/${parts[4]}` : '';
		const endpoint = r.resourceType() === 'image' ? pathname : parts.slice(0, 3).join('/') + sub;
		log.apiCounts.set(endpoint, (log.apiCounts.get(endpoint) ?? 0) + 1);
	});

	return log;
}

/** Reports the recorders as assertions, so a clean page is a green line. */
async function assertClean(log, where, { maxPerEndpoint = 12 } = {}) {
	await Promise.all(log.pending);
	for (const outage of new Set(log.outages)) {
		console.log(`  \x1b[33mnote\x1b[0m upstream outage: ${outage}`);
	}
	check(`${where}: no uncaught page errors`, log.errors.length === 0, log.errors.slice(0, 3));
	check(`${where}: no console warnings`, log.warnings.length === 0, log.warnings.slice(0, 3));
	check(`${where}: no failed requests`, log.failed.length === 0, log.failed.slice(0, 5));

	const reloads = serverReloads - log.reloadsAtOpen;
	if (reloads > 0 && log.documents.length > 0) {
		console.log(`  \x1b[33mnote\x1b[0m ${where}: the dev server reloaded the page (${reloads} files changed under it); requests counted per document`);
	}
	const storms = [...log.documents, log.apiCounts].flatMap((counts) => [...counts].filter(([, n]) => n > maxPerEndpoint));
	check(`${where}: no refetch storm`, storms.length === 0, Object.fromEntries(storms));
}

const shot = async (page, name) => {
	if (!shots) return;
	mkdirSync(SHOT_DIR, { recursive: true });
	await page.screenshot({ path: `${SHOT_DIR}/${name}.png` });
};

/** Counts shimmer placeholders currently on screen. */
const skeletons = (page) => page.locator('.skeleton').count();

/**
 * Navigates and waits for the app to have painted something.
 *
 * Every suite needs this and none of them should express it as a sleep: the
 * first navigation of a run pays for Vite compiling the module graph, which is
 * seconds and varies by machine, so a fixed wait either measures the compiler or
 * pads every later view to match the slowest one. Any non-empty body means the
 * shell is up — true on `(app)` routes and the `(auth)` ones alike.
 */
async function open(page, path) {
	await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
	await page.waitForFunction(() => (document.body?.innerText?.trim().length ?? 0) > 0, {
		timeout: 45000
	});
}

/** Counts em dashes in a region — the "we asked and there is none" answer. */
async function dashes(page, selector) {
	const text = await page
		.locator(selector)
		.first()
		.innerText()
		.catch(() => '');
	return (text.match(/—/g) ?? []).length;
}

/* ---- Suites ------------------------------------------------------------ */

const VIEWS = [
	['terminal', '/terminal/AAPL'],
	['map', '/map'],
	['screener', '/screener'],
	['macro', '/macro'],
	['politicians', '/politicians'],
	['politician', '/politicians/P000197'],
	['signin', '/signin']
];

/**
 * Every view, at desk width, with nothing interfered with.
 *
 * The baseline that would have caught the infinite loop: it needs no assertion
 * of its own, because an effect cycle surfaces as a `pageerror` and the recorder
 * already fails on those.
 */
async function suiteBaseline(browser) {
	section('Baseline · 1660×1010');

	for (const [name, path] of VIEWS) {
		const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
		const log = instrument(page);

		await open(page, path);
		// Long enough for the effects to settle and any storm to become obvious.
		await sleep(3500);

		await assertClean(log, name);
		// One icon, the Meridian mark: a second link (the template's, once the
		// layout mounted) is the one a browser picks, and the tab shows it (#422).
		const icons = await page.evaluate(() =>
			[...document.querySelectorAll('link[rel~=icon]')].map((l) => l.getAttribute('href'))
		);
		check(
			`${name}: one icon, /favicon.svg`,
			icons.length === 1 && icons[0].endsWith('/favicon.svg'),
			icons
		);
		await shot(page, `baseline-${name}`);
		await page.close();
	}
}

/**
 * The loading window, held open long enough to look at.
 *
 * Every `/api/*` is delayed, then the page is inspected *during* the delay. The
 * assertion is that panels show skeletons and not a field of em dashes: a dash
 * is a settled answer, and printing it over an in-flight request tells the
 * reader to stop waiting for a number that is about to arrive.
 */
async function suitePending(browser) {
	section('Pending · /api/* delayed 9s');

	const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
	const log = instrument(page);

	// Long enough to click through every drawer tab before anything lands.
	// A shorter hold makes the later tabs race the first response and the suite
	// then passes for the wrong reason.
	await page.route('**/api/**', async (r) => {
		await sleep(9000);
		await r.continue();
	});

	// The drawer's tablist is rendered unconditionally by the shell, so it is up
	// well before any of the delayed reads it is waiting on — which makes it the
	// anchor that separates "still compiling" from "loading".
	await open(page, '/terminal/AAPL');
	await page.locator('[role="tablist"]').first().waitFor({ timeout: 45000 });

	const during = await skeletons(page);
	check('terminal draws skeletons while loading', during > 0, { skeletons: during });
	await shot(page, 'pending-terminal');

	/*
	 * Each region gets the same test: if anything in it is showing an em dash
	 * while nothing in it is showing a placeholder, that region is telling the
	 * reader a settled "there is none" about a request still on the wire.
	 *
	 * Written as `skeletons > 0 || dashes === 0` rather than as a skeleton count,
	 * because a region that legitimately renders no dashes at all needs no
	 * placeholder and should not be forced to grow one.
	 */
	const region = async (label, locator) => {
		if (!(await locator.count())) {
			check(`${label}: present`, false, 'no element matched');
			return;
		}
		const text = await locator.innerText().catch(() => '');
		const d = (text.match(/—/g) ?? []).length;
		const n = await locator.locator('.skeleton').count();
		check(`${label}: not dash-only while loading`, n > 0 || d === 0, { dashes: d, skeletons: n });
	};

	/*
	 * From 1280 up the right column is `SignalInspector` (`aside.inspector`),
	 * holding the sentence, meter and 11-check skeletons while loading (#485, #524).
	 */
	await region('toolbar', page.locator('.toolbar').first());
	await region(
		'watchlist rail',
		page.locator('aside.rail').filter({ hasText: /Watchlist/ }).first()
	);
	await region(
		'signal inspector',
		page.locator('aside.inspector').first()
	);

	// Every drawer tab, since each is a separate set of panels and most of them
	// had no pending handling at all before this pass. Scoped to the drawer's
	// tablist and panel.
	const drawerTabs = page.locator('[role="tablist"][aria-label="Drawer panels"]');
	for (const tab of ['Overview', 'Signals', 'News', 'Earnings']) {
		const button = drawerTabs.getByRole('tab', { name: new RegExp(`^${tab}`, 'i') }).first();
		if (!(await button.count())) {
			check(`drawer tab ${tab}: present`, false, 'tab not found');
			continue;
		}
		await button.click();
		await sleep(250);
		await region(`drawer · ${tab}`, page.locator('#drawer-panel').first());
		await shot(page, `pending-tab-${tab.toLowerCase()}`);
	}

	// Once everything lands the placeholders must go. One that never resolves is
	// worse than a dash, because it never stops promising something is coming.
	//
	// Waited for rather than slept on, to a bound. Some reads depend on another:
	// the right rail's sector fund is only known once the tape's membership has
	// answered, and only then can its quote be asked for — two round trips, each
	// held 9s here. A fixed sleep sized for one hop failed that row for being a
	// second hop, not for never resolving, which is what this check is for.
	//
	// The page has no settled flag and the product grows none for a script, so
	// the wait is on progress, to two bounds that both still fail a skeleton
	// that never clears:
	//   - STALL: no skeleton has cleared for this long. Two held hops plus a
	//     real read fit under it; a stuck placeholder does not.
	//   - CEILING: the whole wait, bounding every panel's held hops plus slack.
	const STALL_MS = 45000;
	const started = Date.now();
	let last = await skeletons(page);
	let lastChange = Date.now();
	while (last > 0) {
		await sleep(500);
		const now = await skeletons(page);
		if (now < last) lastChange = Date.now();
		last = now;
		if (Date.now() - lastChange > STALL_MS || Date.now() > started + 90000) break;
	}
	const after = await skeletons(page);
	check('skeletons clear once settled', after === 0, { remaining: after });
	await shot(page, 'pending-settled');

	await assertClean(log, 'pending', { maxPerEndpoint: 20 });
	await page.close();
}

/**
 * Failure, forced.
 *
 * `ErrorPanel` and `StaleBanner` were wired for a long time without any failure
 * ever being provoked, which means neither had been seen rendering. Both carry a
 * retry, and a retry that does not actually refetch is a worse bug than no retry
 * at all — so this counts requests across the click rather than trusting that
 * the handler is connected.
 */
async function suiteError(browser) {
	section('Errors · /api/* failing');

	for (const [name, path] of VIEWS.slice(0, 3)) {
		const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
		const log = instrument(page);

		await page.route('**/api/**', (r) => r.abort('failed'));
		await open(page, path);
		await sleep(4000);

		// A dead network must not surface as a stack trace in the console.
		check(`${name}: failure does not throw`, log.errors.length === 0, log.errors.slice(0, 3));

		/*
		 * Named states, not "the word error appears somewhere".
		 *
		 * The loose version of this check passed on the `FEED ERROR` chip alone,
		 * which meant it would have gone green for a page whose panels had all
		 * silently rendered em dashes — the exact failure it exists to catch.
		 */
		// A panel under the stale banner is a quiet `role="status"` line, not an
		// alert (#446), so the banner is a status that is not an ErrorPanel, and
		// an ErrorPanel is either of its two forms.
		const banner = await page.locator('[role="status"]:not([data-error])').count();
		const alerts = await page.locator('[data-error]').count();

		if (name === 'terminal') {
			// The shell-level degradation: banner up, values dimmed, chip flipped.
			check('terminal: stale banner appears', banner > 0, { banner });
		} else {
			// A view whose whole content failed owes the reader a panel saying so.
			check(`${name}: renders an ErrorPanel`, alerts > 0, { alerts });
		}

		/*
		 * A failure is a settled answer, so nothing may still be shimmering.
		 *
		 * The quote header held its skeleton indefinitely here: `SymbolView.pending`
		 * started true and was only cleared by a *successful* snapshot, so a
		 * symbol whose request failed shimmered under a banner that had already
		 * said the feed was down. That is the worst of the three states — it
		 * neither shows a value nor admits there is none.
		 */
		const stuck = await skeletons(page);
		check(`${name}: no placeholder survives the failure`, stuck === 0, { skeletons: stuck });

		await shot(page, `error-${name}`);
		await page.close();
	}

	/*
	 * A feed that stops answering is disclosed by the stale banner. The top
	 * bar's FEED ERROR chip said it too until November 2026, when the chip was
	 * removed (provenance is now per name, beside its price), so the banner is
	 * now the one signal and this is what holds it.
	 */
	{
		const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
		await page.route('**/api/**', (r) => r.abort('failed'));
		await open(page, '/terminal/AAPL');
		await sleep(4000);

		const banner = await page.locator('.banner[role="status"]').first().innerText().catch(() => '');
		check('a dead feed raises the stale banner', /Feed lost at/i.test(banner), { banner });
		check('the stale banner states its time without forcing ET', !/\bET\b/.test(banner), { banner });
		const chip = await page.locator('[data-feed]').count();
		check('the top bar carries no feed chip', chip === 0, { chip });
		await page.close();
	}

	/* A partial failure must cost one panel, not the page. */
	{
		const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
		const log = instrument(page);

		// Only the chain fails; everything else answers normally.
		await page.route('**/api/chain/**', (r) => r.abort('failed'));
		await open(page, '/terminal/AAPL');
		await sleep(3000);

		// A failed nearest-expiry read drops the tab (`domain/drawerTabs.ts`).
		const chainTabs = await page.getByRole('tab', { name: /option chain/i }).count();
		check('a failed chain read hides the Option Chain tab', chainTabs === 0, { chainTabs });
		check('the other drawer tabs remain', (await page.getByRole('tab').count()) >= 5);

		check('partial failure does not throw', log.errors.length === 0, log.errors.slice(0, 3));
		// The quote header is fed by a different read and must be unaffected.
		const header = await page.locator('h1, .symbol').first().innerText().catch(() => '');
		check('partial failure leaves the rest of the page up', header.length > 0, { header });
		await shot(page, 'error-partial-chain');
		await page.close();
	}

	/* Retry, end to end. */
	const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
	let fail = true;
	let calls = 0;
	await page.route('**/api/**', async (r) => {
		calls += 1;
		if (fail) return r.abort('failed');
		return r.continue();
	});

	await open(page, '/terminal/AAPL');
	await sleep(4000);

	const retry = page.getByRole('button', { name: /retry|try again/i }).first();
	if (await retry.count()) {
		fail = false;
		const before = calls;
		await retry.click();
		await sleep(2500);
		check('retry actually refetches', calls > before, { before, after: calls });
		await shot(page, 'error-after-retry');
	} else {
		check('a retry control is offered on failure', false, 'no retry button found');
	}
	await page.close();
}

/**
 * Every element scrolling sideways that did not ask to.
 *
 * `documentElement.scrollWidth` — what this check used to measure — cannot see
 * any of them. `AppFrame` is `overflow: hidden` and each view scrolls inside
 * itself, so the document is always exactly the viewport's width and the
 * assertion passed at every width while the Ownership tab's register ran 78px
 * past the right edge of a phone and the option chain's expiries had collapsed
 * into an eighteen-row column. It was measuring the one element guaranteed not
 * to move.
 *
 * The trap it missed is worth naming, because it is a CSS rule rather than a
 * mistake: an element given `overflow-y: auto` and nothing else computes
 * `overflow-x: auto` too — the spec forbids one axis being `visible` while the
 * other is not. So `.centre { overflow-y: auto }`, written to make the phone's
 * terminal one scrolling column, silently granted sideways scrolling as well,
 * and any too-wide table inside it was absorbed instead of caught.
 *
 * `hidden` and `clip` are skipped: that is `text-overflow: ellipsis` doing its
 * job, which is a truncation the layout intends and states.
 */
async function sideways(page) {
	return page.evaluate(() => {
		const out = [];

		for (const el of document.querySelectorAll('body *')) {
			if (el.scrollWidth <= el.clientWidth + 1) continue;

			const { overflowX } = getComputedStyle(el);
			if (overflowX !== 'auto' && overflowX !== 'scroll') continue;

			/*
			 * `data-sideways` is the opt-in, marked in the markup rather than
			 * matched by class here.
			 *
			 * Five elements in the app mean to scroll sideways — the drawer's
			 * tab bar, each of the screener's two filter rows, the chain's
			 * expiry track and its option grid, and the earnings table on a
			 * phone (the bar cards are a 2×2 grid there since #242) — and
			 * every one of them is a deliberate decision with a comment on the
			 * rule that makes it scroll. A class list in this file would be a
			 * second, silent copy of that decision: `.row` alone is the
			 * screener's filter row, the screener's result row, an ownership
			 * filing and an FOMC meeting, so exempting the name would have
			 * exempted three tables that must never scroll sideways.
			 *
			 * `closest` rather than an equality test, because the scroll can
			 * land on a child: the chain's `.rows` is what actually overflows
			 * inside `.grid-wrap`, and it is part of that scroller.
			 */
			if (el.closest('[data-sideways]')) continue;

			const cls = typeof el.className === 'string' ? el.className : '';
			out.push({
				el: `${el.tagName.toLowerCase()}.${cls.replace(/svelte-\w+/g, '').trim()}`,
				over: el.scrollWidth - el.clientWidth
			});
		}

		return out;
	});
}

/**
 * Every visible element that runs past the window's right edge outside a
 * scroller.
 *
 * `sideways()` cannot see this one, because nothing scrolls: `AppFrame` is
 * `overflow: hidden`, so a row that is too wide for the window is clipped by
 * the frame rather than scrolled by it, and whatever is past the edge is
 * simply gone. The screener's header shipped that way between 768 and 1100 —
 * RSI, IV rank, Consensus and Signal off the right of a tablet with no way to
 * reach them — and on the tablet's lifted type the quote header's Alert
 * button went the same way. Both passed every other check.
 *
 * So this measures boxes, not scroll widths: anything drawn with its right
 * edge past `innerWidth`. An element inside a scroller is skipped, because a
 * scroller is how it is reached (and `sideways()` already holds scrollers to
 * account), and so is anything under `data-sideways`, for the reason given
 * there. Only the outermost offender is reported, so a clipped row reads as
 * one line rather than as every cell in it.
 */
async function clipped(page) {
	return page.evaluate(() => {
		const edge = window.innerWidth + 1;
		const out = [];

		const past = (el) => {
			const box = el.getBoundingClientRect();
			return box.width >= 1 && box.height >= 1 && box.right > edge;
		};

		for (const el of document.querySelectorAll('body *')) {
			if (!past(el) || el.closest('[data-sideways]')) continue;
			if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;

			let reached = false;
			for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
				const { overflowX } = getComputedStyle(a);
				if (overflowX === 'auto' || overflowX === 'scroll') {
					reached = true;
					break;
				}
			}
			if (reached) continue;

			// The parent is past the edge too, so it is the one reported.
			const parent = el.parentElement;
			if (parent && parent !== document.body && past(parent)) continue;

			const cls = typeof el.className === 'string' ? el.className : '';
			out.push({
				el: `${el.tagName.toLowerCase()}.${cls.replace(/svelte-\w+/g, '').trim()}`,
				over: Math.round(el.getBoundingClientRect().right - window.innerWidth),
				text: (el.textContent ?? '').trim().slice(0, 32)
			});
		}

		return out;
	});
}

/**
 * The top bar names the site and fits.
 *
 * Below 1024 the wordmark was hidden by #67 and #68 to make room for the
 * lifted type, and the owner overruled it: the site was named nowhere on a
 * phone. This holds both halves of that bargain — the wordmark drawn at no
 * less than the brand's 14px and not overlapped by the magnifier, and nothing
 * in the page clipped at the right edge. (It once forced each of the status
 * chip's words in turn; the chip and the countdown were removed in November
 * 2026, when how current a price is moved beside the price.)
 */
async function topBarFits(page, name) {
	const mark = await page.evaluate(() => {
		const word = document.querySelector('.topbar .wordmark');
		const search = document.querySelector('.topbar .search');
		if (!word) return { drawn: false };
		const box = word.getBoundingClientRect();
		return {
			drawn: word.checkVisibility() && box.width > 0,
			size: parseFloat(getComputedStyle(word).fontSize),
			gap: search ? Math.round(search.getBoundingClientRect().left - box.right) : undefined
		};
	});
	check(
		`${name}: the top bar shows the wordmark at 14px or more, clear of search`,
		mark.drawn && mark.size >= 14 && mark.gap > 0,
		mark
	);

	const cut = await clipped(page);
	check(`${name}: nothing clipped in the top bar's row`, cut.length === 0, cut);

	/*
	 * One row (#203): the bar is its own height, and every item in it sits
	 * inside that height — a wrapped item would be a second row below it, or
	 * the bar grown to hold one.
	 */
	const row = await page.evaluate(() => {
		const bar = document.querySelector('.topbar');
		if (!bar) return { drawn: false };
		const box = bar.getBoundingClientRect();
		const want = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h'));
		const out = [...bar.children]
			.filter((el) => el.getBoundingClientRect().height > 0)
			.filter((el) => {
				const r = el.getBoundingClientRect();
				return r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5 || r.right > box.right + 0.5;
			})
			.map((el) => el.className.replace(/svelte-\w+/g, '').trim());
		return { drawn: true, height: Math.round(box.height), want, out };
	});
	check(
		`${name}: the top bar is one row, at its own height`,
		row.drawn && row.height === row.want && row.out.length === 0,
		row
	);

	/*
	 * Zero horizontal nav links inside TopBar (#523): navigation uses only
	 * BottomTabs below 768 and left NavRail from 768 up.
	 */
	const topBarNavs = await page.evaluate(() => document.querySelectorAll('.topbar nav').length);
	check(`${name}: TopBar renders zero horizontal nav links`, topBarNavs === 0, { topBarNavs });

	/*
	 * The vertical Liquid Glass navigation capsule dock (#484, #515, #523):
	 * absent below 768; from 768 up all five circular 40×40 destinations sit
	 * inside a floating capsule inset horizontally from both edges of the
	 * recessed rail gutter, with accessible labels matching their floating
	 * tooltips, a sliding active glass lens aligned to the active item, and a
	 * balanced bottom theme utility pill clear of the capsule.
	 */
	const navRail = await page.evaluate(() => {
		const rail = document.querySelector('nav.nav-rail');
		if (!rail) return { drawn: false, width: innerWidth };
		const box = rail.getBoundingClientRect();
		const capsule = rail.querySelector('.capsule');
		const cr = capsule?.getBoundingClientRect();
		const lens = capsule?.querySelector('.lens');
		const lr = lens?.getBoundingClientRect();
		const lensOpacity = lens ? Number(getComputedStyle(lens).opacity) : 0;
		const utility = rail.querySelector('button.utility');
		const ur = utility?.getBoundingClientRect();
		const utilityAria = utility?.getAttribute('aria-label')?.trim() ?? '';
		const utilityTip = utility?.querySelector('.tooltip')?.textContent?.trim() ?? '';
		const items = [...rail.querySelectorAll('.capsule a.item')].map((a) => {
			const ir = a.getBoundingClientRect();
			const aria = a.getAttribute('aria-label')?.trim() ?? '';
			const tip = a.querySelector('.tooltip')?.textContent?.trim() ?? '';
			return {
				aria,
				tip,
				active: a.getAttribute('aria-current') === 'page',
				w: Math.round(ir.width),
				h: Math.round(ir.height),
				top: ir.top,
				left: ir.left,
				inCapsule: cr
					? ir.left >= cr.left - 0.5 &&
						ir.right <= cr.right + 0.5 &&
						ir.top >= cr.top - 0.5 &&
						ir.bottom <= cr.bottom + 0.5
					: false
			};
		});
		const activeItem = items.find((i) => i.active);
		const lensAligned =
			!lens || !lr
				? false
				: activeItem
					? lensOpacity > 0 &&
						Math.round(lr.width) === 40 &&
						Math.round(lr.height) === 40 &&
						Math.abs(lr.top - activeItem.top) <= 0.75 &&
						Math.abs(lr.left - activeItem.left) <= 0.75
					: lensOpacity === 0;
		return {
			drawn: true,
			width: innerWidth,
			railWidth: Math.round(box.width),
			capsuleInset: cr ? cr.left > box.left + 4 && cr.right < box.right - 4 : false,
			lensAligned,
			utilityOk: !!(
				utility &&
				ur &&
				cr &&
				Math.round(ur.width) === 40 &&
				Math.round(ur.height) === 40 &&
				ur.left > box.left + 4 &&
				ur.right < box.right - 4 &&
				ur.bottom <= box.bottom + 0.5 &&
				ur.top >= cr.bottom + 4 &&
				utilityAria.length > 0 &&
				utilityTip === utilityAria
			),
			items
		};
	});
	if (navRail.width < 768) {
		check(`${name}: no NavRail below 768`, !navRail.drawn, navRail);
	} else {
		check(`${name}: NavRail is drawn with all 5 destinations`, navRail.drawn && navRail.items.length === 5, navRail);
		if (navRail.drawn) {
			check(
				`${name}: NavRail capsule is recessed, items are 40×40 with matching tooltips, lens aligns, and utility pill clears capsule`,
				navRail.capsuleInset &&
					navRail.lensAligned &&
					navRail.utilityOk &&
					navRail.items.every(
						(i) =>
							i.w === 40 &&
							i.h === 40 &&
							i.inCapsule &&
							i.aria.length > 0 &&
							i.tip === i.aria.replace(', Plus', ' (Plus)')
					),
				navRail
			);
		}
	}

	/*
	 * The unified market tape (#203, #484, #523, #525): four index funds (SPY,
	 * QQQ, DIA, IWM) plus a divider and core macro reads (10Y, 2Y, FOMC).
	 *
	 * - Below 768: mounted directly beneath `.topbar` as a slim 28px ribbon
	 *   (`.strip.ribbon`), running the Nasdaq marquee with an `aria-hidden`
	 *   duplicate cycle whose links carry `tabindex="-1"`.
	 * - From 768 up: primary nav lives in `NavRail`, so the tape sits inside
	 *   `.topbar` (`.topbar .strip`), calmly stationary when all 7 reads fit
	 *   whole, and switching to the seamless marquee with an `aria-hidden` /
	 *   `tabindex="-1"` duplicate cycle when narrower than the track.
	 */
	const strip = await page.evaluate(() => {
		const barEl = document.querySelector('.topbar .strip');
		const ribbonEl = document.querySelector('.strip.ribbon');
		const inspect = (el) => {
			if (!el) return null;
			const box = el.getBoundingClientRect();
			const scrolling = el.classList.contains('scrolling');
			const primary = el.querySelector('.cycle:not(.clone)');
			const clone = el.querySelector('.cycle.clone');
			const track = el.querySelector('.track');
			const measureItems = (selector) =>
				[...(primary?.querySelectorAll(selector) ?? [])].map((item) => {
					const r = item.getBoundingClientRect();
					return {
						label: item.querySelector('.symbol, .label')?.textContent.trim(),
						whole:
							r.left >= box.left - 0.5 &&
							r.right <= box.right + 0.5 &&
							r.top >= box.top - 0.5 &&
							r.bottom <= box.bottom + 0.5,
						tall: Math.round(r.height)
					};
				});
			const cloneLinks = [...(clone?.querySelectorAll('a') ?? [])];
			return {
				height: Math.round(box.height),
				scrolling,
				divider: !!primary?.querySelector('.divider'),
				funds: measureItems('.fund'),
				macro: measureItems('.macro-item'),
				hasClone: !!clone,
				cloneHidden: clone?.getAttribute('aria-hidden') === 'true',
				cloneTabExcluded: cloneLinks.length === 7 && cloneLinks.every((a) => a.getAttribute('tabindex') === '-1'),
				animName: track ? getComputedStyle(track).animationName : 'none'
			};
		};
		const topbarRect = document.querySelector('.topbar')?.getBoundingClientRect();
		const ribbonRect = ribbonEl?.getBoundingClientRect();
		return {
			width: innerWidth,
			drawn: !!barEl,
			bar: inspect(barEl),
			ribbon: inspect(ribbonEl),
			ribbonUnderBar:
				topbarRect && ribbonRect ? Math.abs(ribbonRect.top - topbarRect.bottom) <= 1.5 : false
		};
	});

	if (strip.width < 768) {
		check(`${name}: no desktop market tape inside top bar below 768`, !strip.drawn, strip);
		check(
			`${name}: mobile mounts a 28px market tape ribbon directly beneath the top bar`,
			!!strip.ribbon &&
				strip.ribbon.height === 28 &&
				strip.ribbonUnderBar &&
				strip.ribbon.funds.length === 4 &&
				strip.ribbon.divider &&
				strip.ribbon.macro.length === 3,
			strip
		);
		if (strip.ribbon?.scrolling) {
			check(
				`${name}: scrolling mobile ribbon duplicates items with aria-hidden and tabindex=-1`,
				strip.ribbon.hasClone &&
					strip.ribbon.cloneHidden &&
					strip.ribbon.cloneTabExcluded &&
					strip.ribbon.animName !== 'none',
				strip.ribbon
			);
		}
		return strip;
	}
	check(
		`${name}: the top bar draws the market tape (4 funds + divider + 3 macro reads)`,
		strip.drawn &&
			!!strip.bar &&
			strip.bar.funds.length === 4 &&
			strip.bar.divider &&
			strip.bar.macro.length === 3 &&
			!strip.ribbon,
		strip
	);
	if (!strip.bar) return strip;
	const allItems = [...strip.bar.funds, ...strip.bar.macro];
	if (strip.bar.scrolling) {
		check(
			`${name}: overflowing market tape scrolls with aria-hidden clone and tabindex=-1 links`,
			strip.bar.hasClone &&
				strip.bar.cloneHidden &&
				strip.bar.cloneTabExcluded &&
				strip.bar.animName !== 'none',
			strip.bar
		);
	} else {
		check(
			`${name}: stationary market tape fits every read whole with no duplicate track`,
			!strip.bar.hasClone && allItems.every((i) => i.whole),
			strip.bar
		);
	}
	check(`${name}: each market tape item is a 24px target`, allItems.every((i) => i.tall >= 24), allItems);
	return strip;
}

/**
 * The terminal header's freshness line — "As of 11:32:05 AM PST · refreshes
 * every 20s", or "Close · Wed, Nov 4" — drawn whole, in the reader's zone.
 * Outside the session, for a name at the market's own close, the header has
 * no line, and the top bar carries no date either (removed 8 November 2026).
 *
 * It ellipsises rather than pushing the page sideways, so a line that grew
 * past a phone would not trip `sideways()`; this measures it instead. And it
 * must be the browser's clock: the run's context sets a zone that is not New
 * York's, so an "ET" or "EST" here is a stamp that ignored it.
 */
/*
 * Every form the line legitimately takes (`domain/priceStamp.ts`): "As of
 * <time>", "Close · <date>", the extended print's bare time, and any of them
 * with the reading's date in front — "Nov 13, 4:59 PM PST", with the year when
 * it is not the reader's — because a time whose instant is another day on the
 * reader's clock carries that day (CLAUDE.md, Provenance). A weekend, or any
 * hour the print trades outside today, draws the dated form. A line with no
 * time of day still fails: bare words, or a zone-less one, are not stamps.
 */
const STAMP_FORM = /^(As of |Close · |(?:[A-Z][a-z]{2} \d{1,2}, (?:\d{4}, )?)?\d{1,2}:\d{2})/;

async function asOfLine(page, name) {
	await page
		.waitForFunction(() => document.querySelector('.quote .as-of'), null, { timeout: 15000 })
		.catch(() => {});
	const line = await page.evaluate(() => {
		const el = document.querySelector('.quote .as-of');
		if (!el) return { drawn: false };
		return {
			drawn: el.checkVisibility() && el.getBoundingClientRect().width > 0,
			text: el.textContent.trim(),
			whole: el.scrollWidth <= el.clientWidth + 1
		};
	});
	if (!line.drawn) {
		// Outside the session a name priced at the market's own last close has
		// no header line, and the top bar says no date (owner, 8 November
		// 2026: a weekend reader took it for today's).
		const bar = await page.evaluate(() => ({
			close: document.querySelectorAll('.cluster .close').length,
			text: document.querySelector('.cluster .session')?.textContent.trim() ?? ''
		}));
		check(`${name}: the top bar says the session word and no date`, bar.close === 0 && !/\d/.test(bar.text), bar);
		return;
	}
	check(`${name}: the header says how current the price is`, line.drawn, line);
	check(`${name}: the freshness line fits on one line`, line.whole, line);
	check(
		`${name}: the freshness line is the reader's clock, with no countdown or badge`,
		STAMP_FORM.test(line.text) && !/\b(ET|EST|EDT|delayed)\b/i.test(line.text),
		line
	);
}

/**
 * Visible text in HTML that renders under the phone's floor.
 *
 * At 390 the type ladder carries a 2px lift (`--type-lift` in `tokens.css`),
 * which puts its bottom step at 11px — Apple's and Material's smallest text
 * style. Before it, 57% of the characters on a phone were smaller than that,
 * and nothing failed: a size is a number in a stylesheet until something
 * measures what it renders as. This measures it, per text node, so a one-off
 * `font-size` written without the lift — or a new token that lands under the
 * floor — fails here rather than on someone's phone.
 *
 * SVG text is skipped: the chart axes, the yield curve and the dial's ticks
 * are drawn to their own geometry, as their own viewBox scales them.
 *
 * There is no exemption. The map's tiles and block headers carried
 * `data-small-type` until #206, because their labels were sized by the
 * treemap rather than the ladder; the tiles now draw no label under 11px and
 * the industry strips are gone, so the map is measured as everything else is.
 */
async function underFloor(page, floor = 11) {
	return page.evaluate((floor) => {
		const out = [];
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);

		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const text = node.textContent.trim();
			const el = node.parentElement;
			if (!text || !el || el.closest('svg')) continue;

			const box = el.getBoundingClientRect();
			// 1px is the visually-hidden pattern: read aloud, never seen.
			if (box.width <= 1 || box.height <= 1) continue;

			if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;

			const size = parseFloat(getComputedStyle(el).fontSize);
			if (size >= floor - 0.01) continue;

			const cls = typeof el.className === 'string' ? el.className : '';
			out.push({
				el: `${el.tagName.toLowerCase()}.${cls.replace(/svelte-\w+/g, '').trim()}`,
				size,
				text: text.slice(0, 32)
			});
		}

		return out;
	}, floor);
}

/**
 * Every visible control whose hit area is under the minimum for the viewport.
 *
 * WCAG 2.2 asks for 24×24 CSS px (SC 2.5.8) and the platforms ask for 44 on
 * touch, which `design/README.md` adopts for every width below 1024. On
 * 13 November 2026, 34 of the 56 controls on the terminal at 1440 were under
 * 24 — the watchlist's remove at 11×16, add-symbol at 13×13 — and nothing
 * failed, because a size is a number in a stylesheet until something measures
 * it, the same reason `underFloor()` exists.
 *
 * What is measured is the hit area, not the drawn box: a control may be
 * larger than it looks (padding, or an inset `::after`), which is how a row
 * keeps its height while its button meets the minimum. So the box is probed
 * with `elementFromPoint`, outward from the centre along both axes, and the
 * span through the centre over which the point still lands on the control is
 * its size. A pseudo-
 * element counts, because a click on it is a click on its host.
 *
 * Each control is scrolled to the middle of its scroller first, so a sticky
 * bar or the edge of a scroller does not cut a measurement short. A control
 * whose centre lands on something else even then (under an open menu, say)
 * is not a target a reader can press and is skipped.
 *
 * A link inside a sentence is exempt, as SC 2.5.8 exempts it: an inline
 * control whose parent holds text of its own — a link in a footnote, or the
 * Overview summary's "More" at the end of its last line. A checkbox or radio
 * inside a `label` is measured as the label, which is what takes the click.
 *
 * `data-target-exempt` is the exemption for the rest, marked in the markup for
 * the reason `data-sideways` is: whatever carries it
 * says why in a comment where it is set.
 */
async function underTarget(page, min) {
	return page.evaluate((min) => {
		const out = [];
		const controls = document.querySelectorAll(
			'button, [role="button"], [role="tab"], input:not([type="hidden"]), select, textarea, a[href]'
		);

		const inSentence = (el) => {
			if (!/^(inline|inline-block)$/.test(getComputedStyle(el).display)) return false;
			return [...(el.parentElement?.childNodes ?? [])].some(
				(n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim()
			);
		};

		for (const control of controls) {
			if (control.closest('[data-target-exempt]')) continue;
			if (control.matches(':disabled, [aria-disabled="true"]')) continue;
			if (inSentence(control)) continue;

			const box = /^(checkbox|radio)$/.test(control.type) && control.closest('label');
			const el = box || control;

			const rect = el.getBoundingClientRect();
			// 1px is the visually-hidden pattern: read aloud, never pressed.
			if (rect.width <= 1 || rect.height <= 1) continue;
			if (!control.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;

			el.scrollIntoView({ block: 'center', inline: 'center' });
			const r = el.getBoundingClientRect();
			const cx = r.left + r.width / 2;
			const cy = r.top + r.height / 2;
			const vw = document.documentElement.clientWidth;
			const vh = document.documentElement.clientHeight;

			const on = (x, y) => {
				// The window's edge is a boundary nothing else can take a press from.
				if (x < 0 || y < 0 || x >= vw || y >= vh) return true;
				const hit = document.elementFromPoint(x, y);
				return !!hit && (hit === el || el.contains(hit));
			};
			if (!on(cx, cy)) continue;

			// Each side is read out to the whole minimum, not half of it: an area
			// need not be centred on what it draws, and the span through the
			// centre is what a press can land on.
			const reach = (dx, dy) => {
				let d = 0;
				while (d < min && on(cx + dx * (d + 1), cy + dy * (d + 1))) d += 1;
				return d;
			};
			const w = reach(-1, 0) + reach(1, 0) + 1;
			const h = reach(0, -1) + reach(0, 1) + 1;
			// A pixel's slack: layout is fractional and hit testing snaps to the
			// pixel, so a 44px row whose scroller ends 0.05px short reads 43.
			if (w >= min - 1 && h >= min - 1) continue;

			const cls = typeof el.className === 'string' ? el.className : '';
			const name =
				control.getAttribute('aria-label') ||
				control.textContent?.trim().replace(/\s+/g, ' ').slice(0, 24) ||
				control.getAttribute('placeholder') ||
				'';
			out.push({
				el: `${el.tagName.toLowerCase()}.${cls.replace(/svelte-[\w-]+/g, '').trim().replace(/\s+/g, '.')}`,
				name,
				hit: `${w}×${h}`
			});
		}

		return out;
	}, min);
}

/**
 * Visible text in HTML that misses WCAG AA against what is behind it.
 *
 * Measured on 13 November 2026 (#187), 15% of the characters on the terminal
 * at 1440 were under 4.5:1, 32% on the screener and 34% on Macro, and 47% of
 * the screener's and Macro's at 390 — and nothing failed, because a ratio is
 * two numbers in a stylesheet until something composites them. This does, per
 * text node: the element's computed colour over every ancestor's background
 * from the page down, an ancestor's `opacity` treated as the group it is, and
 * the ratio against the background seen through the same stack. Under 4.5:1
 * fails, or under 3:1 for large text (24px, or 18.66px bold). An input's
 * placeholder is measured the same way, against the input.
 *
 * The arithmetic is `src/lib/domain/contrast.ts`, with its cases; the page
 * imports it from the dev server, so the check and the tests run one copy.
 * Colours are resolved by painting them on a 1px canvas, which turns any
 * syntax the stylesheet used (`oklch`, `color-mix`, a variable's alpha) into
 * the sRGB the screen shows.
 *
 * A disabled control is skipped, as WCAG 1.4.3 exempts it. SVG text is
 * skipped, as `underFloor()` skips it: the chart's axes, the
 * curve's labels and the dial are drawn to their own geometry. `[data-contrast-
 * exempt]` is the exemption, marked in the markup with the reason beside it,
 * as `data-target-exempt` is. The map is measured with the rest since its heat
 * scale was redrawn for it (#194): ink on the old brightest red was 2.8:1, and
 * the scale now stops where the full ink clears 4.5:1 on every step.
 *
 * Answers the characters measured, the characters under AA, and one entry per
 * distinct failing element and ratio.
 */
async function contrast(page) {
	return page.evaluate(async () => {
		const { seen, required } = await import('/src/lib/domain/contrast.ts');

		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 1;
		const ctx = canvas.getContext('2d', { willReadFrequently: true });
		const memo = new Map();
		const rgba = (css) => {
			if (memo.has(css)) return memo.get(css);
			ctx.clearRect(0, 0, 1, 1);
			ctx.fillStyle = 'rgb(0 0 0 / 0)';
			ctx.fillStyle = css;
			ctx.fillRect(0, 0, 1, 1);
			const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
			const out = { r, g, b, a: a / 255 };
			memo.set(css, out);
			return out;
		};

		const base = { r: 255, g: 255, b: 255, a: 1 };
		const layersOf = (el) => {
			const chain = [];
			for (let at = el; at; at = at.parentElement) chain.unshift(at);
			return chain.map((at) => {
				const style = getComputedStyle(at);
				return { background: rgba(style.backgroundColor), opacity: Number(style.opacity) };
			});
		};

		const label = (el) => {
			const cls = typeof el.className === 'string' ? el.className : '';
			return `${el.tagName.toLowerCase()}.${cls.replace(/svelte-\w+/g, '').trim().replace(/\s+/g, '.')}`;
		};

		let chars = 0;
		let under = 0;
		const fails = new Map();
		const measure = (el, text, colour, style) => {
			const size = parseFloat(style.fontSize);
			const weight = Number(style.fontWeight) || 400;
			const need = required(size, weight);
			const { ratio, foreground, background } = seen(base, layersOf(el), rgba(colour));
			chars += text.length;
			if (ratio >= need - 0.005) return;
			under += text.length;
			const r = Math.round(ratio * 100) / 100;
			const key = `${label(el)} ${r}`;
			const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
			const seenBefore = fails.get(key);
			if (seenBefore) seenBefore.n += 1;
			else fails.set(key, { el: label(el), ratio: r, need, fg: hex(foreground), bg: hex(background), text: text.slice(0, 32), n: 1 });
		};

		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const text = node.textContent.trim();
			const el = node.parentElement;
			if (!text || !el || el.closest('svg, [data-contrast-exempt]')) continue;
			// WCAG 1.4.3 exempts an inactive control: a disabled "Prev" on page one.
			if (el.closest(':disabled, [aria-disabled="true"]')) continue;

			const box = el.getBoundingClientRect();
			// 1px is the visually-hidden pattern: read aloud, never seen.
			if (box.width <= 1 || box.height <= 1) continue;
			if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;

			const style = getComputedStyle(el);
			if (rgba(style.color).a === 0) continue;
			measure(el, text, style.color, style);
		}

		for (const input of document.querySelectorAll('input[placeholder], textarea[placeholder]')) {
			const text = input.placeholder.trim();
			if (!text || input.value || input.closest('[data-contrast-exempt]')) continue;
			if (!input.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
			const style = getComputedStyle(input, '::placeholder');
			measure(input, text, style.color, style);
		}

		return {
			chars,
			under,
			share: chars ? Math.round((under / chars) * 1000) / 10 : 0,
			fails: [...fails.values()].sort((a, b) => a.ratio - b.ratio)
		};
	});
}

/**
 * Accent text that cannot be pressed (#426).
 *
 * `design/README.md`, rule 3: the accent marks what can be pressed and a
 * series that has no direction; it never states a verdict or a figure. The
 * view labels ("MARKET MAP · S&P 500") and "Signal Read" were set in it and
 * none is a control, so a reader who learned cyan means "press here" was told
 * otherwise on the first line of every view.
 *
 * Every visible element whose computed `color` is `--accent` or
 * `--accent-text`, and which draws something in it — its own text, or an
 * inline icon `svg` that paints with `currentColor` — must be, or be inside,
 * a link, a button, a form control or the `label` for one, or an element
 * with an interactive ARIA role (a tab, an option, a switch …). A landmark
 * role such as `region` or `status` is not a control and does not count. The
 * two tokens are read from the root's computed style at run time, never
 * copied, so a change to either in `tokens.css` moves the check with it.
 *
 * Out of scope: SVG series. A chart's line or a curve is painted with `fill`
 * and `stroke`, not `color`, and a series with no direction is the accent's
 * other job; text drawn inside a chart's `svg` is skipped the way `contrast()`
 * skips it. A disabled control counts as a control. `[data-accent-exempt]` is
 * the exemption, marked in the markup with the reason beside it, as
 * `data-contrast-exempt` is — the dev gallery's pictures of tabs, which are
 * spans standing in for the controls the Plus chip marks.
 */
async function accentText(page) {
	return page.evaluate(() => {
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 1;
		const ctx = canvas.getContext('2d', { willReadFrequently: true });
		const paint = (css) => {
			ctx.clearRect(0, 0, 1, 1);
			ctx.fillStyle = 'rgb(0 0 0 / 0)';
			ctx.fillStyle = css;
			ctx.fillRect(0, 0, 1, 1);
			return ctx.getImageData(0, 0, 1, 1).data.join(',');
		};
		const root = getComputedStyle(document.documentElement);
		const accents = new Map(
			['--accent', '--accent-text']
				.map((name) => [paint(root.getPropertyValue(name).trim()), name])
				.filter(([value]) => value !== '0,0,0,0')
		);
		const CONTROL = 'a[href], button, input, select, textarea, summary, label';
		const ROLES = new Set([
			'button', 'link', 'tab', 'option', 'menuitem', 'menuitemcheckbox', 'menuitemradio',
			'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'combobox', 'searchbox',
			'textbox', 'listbox', 'treeitem', 'gridcell', 'row', 'columnheader', 'scrollbar'
		]);
		const pressable = (el) => {
			if (el.closest(CONTROL)) return true;
			for (let at = el; at; at = at.parentElement) {
				const role = at.getAttribute('role');
				if (role && role.split(/\s+/).some((r) => ROLES.has(r))) return true;
			}
			return false;
		};
		const label = (el) => {
			const cls = typeof el.className === 'string' ? el.className : el.getAttribute('class') ?? '';
			return `${el.tagName.toLowerCase()}.${cls.replace(/svelte-\w+/g, '').trim().replace(/\s+/g, '.')}`;
		};
		const draws = (el) => {
			if (el.tagName.toLowerCase() === 'svg') return !el.parentElement?.closest('svg');
			if (el.closest('svg')) return false;
			return [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
		};

		const found = new Map();
		for (const el of document.body.querySelectorAll('*')) {
			if (!draws(el) || el.closest('[data-accent-exempt]')) continue;
			const token = accents.get(paint(getComputedStyle(el).color));
			if (!token || pressable(el)) continue;
			const box = el.getBoundingClientRect();
			if (box.width <= 1 || box.height <= 1) continue;
			if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
			const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
			const key = `${label(el)} ${token}`;
			const seen = found.get(key);
			if (seen) seen.n += 1;
			else found.set(key, { el: label(el), token, text, n: 1 });
		}
		return [...found.values()];
	});
}

/** Contrast as a check line, and its figures on the console beside it. */
async function contrastCheck(page, where) {
	const accent = await accentText(page);
	check(`${where} sets no unpressable text in the accent`, accent.length === 0, accent.slice(0, 8));
	if (process.env.ACCENT_OUT && accent.length) appendFileSync(process.env.ACCENT_OUT, JSON.stringify({ where, accent }) + '\n');
	const c = await contrast(page);
	check(`${where} has no text under AA contrast (${c.share}% of ${c.chars} characters)`, c.fails.length === 0, c.fails.slice(0, 8));
	// Every failure, one JSON line a screen, for a sweep that needs the whole list.
	if (process.env.CONTRAST_OUT) appendFileSync(process.env.CONTRAST_OUT, JSON.stringify({ where, ...c }) + '\n');
	return c;
}

/**
 * The narrowest gap between two neighbouring heads of the option grid.
 *
 * When the grid carried the greeks it was eighteen 1fr columns, and each
 * side's heads align to the same edge, so a column only as wide as "OPEN INT"
 * put it flush against the head beside it: "OPEN INTVOLUME" at 390 and at
 * 820, with no rule broken and nothing clipped. It is twelve now, and the
 * check stays. This measures the text, not the cells —
 * a `.th` spills into its padding by design — so it is the gap a reader sees.
 */
async function chainHeadGap(page) {
	return page.evaluate(() => {
		// Only the heads drawn: a phone shows two a side (#244).
		const heads = [...document.querySelectorAll('.grid-wrap .head > *')].filter((el) => el.checkVisibility());
		const text = (el) => {
			const range = document.createRange();
			range.selectNodeContents(el);
			return range.getBoundingClientRect();
		};

		let min = Infinity;
		let pair = '';
		for (let i = 1; i < heads.length; i += 1) {
			const gap = text(heads[i]).left - text(heads[i - 1]).right;
			if (gap < min) {
				min = gap;
				pair = `${heads[i - 1].textContent.trim()} | ${heads[i].textContent.trim()}`;
			}
		}
		return { heads: heads.length, min: Math.round(min), pair };
	});
}

/**
 * Opens a drawer tab and waits for it to be the selected one. A click that
 * lands before the page has hydrated does nothing, which on a cold dev server
 * (`--only=chain`, the first page of the run) left the chain tab unopened and
 * the suite waiting for rows that were never asked to draw.
 */
async function openTab(page, tab) {
	const button = page.locator(`#drawer-tab-${tab}`);
	for (let i = 0; i < 4; i += 1) {
		await button.click({ force: true });
		const on = await page
			.waitForFunction((t) => document.querySelector(`#drawer-tab-${t}`)?.getAttribute('aria-selected') === 'true', tab, {
				timeout: 5000
			})
			.then(() => true)
			.catch(() => false);
		if (on) return true;
	}
	return false;
}

/**
 * Which of its answers the open chain tab is giving: `rows`, `error` (the
 * "Option chain unavailable" panel) or neither within `timeout`.
 *
 * The chain's upstream may refuse a cloud address (Cboe, the earlier source, did
 * with Cloudflare's 403 from 20 November 2026), which the server reports as a 502 and the tab as its error panel (#280,
 * #281). Whether it answers this run is not the page's to decide, so a suite
 * that opens the chain asserts whichever answer the route gave, and asserts
 * that the page drew the one that matches it.
 */
async function chainAnswer(page, timeout = 45000) {
	await page
		.waitForFunction(
			() =>
				document.querySelector('#drawer-panel .grid-wrap .row') ||
				[...document.querySelectorAll('#drawer-panel .error .title')].some(
					(t) => t.textContent.trim() === 'Option chain unavailable'
				),
			null,
			{ timeout }
		)
		.catch(() => {});
	return page.evaluate(() =>
		document.querySelector('#drawer-panel .grid-wrap .row')
			? 'rows'
			: document.querySelector('#drawer-panel .error')
				? 'error'
				: 'none'
	);
}

/**
 * The chain's failure, drawn: the panel scoped to the tab, the server's words
 * under its title, and a Try again that holds the target floor at this width
 * (`--target`: 44px below 1024, 24px from it).
 */
async function chainErrorPanel(page, where, min) {
	const panel = await page.evaluate(() => {
		const el = document.querySelector('#drawer-panel .error');
		if (!el) return { drawn: false };
		const retry = [...el.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Try again');
		const box = retry?.getBoundingClientRect();
		return {
			drawn: true,
			role: el.getAttribute('role'),
			title: el.querySelector('.title')?.textContent.trim(),
			detail: el.querySelector('.detail')?.textContent.trim(),
			retry: !!retry,
			w: box ? Math.round(box.width) : 0,
			h: box ? Math.round(box.height) : 0
		};
	});
	check(
		`${where}: the chain's failure is its error panel, "Option chain unavailable", in the server's words`,
		panel.drawn && panel.role === 'alert' && panel.title === 'Option chain unavailable' && !!panel.detail,
		panel
	);
	check(`${where}: the panel offers Try again, ${min}px or more`, panel.retry && panel.w >= min && panel.h >= min, panel);
}

/**
 * A failed nearest-expiry chain read takes the Option Chain tab out of the bar
 * (`domain/drawerTabs.ts`), so with the upstream refusing this address the tab is
 * rightly absent — and a 404, a name with no listed options, takes it out too. True — and a passing check — when that is why it is missing.
 */
function chainHiddenAsAnswered(tab, log, where) {
	const status = log.chain.at(-1);
	if (tab !== 'chain' || status === undefined || status === 200) return false;
	console.log(`  \x1b[33mnote\x1b[0m ${where}: /api/chain answered ${status}; the Option Chain tab is hidden, as it should be`);
	check(`${where}: a failed /api/chain read hides the chain tab`, true);
	return true;
}

/**
 * The chain tab as the route answered it this run: rows when `/api/chain`
 * answered 200, the error panel when it answered 502. Anything else — no
 * answer, or a page that drew the other state than its status — fails.
 * Returns whether rows are drawn, so the caller runs its row checks only then.
 */
async function chainAsAnswered(page, log, where, min) {
	const drawn = await chainAnswer(page);
	const status = log.chain.at(-1);
	if (status === 502) {
		console.log(`  \x1b[33mnote\x1b[0m ${where}: /api/chain answered 502 (upstream refused); asserting the error panel, not the rows`);
		check(`${where}: a 502 from /api/chain draws the error panel`, drawn === 'error', { status, drawn });
		if (drawn === 'error') await chainErrorPanel(page, where, min);
		return false;
	}
	check(`${where}: /api/chain answered 200 and the rows are drawn`, status === 200 && drawn === 'rows', { status, drawn });
	return drawn === 'rows';
}

/**
 * The seven widths nobody has opened.
 *
 * 1920 and 1600 bound the big-screen type tier: from 1600 every `--text-*`
 * step is a tenth larger inside rails and grids whose widths did not grow with
 * it, so a clipped cell or a row run sideways would show first at 1600, the
 * narrowest width carrying the larger type, and the 1660 the other suites run
 * at renders the same `1.1`. 1440 collapses the right rail into drawer tabs,
 * with the 184px watchlist and the type at `1`, and 767 turns the terminal into
 * one scrolling column. Both are real layout forks with their own components
 * mounted, so each is its own chance for an unmounted-panel error — and a
 * horizontal scrollbar at any of them is a layout defect by itself.
 *
 * 390 is an iPhone. It is in the list because everything above it stayed green
 * through a stretch when the phone layout was visibly broken: 700px is a narrow
 * tablet, wide enough that the fixed-width registers and the chain's context
 * strip still fitted, and the breakpoint they break at is 767.
 *
 * 768 is the narrowest tablet, and the first width with the desk's layout and
 * the lifted type (`--type-lift` is 2px below 1024). Nothing between 700 and
 * 1100 was opened before it, which is how the screener's twelve columns ran
 * off the right of every tablet unseen. Each width also checks `clipped()`,
 * since the frame clips a too-wide row rather than scrolling it.
 */
async function suiteResponsive(browser) {
	section('Responsive');

	for (const width of [1920, 1600, 1440, 1100, 768, 700, 390]) {
		const page = await browser.newPage({ viewport: { width, height: 900 } });
		const log = instrument(page);

		await open(page, '/terminal/AAPL');
		await sleep(3000);

		await assertClean(log, `${width}px`);

		// Nothing may overflow sideways: the page scrolls down, never across.
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		check(`${width}px: no horizontal overflow`, overflow <= 1, { overflow });

		const across = await sideways(page);
		check(`${width}px: nothing scrolls sideways`, across.length === 0, across.slice(0, 6));
		const cut = await clipped(page);
		check(`${width}px: nothing is clipped at the right edge`, cut.length === 0, cut.slice(0, 6));

		await shot(page, `responsive-${width}`);
		await page.close();
	}
}

/**
 * The phone's floating Liquid Glass navigation dock (#209, redesigned in #521),
 * and every view's last row clear of it.
 *
 * The horizontal twin of desktop `NavRail` (#515): centred horizontally,
 * `--dock-inset` (12px) off the bottom edge, 54px tall, holding five circular
 * 44×44 icon targets inside a smoked-glass pill over a sliding active glass
 * lens (hidden on non-destination routes), backed by a full-width `pointer-events: none`
 * bottom fade skirt. Under reduced transparency (`opaque`) the capsule falls
 * back to opaque `--raised`. Each view's scroller leaves `--dock-clear` at its
 * end so its last child ends above the dock's top. A route with no dock
 * (sign-in) passes by having none.
 */
async function dockClear(page, where, { opaque = false } = {}) {
	const r = await page.evaluate(async () => {
		const bar = document.querySelector('.bottom-tabs');
		if (!bar) return { bar: false };
		const b = bar.getBoundingClientRect();
		const cs = getComputedStyle(bar);
		const skirt = document.querySelector('.dock-skirt');
		const sr = skirt?.getBoundingClientRect();
		const scs = skirt ? getComputedStyle(skirt) : null;
		const lens = bar.querySelector('.lens');
		const lr = lens?.getBoundingClientRect();
		const lensOpacity = lens ? Number(getComputedStyle(lens).opacity) : 0;
		const items = [...bar.querySelectorAll('a.item')].map((a) => {
			const ir = a.getBoundingClientRect();
			return {
				aria: a.getAttribute('aria-label')?.trim() ?? '',
				active: a.getAttribute('aria-current') === 'page',
				w: Math.round(ir.width),
				h: Math.round(ir.height),
				top: ir.top,
				left: ir.left,
				inCapsule:
					ir.left >= b.left - 0.5 &&
					ir.right <= b.right + 0.5 &&
					ir.top >= b.top - 0.5 &&
					ir.bottom <= b.bottom + 0.5
			};
		});
		const activeItem = items.find((i) => i.active);
		const lensAligned =
			!lens || !lr
				? false
				: activeItem
					? lensOpacity > 0 &&
						Math.round(lr.width) === 44 &&
						Math.round(lr.height) === 44 &&
						Math.abs(lr.top - activeItem.top) <= 0.75 &&
						Math.abs(lr.left - activeItem.left) <= 0.75
					: lensOpacity === 0;
		// The view's own scrollers, overflowing or not — one whose rows all
		// fit still has to end above the bar — and the outermost only: a
		// table that scrolls sideways inside one is carried by it.
		const candidates = [...document.querySelectorAll('.workspace *')].filter((el) => {
			const st = getComputedStyle(el);
			return /(auto|scroll)/.test(st.overflowY) && el.clientHeight > 200;
		});
		const scrollers = candidates.filter((el) => !candidates.some((o) => o !== el && o.contains(el)));
		const under = [];
		for (const el of scrollers) {
			const was = el.scrollTop;
			el.scrollTop = el.scrollHeight;
			await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
			const last = Math.max(...[...el.children].map((c) => c.getBoundingClientRect().bottom));
			if (last > b.top + 0.5) {
				under.push({
					el: `${el.tagName.toLowerCase()}.${String(el.className).replace(/svelte-[\w-]+/g, '').trim()}`,
					last: Math.round(last),
					barTop: Math.round(b.top)
				});
			}
			el.scrollTop = was;
		}
		// `rgba(r, g, b, a)`, or `color(srgb r g b / a)` from a `color-mix`.
		const alpha = (() => {
			const bg = cs.backgroundColor;
			const slash = bg.match(/\/\s*([\d.]+)\s*\)$/);
			if (slash) return Number(slash[1]);
			const rgba = bg.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/);
			return rgba ? Number(rgba[1]) : 1;
		})();
		return {
			bar: true,
			left: Math.round(b.left),
			right: Math.round(innerWidth - b.right),
			bottom: Math.round(innerHeight - b.bottom),
			height: Math.round(b.height),
			width: Math.round(b.width),
			blur: /blur/.test(cs.backdropFilter),
			alpha,
			items,
			lensAligned,
			skirtOk: !!(
				skirt &&
				sr &&
				scs &&
				scs.pointerEvents === 'none' &&
				Math.round(sr.left) === 0 &&
				Math.round(innerWidth - sr.right) === 0 &&
				Math.round(innerHeight - sr.bottom) === 0 &&
				sr.height >= b.height
			),
			scrollers: scrollers.length,
			under
		};
	});
	if (!r.bar) {
		check(`${where}: no tab bar to clear`, true, {});
		return;
	}
	check(
		`${where}: the floating dock capsule is centred, 12px off bottom, 54px tall with 5 44×44 targets, aligned lens, and fade skirt`,
		Math.abs(r.left - r.right) <= 1 &&
			r.left > 12 &&
			r.right > 12 &&
			r.bottom === 12 &&
			r.height === 54 &&
			r.items.length === 5 &&
			r.items.every((i) => i.w === 44 && i.h === 44 && i.inCapsule && i.aria.length > 0) &&
			r.lensAligned &&
			r.skirtOk,
		{
			left: r.left,
			right: r.right,
			bottom: r.bottom,
			height: r.height,
			width: r.width,
			lensAligned: r.lensAligned,
			skirtOk: r.skirtOk,
			items: r.items
		}
	);
	if (opaque) {
		check(`${where}: with transparency reduced the tab bar is opaque`, !r.blur && r.alpha === 1, {
			blur: r.blur,
			alpha: r.alpha
		});
	} else {
		check(`${where}: the tab bar is glass`, r.blur && r.alpha < 1, { blur: r.blur, alpha: r.alpha });
	}
	check(`${where}: the last row scrolls clear of the tab bar`, r.scrollers > 0 && r.under.length === 0, {
		scrollers: r.scrollers,
		under: r.under
	});
}

/**
 * The search panel's glass (#248): at the desk the panel is the raised
 * surface at 78% with a blur, and as tall as its results; with transparency
 * reduced it is opaque and unblurred. A phone's sheet is opaque either way.
 */
async function searchGlass(page, where, { opaque = false } = {}) {
	const r = await page.evaluate(() => {
		const panel = document.querySelector('[role="dialog"][aria-label="Search"]');
		if (!panel) return { panel: false };
		const cs = getComputedStyle(panel);
		const bg = cs.backgroundColor;
		const slash = bg.match(/\/\s*([\d.]+)\s*\)$/);
		const rgba = bg.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/);
		return {
			panel: true,
			blur: /blur/.test(cs.backdropFilter),
			alpha: slash ? Number(slash[1]) : rgba ? Number(rgba[1]) : 1,
			radius: cs.borderTopLeftRadius,
			width: Math.round(panel.getBoundingClientRect().width)
		};
	});
	if (!r.panel) {
		check(`${where}: the search panel is open`, false, {});
		return;
	}
	if (opaque) {
		check(`${where}: the search panel is opaque`, !r.blur && r.alpha === 1, r);
	} else {
		check(`${where}: the search panel is glass, 680 wide, radius 18`, r.blur && r.alpha < 1 && r.width === 680 && r.radius === '18px', r);
	}
}

/**
 * The condensed bar's move (#209): the percentage and then the points,
 * unbracketed, as the quote header reads since #202 (owner, 15 November
 * 2026). Read from the bar's text, shown or not, so it holds at every width.
 */
async function condensedMove(page, where) {
	// The move is drawn once the name's price lands; until then the bar holds
	// a skeleton, and reading it then found nothing (empty text, 18 November
	// 2026, after hours). Waited for in the DOM, shown or not, as it is read.
	const drawn = await page
		.waitForSelector('[data-condensed-bar] .change', { state: 'attached', timeout: 15000 })
		.then(() => true)
		.catch(() => false);
	const text = await page.evaluate(
		() => document.querySelector('[data-condensed-bar] .change')?.textContent.replace(/\s+/g, ' ').trim() ?? ''
	);
	check(
		`${where}: the condensed bar reads the move as "+0.39% +1.39", no brackets`,
		/^[+−]\d[\d.,]*% [+−]\d[\d.,]*$/.test(text),
		{ text, drawn }
	);
}

/**
 * The phone, panel by panel.
 *
 * The responsive suite opens one route at one width and the drawer opens on
 * Overview, so six of the seven panels were never rendered narrow — which is
 * where the defects were. Each tab is its own layout fork below 768 and each
 * gets its own line here.
 *
 * The width is 390 and the height 844, an iPhone 14, because a phone's height
 * is load-bearing too: the terminal is one scrolling column and the drawer
 * takes the height its content needs, so a panel that overflows its box on a
 * short screen would go unnoticed at the 900px the widths above use.
 */
/**
 * What a locked surface must be (owner, 10–11 December 2026): the Plus
 * showcase (`plus/PlusShowcase`) — a headline, the lock's buttons (the
 * primary and "What's in Plus") and the product shots framed on their stage:
 * a desktop `<img>` from `/plus/` in the browser window and a phone `<img>`
 * from `/plus/` in the phone, each with `alt` text and lazy, and the
 * "Preview · example data" chip — and nothing else of the feature: no
 * figure, row or date of the open name. Returns what is wrong, empty when
 * nothing is. `auto` is a whole view, whose island holds the showcase.
 */
async function lockedShowcase(page, root) {
	return page.evaluate((sel) => {
		const panel = sel === 'auto' ? document.querySelector('[data-plus-showcase]')?.closest('.island') : document.querySelector(sel);
		const lock = panel?.querySelector('section[data-plus-showcase]');
		if (!panel || !lock) return ['no showcase'];
		const out = [];
		if (!lock.querySelector('h2, h3')?.textContent?.trim()) out.push('no headline');
		if (!lock.querySelector('.btn.primary')) out.push('no primary button');
		if (!lock.querySelector('a.btn.secondary[href="/plus"], a.btn.secondary[href^="/plus"]')) out.push('no "What\'s in Plus"');
		const stage = lock.querySelector('figure.stage[data-plus-shot]');
		if (!stage) return [...out, 'no product shot'];
		const desk = stage.querySelector('.window img');
		const phone = stage.querySelector('.device img');
		if (!stage.querySelector('.window .bar')) out.push('no browser window frame');
		if (!desk || !/^\/plus\/[a-z]+-desktop\.webp$/.test(desk.getAttribute('src') ?? '')) out.push('no desktop shot from /plus/');
		if (!phone || !/^\/plus\/[a-z]+-phone\.webp$/.test(phone.getAttribute('src') ?? '')) out.push('no phone shot from /plus/');
		for (const img of [desk, phone].filter(Boolean)) {
			if (!img.alt?.trim()) out.push(`${img.getAttribute('src')}: no alt text`);
			if (img.loading !== 'lazy') out.push(`${img.getAttribute('src')}: not lazy`);
		}
		const chip = stage.querySelector('figcaption')?.textContent ?? '';
		if (!/preview/i.test(chip) || !/example data/i.test(chip)) out.push('no "Preview · example data" chip');
		const walk = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
		while (walk.nextNode()) {
			const node = walk.currentNode;
			const text = node.textContent?.trim();
			const el = node.parentElement;
			if (!text || !el || lock.contains(node) || el.closest('[aria-hidden="true"]')) continue;
			// The member page's way back to the feed stands beside its lock.
			if (el.closest('a.back')) continue;
			if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
			out.push(text.slice(0, 32));
		}
		return out;
	}, root);
}

/**
 * Every product shot on the page, scrolled to and loaded: the file each one
 * drew and whether it decoded. Lazy images load only near the viewport, so
 * each is brought into view first.
 */
async function shotsLoaded(page) {
	const figures = page.locator('figure[data-plus-shot] img');
	const out = [];
	for (let i = 0; i < (await figures.count()); i += 1) {
		const img = figures.nth(i);
		await img.scrollIntoViewIfNeeded().catch(() => {});
		await page.waitForFunction((el) => el.complete && el.naturalWidth > 0, await img.elementHandle(), { timeout: 10000 }).catch(() => {});
		out.push(await img.evaluate((el) => ({ src: el.currentSrc.replace(location.origin, ''), ok: el.complete && el.naturalWidth > 0 })));
	}
	return out;
}

/** Both frames drew: the browser window's desktop shot and the phone's. */
function bothFrames(drawn) {
	return drawn.length === 2 && drawn.every((d) => d.ok) && drawn[0].src.endsWith('-desktop.webp') && drawn[1].src.endsWith('-phone.webp');
}

/** Every drawer tab at a phone's width: the three checks, and the chain's heads. */
async function phoneTabs(page, where, log) {
	for (const tab of DRAWER_TABS) {
		const button = page.locator(`#drawer-tab-${tab}`);
		if ((await button.count()) === 0) {
			if (!chainHiddenAsAnswered(tab, log, `${where}`)) check(`${where}: ${tab} tab exists`, false, {});
			continue;
		}

		// Bring the tab bar clear of the floating bottom dock (especially at
		// 360×780 under the 28px mobile market tape ribbon, #525) and centre it
		// horizontally; keep `force` for tabs at the far end of the scroller.
		await button.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
		await button.click({ force: true });
		await sleep(2500);

		const across = await sideways(page);
		check(`${where}: ${tab} does not scroll sideways`, across.length === 0, across.slice(0, 6));
		const small = await underFloor(page);
		check(`${where}: ${tab} has no text under 11px`, small.length === 0, small.slice(0, 6));
		const cut = await clipped(page);
		check(`${where}: ${tab} is not clipped at the right edge`, cut.length === 0, cut.slice(0, 6));
		await contrastCheck(page, `${where}: ${tab}`);
		if (tab === 'chain' && (await chainAsAnswered(page, log, `${where}: chain`, 44))) {
			const gap = await chainHeadGap(page);
			check(`${where}: every pair of chain heads keeps a gap`, gap.heads > 0 && gap.min >= 4, gap);
		}
		await shot(page, `${where.replace(' ', '-')}-${tab}`);

		/*
		 * The Ownership tab's other view (#243). The tab opens on the insider
		 * register; the 13F register is a different row shape — two lines on a
		 * phone, Shares held brought back — so it gets the same three checks
		 * and contrast of its own, and the view is put back so the next pass
		 * opens where this one did.
		 */
		/*
		 * Meridian Plus: a reader without the feature sees the lock card and a
		 * product screenshot of example data under it (owner, 10–11 December
		 * 2026) — none of this name's holders, prints, dates or counts, and so
		 * no live Insider or Institutional view, history section, statement or
		 * Share to check.
		 */
		if (['earnings', 'ownership', 'notes'].includes(tab) && (await page.locator('#drawer-panel section[data-plus-showcase]').count()) > 0) {
			const wrong = await lockedShowcase(page, '#drawer-panel');
			check(`${where}: the locked ${tab} tab is the Plus showcase and its framed shots`, wrong.length === 0, wrong.slice(0, 6));
			const drawn = await shotsLoaded(page);
			check(`${where}: the locked ${tab} tab's shots load, the window's and the phone's`, bothFrames(drawn), drawn);
			const across = await sideways(page);
			check(`${where}: the locked ${tab} tab does not scroll sideways`, across.length === 0, across.slice(0, 6));
			await shot(page, `${where.replace(' ', '-')}-${tab}-lock`);
			continue;
		}

		if (tab === 'ownership') {
			const institutional = page.getByRole('tab', { name: 'Institutional', exact: true });
			if ((await institutional.count()) === 0) {
				check(`${where}: the Ownership tab offers the institutional view`, false, {});
			} else {
				await institutional.click();
				await sleep(1500);
				const heldAcross = await sideways(page);
				check(`${where}: ownership institutional does not scroll sideways`, heldAcross.length === 0, heldAcross.slice(0, 6));
				const heldSmall = await underFloor(page);
				check(`${where}: ownership institutional has no text under 11px`, heldSmall.length === 0, heldSmall.slice(0, 6));
				const heldCut = await clipped(page);
				check(`${where}: ownership institutional is not clipped at the right edge`, heldCut.length === 0, heldCut.slice(0, 6));
				await contrastCheck(page, `${where}: ownership institutional`);
				await shot(page, `${where.replace(' ', '-')}-ownership-institutional`);
				await page.getByRole('tab', { name: 'Insider', exact: true }).click();
				await sleep(500);
			}
		}

		/*
		 * The Earnings tab's income statement is a section of its own under
		 * the reaction history — a different read, drawn top to bottom on a
		 * phone with its own label layout — and it is drawn on opening the
		 * tab, with nothing to click. So the check waits for it to settle
		 * where it stands, scrolls it into view, and runs the same three
		 * checks over it rather than riding on the history's.
		 */
		if (tab === 'earnings') {
			/*
			 * Below 768 the four bar cards are a 2×2 grid (#242), not a strip
			 * scrolled to its newest end: no card past the panel's edge, and
			 * never more than two to a row.
			 */
			const grid = await page.evaluate(() => {
				const cards = [...document.querySelectorAll('section[aria-label="Reaction history"] .card')];
				const rows = new Map();
				const off = [];
				for (const c of cards) {
					const r = c.getBoundingClientRect();
					const top = Math.round(r.top);
					rows.set(top, (rows.get(top) ?? 0) + 1);
					if (r.right > innerWidth + 0.5 || r.left < -0.5) off.push(Math.round(r.left));
				}
				return { cards: cards.length, perRow: Math.max(0, ...rows.values()), off, narrow: innerWidth < 768 };
			});
			if (grid.cards && grid.narrow) {
				check(`${where}: earnings cards are two to a row, all on screen`, grid.perRow <= 2 && grid.off.length === 0, grid);
			}
			const section = page.locator('section[aria-label="Income statement"]');
			if ((await section.count()) === 0) {
				check(`${where}: the Earnings tab draws the income statement`, false, {});
				continue;
			}
			check(
				`${where}: the income statement needs no click`,
				(await page.getByRole('button', { name: 'Flow', exact: true }).count()) === 0,
				{}
			);
			await page
				.waitForSelector(
					'section[aria-label="Income statement"] :is(.sankey, .stated, [data-error], .lock)',
					{ timeout: 30000 }
				)
				.catch(() => {});
			await section.scrollIntoViewIfNeeded();
			await sleep(1000);
			const flowAcross = await sideways(page);
			check(`${where}: earnings flow does not scroll sideways`, flowAcross.length === 0, flowAcross.slice(0, 6));
			const flowSmall = await underFloor(page);
			check(`${where}: earnings flow has no text under 11px`, flowSmall.length === 0, flowSmall.slice(0, 6));
			const flowCut = await clipped(page);
			check(`${where}: earnings flow is not clipped at the right edge`, flowCut.length === 0, flowCut.slice(0, 6));
			await contrastCheck(page, `${where}: earnings flow`);
			await shot(page, `${where.replace(' ', '-')}-earnings-flow`);

			/*
			 * Share (#270): on a phone the tab bar scrolls and its caption is
			 * hidden, so the button heads the panel instead. It is either a
			 * card — a sheet inside the screen, a 16:9 preview, the size line
			 * and its note — or disabled with the section's reason as its title.
			 */
			const share = page.locator('#drawer-panel .title-action button[aria-haspopup="dialog"]');
			check(`${where}: the Earnings tab has a Share button`, (await share.count()) === 1, {});
			if ((await share.count()) === 1) {
				await page
					.waitForFunction(
						() => !/still loading/.test(document.querySelector('#drawer-panel .title-action button')?.getAttribute('title') ?? ''),
						null,
						{ timeout: 30000 }
					)
					.catch(() => {});
				await share.scrollIntoViewIfNeeded();
				const box = await share.boundingBox();
				const vw = await page.evaluate(() => innerWidth);
				check(`${where}: Share is on screen`, !!box && box.x >= 0 && box.x + box.width <= vw + 0.5, box);
				/* The title names the button when there is a card (hover), and is the reason when there is not. */
				const reason = await share.getAttribute('title');
				if ((await share.getAttribute('aria-disabled')) === 'true') {
					check(`${where}: a disabled Share says why`, !!reason, { reason });
				} else {
					await share.click();
					const sheet = page.locator('[role="dialog"][aria-labelledby$="-panel-title"]');
					await sheet.waitFor({ timeout: 10000 }).catch(() => {});
					await sleep(500);
					const s = await page.evaluate(() => {
						const d = document.querySelector('[role="dialog"]');
						const card = d?.querySelector('svg[data-share-card]')?.getBoundingClientRect();
						const r = d?.getBoundingClientRect();
						return {
							left: r?.left,
							right: r?.right,
							ratio: card ? Math.round((card.width / card.height) * 100) / 100 : 0,
							note: d?.querySelector('.note')?.textContent ?? '',
							vw: innerWidth
						};
					});
					check(`${where}: the Share sheet is inside the screen`, s.left >= 0 && s.right <= s.vw + 0.5, s);
					check(`${where}: the earnings card's preview is 16:9`, s.ratio === 1.78, s);
					check(`${where}: the Share sheet says what the card is`, /latest filed quarter, as the Flow section draws it/.test(s.note), s);
					const shareAcross = await sideways(page);
					check(`${where}: the Share sheet does not scroll sideways`, shareAcross.length === 0, shareAcross.slice(0, 6));
					await shot(page, `${where.replace(' ', '-')}-earnings-share`);
					await page.keyboard.press('Escape');
				}
			}
		}
	}
}

async function suitePhone(browser) {
	section('Phone · 390×844');

	const page = await browser.newPage({
		viewport: { width: 390, height: 844 },
		isMobile: true,
		hasTouch: true,
		deviceScaleFactor: 2,
		// Not New York's, so a price stamp that ignored the reader's zone shows.
		timezoneId: 'America/Los_Angeles'
	});
	const log = instrument(page);

	/*
	 * The extended print decides the header's height (its own row, and the
	 * stamp's), and whether it exists depends on the day and hour this runs:
	 * none mid-session, a bare time on a weekday evening, a dated one on a
	 * weekend. So the print is pinned, to the tallest legitimate header: an
	 * after-hours print traded more than a day ago on the reader's clock, which
	 * draws the dated stamp with its cadence. Rendering, not the upstream —
	 * `check:api` proves the real read's shape (see `suiteExtended`).
	 *
	 * Not during the regular session, though: the server answers no extended
	 * print then, and a pinned one sits beside the headline's own live stamp
	 * ("7:13:06 AM PST · refreshes every 20s"), which outside the session is
	 * the market's close and is not drawn. Two stamps do not fit one line at
	 * 390, so the as-of line wraps to a second: a header 15px taller than any
	 * a reader can reach, and the tabs at 655 on every weekday from 09:30 to
	 * 16:00 ET (measured 16 December 2026, AAPL, a three-line sentence; the same
	 * on 1 December's code, so no commit grew it — it passed only outside the
	 * session). In the session the real answer, none, is drawn: 622 measured.
	 * Out of it the print and its dated stamp are the budget's state, 639 on
	 * the same day with the market's close pinned. This is the one input here
	 * that depends on the hour, as the sentence's length does.
	 */
	const inSession = await page.request
		.get(`${BASE}/api/overview`)
		.then((r) => r.json())
		.then((o) => o?.sessionNow === 'regular')
		.catch(() => false);
	await page.route('**/api/extended/**', async (r) => {
		const symbol = new URL(r.request().url()).pathname.split('/').pop();
		if (inSession) {
			await r.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ symbol, session: 'closed', at: Date.now() })
			});
			return;
		}
		await r.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				symbol,
				session: 'post',
				px: 211.42,
				change: 1.18,
				pct: 0.56,
				volume: 128_400,
				tradedAt: Date.now() - 26 * 3_600_000,
				at: Date.now(),
				refreshMs: 60_000
			})
		});
	});

	await open(page, '/terminal/AAPL');
	await sleep(4000);
	await page
		.waitForFunction(() => document.querySelector('.quote .as-of'), null, { timeout: 15000 })
		.catch(() => {});

	/*
	 * The drawer is what a phone is for, so it has to start on the first
	 * screen. On `main` before Signal Read's compact card the tabs started at
	 * y=635 on an iPhone 14, under a 206px band, which left three rows of
	 * Overview above the bottom bar; compact, they start at 538 with a
	 * two-line sentence and 558 with a three-line one. 580 is that with slack
	 * for a quote header a line taller — and short of what the band would
	 * need to grow back. That was measured with no extended print. Its row and
	 * the dated stamp under it are 41px more, and are a state the page is in
	 * every evening and weekend: 597 with a three-line sentence. 620 was that
	 * with slack. The meridian (#196) made the card's meter 40px from 18, the
	 * phone board's figure, so the same state is 619 and measured 631 on a
	 * Saturday evening (NVDA, three lines, the print and its stamp). 645 is
	 * that with slack, and still short of the old 206px band with the print
	 * showing (676) — so the band growing back still fails it. #209 drew the
	 * range 44px tall and the sentence at 19 on 25 (671 measured, AAPL, three
	 * lines, the print showing) and the phone's chart gave 31px back: 640.
	 * The issue asked for 580; that would take the mean toggles' line and the
	 * readout's two lines off the phone, which is the owner's call.
	 */
	// Measured once the sentence has landed: a placeholder is a different
	// height on purpose on `main`, and a check that read it would pass there.
	await page
		.waitForFunction(() => !document.querySelector('section.read .sentence.loading'), null, {
			timeout: 20000
		})
		.catch(() => {});
	/*
	 * Measured as drawn. Below 768 the sentence wraps to completion rather
	 * than clamping at three lines (#462) so Meridian's signature editorial
	 * read is never truncated mid-word. A fourth line adds ~25px over the
	 * three-line 640px figure (665 out-of-session with extended print; 647 in
	 * regular session), and the 28px mobile market tape ribbon directly beneath
	 * TopBar (#525) adds 28px (<= 693px out-of-session), leaving the drawer's
	 * tabs comfortably above the bottom bar (y=770) on the first screen.
	 */
	const band = await page.evaluate(() => {
		const tabs = document.querySelector('[role="tablist"]')?.getBoundingClientRect().top;
		const sentence = document.querySelector('section.read .sentence:not(.loading)');
		const lh = sentence ? parseFloat(getComputedStyle(sentence).lineHeight) : NaN;
		const lines = sentence && lh > 0 ? Math.round(sentence.getBoundingClientRect().height / lh) : NaN;
		const unclipped = sentence ? sentence.scrollHeight <= sentence.clientHeight + 1 : false;
		return {
			tabs: Math.round(tabs ?? Infinity),
			lineHeight: lh,
			lines,
			scrollHeight: sentence?.scrollHeight,
			clientHeight: sentence?.clientHeight,
			unclipped
		};
	});
	check("phone: the drawer's tabs start above y=705", band.tabs < 705, band);
	check('phone: the Signal Read sentence is unclipped at 390', band.unclipped, band);

	/* The drawer's tabs are 46px tall on a phone (#209). */
	const tabH = await page.evaluate(() =>
		[...document.querySelectorAll('[role="tab"]')].map((t) => Math.round(t.getBoundingClientRect().height))
	);
	check('phone: the drawer\'s tabs are 46px tall', tabH.length > 0 && tabH.every((h) => h === 46), { tabH });

	await dockClear(page, 'phone: terminal');
	await condensedMove(page, 'phone');

	await topBarFits(page, 'phone');
	await asOfLine(page, 'phone');

	await phoneTabs(page, 'phone', log);

	/*
	 * The share panel (#269, #524): QuoteHeader's Share button opens it, and on a
	 * phone it is a sheet across the screen above the tab bar, its preview the
	 * card itself. The same three checks as a tab, and it has to fit: inside
	 * the screen, clear of the bar, and closed again by Escape.
	 */
	{
		await page.evaluate(() => document.querySelector('.centre')?.scrollTo({ top: 0 }));
		await sleep(400);
		check(
			'phone: Notes and Share live in QuoteHeader, not TheRead',
			(await page.locator('header.quote button[aria-label^="Notes on"]').count()) === 1 &&
				(await page.locator('header.quote button[aria-haspopup="dialog"][aria-label^="Share"]').count()) === 1 &&
				(await page.locator('section.read button[aria-label^="Notes on"], section.read button[aria-haspopup="dialog"][aria-label^="Share"]').count()) === 0,
			{}
		);
		await page.locator('header.quote button[aria-haspopup="dialog"][aria-label^="Share"]').click();
		await page
			.waitForSelector('[role="dialog"] svg[data-share-card]', { timeout: 10000 })
			.catch(() => {});
		await sleep(1500);
		const panel = await page.evaluate(() => {
			const d = document.querySelector('[role="dialog"]');
			if (!d) return { open: false };
			const r = d.getBoundingClientRect();
			const bar = document.querySelector('.bottom-tabs')?.getBoundingClientRect();
			const buttons = [...d.querySelectorAll('button')].map((b) => b.textContent.trim());
			return {
				open: true,
				card: d.querySelectorAll('svg[data-share-card]').length,
				left: Math.round(r.left),
				right: Math.round(r.right),
				top: Math.round(r.top),
				bottom: Math.round(r.bottom),
				barTop: bar ? Math.round(bar.top) : undefined,
				buttons
			};
		});
		check('phone: Share opens the panel with its card', panel.open && panel.card === 1, panel);
		check(
			'phone: the share panel is inside the screen and clear of the tab bar',
			panel.open &&
				panel.left >= 0 &&
				panel.right <= 390 &&
				panel.top >= 0 &&
				(panel.barTop === undefined || panel.bottom <= panel.barTop),
			panel
		);
		check(
			'phone: the share panel offers Copy image and Copy link, and nothing else',
			panel.open && panel.buttons?.length === 2 && /image/.test(panel.buttons[0]) && /link/.test(panel.buttons[1]),
			panel.buttons
		);
		const across = await sideways(page);
		check('phone: the share panel does not scroll sideways', across.length === 0, across.slice(0, 6));
		const small = await underFloor(page);
		check('phone: the share panel has no text under 11px', small.length === 0, small.slice(0, 6));
		const cut = await clipped(page);
		check('phone: the share panel is not clipped at the right edge', cut.length === 0, cut.slice(0, 6));
		await contrastCheck(page, 'phone: share panel');
		await shot(page, 'phone-share');
		await page.keyboard.press('Escape');
		await sleep(300);
		const closed = (await page.locator('[role="dialog"] svg[data-share-card]').count()) === 0;
		check('phone: Escape closes the share panel', closed, {});
	}

	// The width the drawer's reading lift is tightest at: 360 is the narrowest
	// phone still sold, and where the registers and the Earnings controls had
	// to give way to it.
	await page.setViewportSize({ width: 360, height: 780 });
	await sleep(1000);
	await phoneTabs(page, 'phone 360', log);
	const lines360 = await page.evaluate(() => {
		const el = document.querySelector('section.read .sentence:not(.loading)');
		const lh = el ? parseFloat(getComputedStyle(el).lineHeight) : NaN;
		return {
			lineHeight: lh,
			lines: el && lh > 0 ? Math.round(el.getBoundingClientRect().height / lh) : NaN,
			scrollHeight: el?.scrollHeight,
			clientHeight: el?.clientHeight,
			unclipped: el ? el.scrollHeight <= el.clientHeight + 1 : false
		};
	});
	check('phone 360: the Signal Read sentence is unclipped', lines360.unclipped, lines360);

	/* The two overlays a phone opens from the top bar. */
	for (const [name, toggle, close] of [
		['search', 'button[aria-label="Search"]', 'Escape'],
		['watchlist', 'button[aria-label="Open watchlist"]', 'Escape']
	]) {
		await page.locator(toggle).click();
		await sleep(800);
		const small = await underFloor(page);
		check(`phone: ${name} has no text under 11px`, small.length === 0, small.slice(0, 6));
		await contrastCheck(page, `phone: ${name}`);
		if (name === 'search') await searchGlass(page, 'phone', { opaque: true });
		// The watchlist's overlay scrolls under the floating bar too (#209).
		if (name === 'watchlist') await dockClear(page, 'phone: watchlist');
		await shot(page, `phone-${name}`);
		await page.keyboard.press(close);
		await sleep(400);
	}

	await assertClean(log, 'phone: terminal');
	await page.close();

	/* 360, the narrowest Android width in common use and the one the
	 * wordmark has the least room at. */
	{
		const narrow = await browser.newPage({
			viewport: { width: 360, height: 800 },
			isMobile: true,
			hasTouch: true
		});
		await open(narrow, '/terminal/AAPL');
		await sleep(3500);
		await topBarFits(narrow, 'phone 360');
		await shot(narrow, 'phone-360-topbar');
		await narrow.close();
	}

	/*
	 * The upgrade sheet (#364) on a phone: a bottom sheet with "Not now",
	 * opened as a lock opens it (`plus.openSheet`, read from the dev server's
	 * own module). Billing on, the three checks; billing off, it must not
	 * open at all — a build that sells nothing draws no price.
	 */
	{
		const sheetPage = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
		const sheetLog = instrument(sheetPage);
		await open(sheetPage, '/terminal/NVDA');
		await sleep(3500);
		const billable = await sheetPage.evaluate(async () => {
			const { plus } = await import('/src/lib/state/plus.svelte.ts');
			for (let i = 0; i < 40 && !plus.terms; i++) await new Promise((r) => setTimeout(r, 250));
			plus.openSheet('earnings');
			return plus.terms?.billable === true;
		});
		await sleep(600);
		const open_ = await sheetPage.evaluate(() => !!document.querySelector('dialog.sheet[open]'));
		if (!billable) {
			check('phone: billing off, the upgrade sheet does not open', !open_, {});
		} else {
			check('phone: the upgrade sheet opens from a lock', open_, {});
			const sheet = await sheetPage.evaluate(() => {
				const d = document.querySelector('dialog.sheet[open]');
				const r = d?.getBoundingClientRect();
				const notNow = [...(d?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === 'Not now');
				return r && { left: r.left, right: r.right, bottom: Math.round(r.bottom), notNow: !!notNow && notNow.getClientRects().length > 0 };
			});
			check('phone: the upgrade sheet is a bottom sheet across the screen', !!sheet && sheet.left === 0 && sheet.right === 390 && sheet.bottom === 844, sheet);
			check('phone: the upgrade sheet offers "Not now"', !!sheet?.notNow, sheet);
			const across = await sideways(sheetPage);
			check('phone: the upgrade sheet does not scroll sideways', across.length === 0, across.slice(0, 6));
			const small = await underFloor(sheetPage);
			check('phone: the upgrade sheet has no text under 11px', small.length === 0, small.slice(0, 6));
			await contrastCheck(sheetPage, 'phone: upgrade sheet');
			await shot(sheetPage, 'phone-upgrade-sheet');
			await sheetPage.keyboard.press('Escape');
			await sleep(300);
			check('phone: Escape closes the upgrade sheet', !(await sheetPage.$('dialog.sheet[open]')), {});
		}
		await assertClean(sheetLog, 'phone: upgrade sheet');
		await sheetPage.close();
	}

	/*
	 * The launch offer (#366) on a phone. The sign-up form's box and its
	 * button; the corner card after a second stock is opened, inside the
	 * screen and clear of the tab bar, closed and remembered across a
	 * reload. With no offer — `LAUNCH_OFFER` unset, or billing off — the form
	 * reads as before and no card is drawn after two stocks.
	 * `BILLING_DRIVER=memory LAUNCH_OFFER=on npm run check:ui -- --only=phone`
	 * draws the offer.
	 */
	{
		const termsOffer = async (pg) =>
			pg.evaluate(async () => {
				const { plus } = await import('/src/lib/state/plus.svelte.ts');
				for (let i = 0; i < 40 && !plus.terms; i++) await new Promise((r) => setTimeout(r, 250));
				return plus.terms?.offer ?? null;
			});

		const signup = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
		const signupLog = instrument(signup);
		await open(signup, '/signup');
		await sleep(2500);
		const offerOn = (await termsOffer(signup)) !== null;
		await sleep(300);
		const form = await signup.evaluate(() => {
			const box = document.querySelector('form .offer');
			const submit = document.querySelector('form button[type="submit"]');
			return { box: box?.textContent?.replace(/\s+/g, ' ').trim() ?? null, submit: submit?.textContent?.trim() };
		});
		if (offerOn) {
			check(
				'phone: sign-up draws the launch offer box, dated, with no placeholder',
				!!form.box && /^Your first 3 months of Plus are free No card\. On [A-Z][a-z]+ \d{1,2}, \d{4} you move to Free, unless you choose a plan\./.test(form.box) && !/\[|\]/.test(form.box),
				form
			);
			check('phone: sign-up\'s button reads "Create account — start free months"', form.submit === 'Create account — start free months', form);
			const across = await sideways(signup);
			check('phone: the sign-up offer box does not scroll sideways', across.length === 0, across.slice(0, 6));
			const small = await underFloor(signup);
			check('phone: the sign-up offer box has no text under 11px', small.length === 0, small.slice(0, 6));
			await contrastCheck(signup, 'phone: sign-up offer box');
			await shot(signup, 'phone-signup-offer');
		} else {
			check('phone: no offer, sign-up draws no offer box and its own button', form.box === null && form.submit === 'Create account', form);
		}
		await assertClean(signupLog, 'phone: sign-up offer');
		await signup.close();

		const corner = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
		const cornerLog = instrument(corner);
		// A client-side open, as a watchlist row or a search result makes one.
		const openStock = async (symbol) => {
			await corner.evaluate((s) => {
				const a = document.createElement('a');
				a.href = `/terminal/${s}`;
				document.body.append(a);
				a.click();
				a.remove();
			}, symbol);
			await sleep(2500);
		};
		const drawn = () => corner.evaluate(() => !!document.querySelector('section.corner'));

		await open(corner, '/terminal/AAPL');
		await sleep(3500);
		await termsOffer(corner);
		check('phone: the corner card is not drawn as the page loads', !(await drawn()), {});
		await openStock('NVDA');
		if (offerOn) {
			check('phone: the corner card appears after a second stock is opened', await drawn(), {});
			const box = await corner.evaluate(() => {
				const c = document.querySelector('section.corner');
				const r = c?.getBoundingClientRect();
				const bar = document.querySelector('.bottom-tabs')?.getBoundingClientRect();
				return r && {
					left: Math.round(r.left),
					right: Math.round(r.right),
					bottom: Math.round(r.bottom),
					barTop: bar ? Math.round(bar.top) : undefined,
					modal: !!c.closest('dialog') || c.getAttribute('aria-modal') === 'true',
					text: c.textContent.replace(/\s+/g, ' ').trim()
				};
			});
			check(
				'phone: the corner card sits inside the 16px gutters and clear of the tab bar',
				!!box && box.left >= 16 && box.right <= 374 && (box.barTop === undefined || box.bottom <= box.barTop),
				box
			);
			check('phone: the corner card is not modal', !!box && !box.modal, box);
			check('phone: the corner card reads its one line and Create account', !!box && /3 months of Plus, free with an account/.test(box.text) && /Create account$/.test(box.text), box);
			const across = await sideways(corner);
			check('phone: the corner card does not scroll sideways', across.length === 0, across.slice(0, 6));
			const small = await underFloor(corner);
			check('phone: the corner card has no text under 11px', small.length === 0, small.slice(0, 6));
			await contrastCheck(corner, 'phone: corner card');
			await shot(corner, 'phone-offer-corner');

			await corner.locator('section.corner button[aria-label="Dismiss the offer"]').click();
			await sleep(300);
			check('phone: dismissing the corner card closes it', !(await drawn()), {});
			await corner.reload();
			await sleep(3500);
			await openStock('MSFT');
			await openStock('AMZN');
			check('phone: a dismissed corner card stays gone after a reload and two more stocks', !(await drawn()), {});
		} else {
			check('phone: no offer, no corner card after two stocks', !(await drawn()), {});
		}
		await assertClean(cornerLog, 'phone: corner card');
		await corner.close();
	}

	/*
	 * The other four views, and the two overlays that only exist on a phone.
	 *
	 * Macro is the one that had never been drawn narrow at all — it stacks its
	 * two-column rows at 1180 and stopped there, so its release names were down
	 * to 28px of visible width by the time the viewport was a phone.
	 */
	for (const [name, path] of [
		['map', '/map'],
		// Replay's chips and the pinned transport strip (design/heatmap-replay.md, 390 px).
		['map-replay', '/map?session=2026-11-05'],
		['screener', '/screener'],
		['macro', '/macro'],
		['politicians', '/politicians'],
		['politician', '/politicians/P000197'],
		['signin', '/signin'],
		['signup', '/signup'],
		// The email action page (#324): the reset form, and a link it cannot use
		// (no code, so the page says so without a request).
		['action-reset', '/account/action?mode=resetPassword&oobCode=check-ui'],
		['action', '/account/action?mode=verifyAndChangeEmail'],
		// The shared note components (#315), every state, on the dev-only
		// fixture page — what the Notes tab and the chart draw them from.
		['notes-components', '/dev/notes'],
		// The Plus lock UI (#359): the chip, the dot, the locked tile and the
		// lock card in its three button states, on its dev-only page.
		['plus-components', '/dev/plus'],
		// The plans page (#363): the cards, and the side-by-side table in its
		// own sideways box. With billing off the route is the terminal.
		['plans', '/plus'],
		// Stripe's success_url (#364): signed out it asks for a sign-in; billing
		// off it goes straight back to the page it names.
		['plus-welcome', '/plus/welcome?return=%2Fterminal%2FNVDA%2Fearnings']
	]) {
		const view = await browser.newPage({
			viewport: { width: 390, height: 844 },
			isMobile: true,
			hasTouch: true
		});
		const viewLog = instrument(view);

		await open(view, path);
		await sleep(3500);

		const across = await sideways(view);
		check(`phone: ${name} does not scroll sideways`, across.length === 0, across.slice(0, 6));
		const small = await underFloor(view);
		check(`phone: ${name} has no text under 11px`, small.length === 0, small.slice(0, 6));
		await contrastCheck(view, `phone: ${name}`);

		// The member page's other half: the holdings list is its own row shape.
		if (name === 'politician') {
			const holdings = view.getByRole('button', { name: 'Holdings' });
			if (await holdings.count()) {
				await holdings.click();
				await sleep(500);
				const wide = await sideways(view);
				check('phone: politician holdings do not scroll sideways', wide.length === 0, wide.slice(0, 6));
				const tiny = await underFloor(view);
				check('phone: politician holdings have no text under 11px', tiny.length === 0, tiny.slice(0, 6));
				await contrastCheck(view, 'phone: politician holdings');
				await shot(view, 'phone-politician-holdings');
				await view.getByRole('button', { name: 'Transactions' }).click();
			}
		}

		/*
		 * The map's Share (#271): in the header row at 390, and its panel —
		 * the card's preview, Copy image, Copy link — drawn on a phone with
		 * the same three checks as the view under it.
		 */
		if (name === 'map') {
			const share = view.getByRole('button', { name: /^Share/ });
			check('phone: map has a Share button', (await share.count()) === 1);
			if (await share.count()) {
				const box = await share.boundingBox();
				check('phone: map\'s Share sits inside the viewport', !!box && box.x >= 0 && box.x + box.width <= 390, box);
				await share.click();
				await view.waitForSelector('svg[data-share-card]', { timeout: 10000 }).catch(() => undefined);
				await sleep(800);
				const panel = await view.evaluate(() => {
					const d = document.querySelector('[role="dialog"]');
					if (!d) return undefined;
					const r = d.getBoundingClientRect();
					const bar = document.querySelector('.bottom-tabs')?.getBoundingClientRect();
					return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, barTop: bar?.top };
				});
				check(
					'phone: map\'s share panel is inside the screen and clear of the tab bar',
					!!panel && panel.left >= 0 && panel.right <= 390 && panel.top >= 0 && (panel.barTop === undefined || panel.bottom <= panel.barTop),
					panel
				);
				check('phone: map\'s share panel draws the card', (await view.locator('svg[data-share-card] rect.tile').count()) > 0);
				const wide = await sideways(view);
				check('phone: map share panel does not scroll sideways', wide.length === 0, wide.slice(0, 6));
				const tiny = await underFloor(view);
				check('phone: map share panel has no text under 11px', tiny.length === 0, tiny.slice(0, 6));
				const cut = await clipped(view);
				check('phone: map share panel is not clipped at the right edge', cut.length === 0, cut.slice(0, 6));
				await contrastCheck(view, 'phone: map share panel');
				await shot(view, 'phone-map-share');
				await view.keyboard.press('Escape');
				await sleep(300);
			}
		}

		await dockClear(view, `phone: ${name}`);
		await shot(view, `phone-${name}`);
		await view.setViewportSize({ width: 360, height: 780 });
		await sleep(800);
		await dockClear(view, `phone 360: ${name}`);

		await assertClean(viewLog, `phone: ${name}`);
		await view.close();
	}

	/*
	 * Reduced transparency (#209): the bar is the opaque raised surface.
	 * Playwright's `reducedTransparency` does not reach Chromium's media
	 * feature here, so it is set over CDP.
	 */
	{
		const view = await browser.newPage({
			viewport: { width: 390, height: 844 },
			isMobile: true,
			hasTouch: true
		});
		const cdp = await view.context().newCDPSession(view);
		await cdp.send('Emulation.setEmulatedMedia', {
			features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }]
		});
		await open(view, '/screener');
		await sleep(2500);
		await dockClear(view, 'phone: reduced transparency', { opaque: true });
		await shot(view, 'phone-reduced-transparency');
		await view.close();
	}

	await phonePlusLocks(browser);
	await phoneBilling(browser);
	await phonePreview(browser);
}

/**
 * The Notes and watchlist locks at 390 (#362; canvas screen 6), signed in:
 * a Free account's Notes tab and "New list" reason, then the same account
 * after a Plus that ended — the Notes tab still the lock card alone, a kept
 * list in the switcher, and the account page's kept lists and kept notes
 * (a name and a count, deletable; owner, 10 December 2026). Only where billing is on: with it off there is no
 * lock to draw, and ending Plus needs the memory driver's webhook secret.
 */
async function phonePlusLocks(browser) {
	const terms = await fetch(`${BASE}/api/plus`).then((r) => r.json()).catch(() => ({}));
	if (!terms.billable) {
		console.log('  · phone: Plus locks skipped — billing is off (BILLING_DRIVER=memory draws them)');
		return;
	}
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
	const req = context.request;
	const email = `check-ui-plus-${Date.now()}@example.com`;
	await req.post(`${BASE}/api/auth/signup`, { data: { fullName: 'Check Plus', email, password: 'check-ui-password-1', remember: false } });
	const uid = (await (await req.get(`${BASE}/api/me`)).json()).user?.uid;
	// While the launch offer runs (#366) the sign-up is a trial; it ends by
	// its webhook first, so this is the Free account the locks are drawn for.
	// Stamped the second after the trial and waited out, so the checkout
	// below is newer still.
	if (terms.offer) {
		const at = Math.ceil(Date.now() / 1000) + 1;
		const end = JSON.stringify({
			id: `evt_check_trial_${at}`,
			type: 'customer.subscription.deleted',
			created: at,
			data: { object: { id: 'sub_check_trial', customer: `cus_memory_${uid}`, status: 'canceled', cancel_at_period_end: false, current_period_end: at, metadata: { uid } } }
		});
		const signed = `t=${at},v1=${createHmac('sha256', 'whsec_memory').update(`${at}.${end}`).digest('hex')}`;
		await req.post(`${BASE}/api/billing/webhook`, { data: end, headers: { 'stripe-signature': signed, 'content-type': 'application/json' } });
		await sleep(2200);
	}
	await req.post(`${BASE}/api/me/lists`, { data: { name: 'Semis' } });

	const page = await context.newPage();
	const log = instrument(page);
	const three = async (where) => {
		const across = await sideways(page);
		check(`${where} does not scroll sideways`, across.length === 0, across.slice(0, 6));
		const small = await underFloor(page);
		check(`${where} has no text under 11px`, small.length === 0, small.slice(0, 6));
		await contrastCheck(page, where);
		await shot(page, where.replace(/[: ]+/g, '-'));
	};
	const switcher = async () => {
		await page.locator('button[aria-label="Open watchlist"]').click();
		await sleep(800);
		await page.locator('button.switch:visible').first().click();
		await sleep(500);
	};

	await open(page, '/terminal/NVDA?tab=notes');
	await page.waitForSelector('[data-notes-state="locked"]', { timeout: 20000 }).catch(() => {});
	check('phone: Free notes draw the lock', (await page.locator('[data-notes-state="locked"]').count()) === 1);
	const freeNotes = await lockedShowcase(page, '#drawer-panel');
	check('phone: Free notes are the Plus showcase and its framed shots', freeNotes.length === 0, freeNotes.slice(0, 6));
	await three('phone: notes lock');

	// The three views, locked for Free: the showcase and its framed shots,
	// the button on the first screen; and no feature read is asked for
	// beyond the route's own refusal.
	const featureReads = [];
	page.on('request', (r) => {
		if (/\/api\/(income|politicians\/[A-Z]\d{6}\/portrait)/.test(r.url())) featureReads.push(r.url());
	});
	for (const [name, path] of [
		['macro', '/macro'],
		['politicians', '/politicians'],
		['member page', '/politicians/P000197']
	]) {
		await open(page, path);
		await page.waitForSelector('figure[data-plus-shot]', { timeout: 20000 }).catch(() => {});
		const wrong = await lockedShowcase(page, 'auto');
		check(`phone: Free ${name} is the Plus showcase and its framed shots`, wrong.length === 0, wrong.slice(0, 6));
		const first = await page.locator('section[data-plus-showcase] .btn.primary').first().boundingBox();
		check(`phone: the ${name} lock's button is on the first screen`, !!first && first.y + first.height <= 844, { first });
		const drawn = await shotsLoaded(page);
		check(`phone: the ${name} showcase's shots load, the window's and the phone's`, bothFrames(drawn), drawn);
		await three(`phone: ${name} lock`);
	}
	check('phone: a lock asks for no feature data of its own', featureReads.length === 0, featureReads.slice(0, 4));

	await switcher();
	await page.getByRole('menuitem', { name: /New list/ }).click();
	await sleep(400);
	check('phone: "New list" opens the reason under it', (await page.locator('#list-why').count()) === 1);
	await three('phone: new list reason');
	await page.keyboard.press('Escape');

	// Plus, three lists and a note; then Plus ends.
	await req.post(`${BASE}/api/billing/checkout`, { data: { interval: 'month' } });
	await req.post(`${BASE}/api/me/lists`, { data: { name: 'Dividend' } });
	await req.post(`${BASE}/api/me/notes/NVDA`, { data: { text: 'Kept through the lapse', about: marketToday() } });
	const seconds = Math.floor(Date.now() / 1000) + 5;
	const body = JSON.stringify({
		id: `evt_check_${seconds}`,
		type: 'customer.subscription.deleted',
		created: seconds,
		data: { object: { id: 'sub_check_ui', customer: `cus_memory_${uid}`, status: 'canceled', cancel_at_period_end: false, current_period_end: seconds, metadata: { uid } } }
	});
	const signature = `t=${seconds},v1=${createHmac('sha256', 'whsec_memory').update(`${seconds}.${body}`).digest('hex')}`;
	const ended = await req.post(`${BASE}/api/billing/webhook`, { data: body, headers: { 'stripe-signature': signature, 'content-type': 'application/json' } });
	check('phone: Plus ends by its webhook (memory driver)', ended.ok(), { status: ended.status() });

	await open(page, '/terminal/NVDA?tab=notes');
	await page.waitForSelector('[data-notes-state="locked"]', { timeout: 20000 }).catch(() => {});
	const keptAlone = await lockedShowcase(page, '#drawer-panel');
	check('phone: kept notes stay behind the lock — only the showcase, no count, no date', keptAlone.length === 0, keptAlone.slice(0, 6));
	check('phone: no kept note text on the lock', (await page.locator('#drawer-panel', { hasText: 'Kept through the lapse' }).count()) === 0);
	await three('phone: kept notes');

	await switcher();
	await page.getByRole('menuitem', { name: /Dividend/ }).click();
	await sleep(400);
	check('phone: a kept list opens its lock, not its symbols', (await page.locator('[id^="list-lock-"]').count()) === 1);
	await three('phone: kept list');
	await page.keyboard.press('Escape');

	await open(page, '/account#lists');
	await sleep(3000);
	await page.getByRole('button', { name: /Dividend, 0 names, kept/ }).click().catch(() => {});
	await sleep(400);
	check('phone: account lists show the kept list', (await page.locator('#lists', { hasText: 'Dividend' }).count()) === 1);
	check(
		'phone: account notes list the kept name and its count, never its text',
		(await page.locator('#lists', { hasText: '1 note · kept' }).count()) === 1 &&
			(await page.locator('#lists', { hasText: 'Kept through the lapse' }).count()) === 0
	);
	await three('phone: account kept lists');
	await page.getByRole('button', { name: 'Delete the notes on NVDA' }).click().catch(() => {});
	await sleep(300);
	await page.locator('#lists').getByRole('button', { name: 'Delete', exact: true }).click().catch(() => {});
	await sleep(1500);
	check('phone: kept notes can be deleted from the account page', (await page.locator('#lists', { hasText: '1 note · kept' }).count()) === 0);

	// Seven full page loads (two terminals, the three locked views, the account
	// page, each with the rail's rows), so the per-endpoint ceiling is seven
	// pages' worth, not one's.
	await assertClean(log, 'phone: Plus locks', { maxPerEndpoint: 84 });
	await context.close();
}

/**
 * The owner's preview of Plus (`PLUS_PREVIEW`) at 390: the "View as" chip and
 * its panel, a lock drawn in the Free state and gone in Plus, the preview's
 * `private, no-store` header — and an unlisted account beside it, with no chip
 * and the header a signed-out reader gets.
 *
 * Only when this run started the dev server with `PLUS_PREVIEW` set
 * (`PLUS_PREVIEW=preview-check@example.com npm run check:ui`): the account has
 * to be verified, and the memory driver prints the link to the server's console.
 */
async function phonePreview(browser) {
	const email = (process.env.PLUS_PREVIEW ?? '').split(',')[0].trim().toLowerCase();
	if (!email) {
		console.log('  · phone: Plus preview skipped — PLUS_PREVIEW is not set');
		return;
	}
	const password = 'check-ui-password-1';
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
	const req = context.request;
	const signedIn = await req.post(`${BASE}/api/auth/signin`, { data: { email, password, remember: false } });
	if (!signedIn.ok()) {
		await req.post(`${BASE}/api/auth/signup`, { data: { fullName: 'Check Preview', email, password, remember: false } });
	}
	const me = await (await req.get(`${BASE}/api/me`)).json().catch(() => ({}));
	if (!me.user?.emailVerified) {
		await req.post(`${BASE}/api/me/email/verify`);
		await sleep(500);
		const code = serverLog.join('').match(/verifyEmail&oobCode=([A-Za-z0-9_-]+)/g)?.pop()?.split('=').pop();
		if (!code) {
			console.log('  · phone: Plus preview skipped — no verification link in the server log (a reused dev server?)');
			await context.close();
			return;
		}
		await req.post(`${BASE}/api/auth/action`, { data: { mode: 'verifyEmail', oobCode: code } });
	}

	const chose = await req.post(`${BASE}/api/me/preview`, { data: { as: 'free', offer: false } });
	check('phone: a listed, verified account may choose a preview state', chose.ok(), { status: chose.status() });

	const ownership = await req.get(`${BASE}/api/ownership/NVDA`);
	check(
		'phone: a previewed gated answer is private, no-store',
		ownership.headers()['cache-control'] === 'private, no-store',
		ownership.headers()['cache-control']
	);

	const page = await context.newPage();
	const log = instrument(page);
	const three = async (where) => {
		const across = await sideways(page);
		check(`${where} does not scroll sideways`, across.length === 0, across.slice(0, 6));
		const small = await underFloor(page);
		check(`${where} has no text under 11px`, small.length === 0, small.slice(0, 6));
		await contrastCheck(page, where);
		await shot(page, where.replace(/[: ]+/g, '-'));
	};
	const within = async (selector) =>
		page.locator(selector).first().evaluate((el) => {
			const r = el.getBoundingClientRect();
			const dock = document.querySelector('nav.dock, .bottom-tabs, [data-dock]')?.getBoundingClientRect();
			return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, dockTop: dock?.top ?? innerHeight, width: innerWidth };
		});

	await open(page, '/terminal/NVDA');
	await page.waitForSelector('[data-preview-control]', { timeout: 20000 }).catch(() => {});
	check('phone: the preview chip is drawn for a preview account', (await page.locator('[data-preview-control]').count()) === 1);
	const chip = await within('[data-preview-control] button');
	check(
		'phone: the preview chip is on screen and clear of the tab bar',
		chip.left >= 0 && chip.right <= chip.width && chip.bottom <= chip.dockTop,
		chip
	);
	await page.getByRole('tab', { name: /Ownership/ }).first().click();
	await page.waitForSelector('section[data-plus-showcase]', { timeout: 30000 }).catch(() => {});
	check('phone: Free in preview draws the Ownership lock, server-cut', (await page.locator('section[data-plus-showcase]').count()) >= 1);
	await three('phone: preview free lock');

	await page.locator('[data-preview-control] button').first().click();
	await sleep(300);
	const panel = await within('[data-preview-control] form');
	check(
		'phone: the View as panel fits the screen above the tab bar',
		panel.left >= 0 && panel.right <= panel.width && panel.top >= 0 && panel.bottom <= panel.dockTop,
		panel
	);
	await three('phone: preview panel');

	await page.locator('[data-preview-control]').getByRole('radio', { name: 'Plus', exact: true }).check();
	await Promise.all([
		page.waitForEvent('load', { timeout: 20000 }).catch(() => {}),
		page.getByRole('button', { name: 'Apply' }).click()
	]);
	await page.waitForSelector('[data-preview-control]', { timeout: 20000 }).catch(() => {});
	check(
		'phone: Apply reloads into the chosen state',
		/Plus/.test((await page.locator('[data-preview-control] button').first().textContent().catch(() => '')) ?? '')
	);
	await page.getByRole('tab', { name: /Ownership/ }).first().click();
	await sleep(4000);
	check('phone: Plus in preview opens the Ownership tab whole', (await page.locator('section[data-plus-showcase]').count()) === 0);
	await assertClean(log, 'phone: Plus preview', { maxPerEndpoint: 24 });
	await context.close();

	// An unlisted account beside it: today's site, byte for byte where it shows.
	const other = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
	await other.request.post(`${BASE}/api/auth/signup`, {
		data: { fullName: 'Check Unlisted', email: `check-ui-unlisted-${Date.now()}@example.com`, password, remember: false }
	});
	const plain = await fetch(`${BASE}/api/ownership/NVDA`);
	const theirs = await other.request.get(`${BASE}/api/ownership/NVDA`);
	check(
		'phone: an unlisted account gets the signed-out header, and no preview cookie',
		theirs.headers()['cache-control'] === plain.headers.get('cache-control') &&
			!(theirs.headers()['set-cookie'] ?? '').includes('plus-preview'),
		{ theirs: theirs.headers()['cache-control'], plain: plain.headers.get('cache-control') }
	);
	check('phone: an unlisted account cannot read a preview state', (await other.request.get(`${BASE}/api/me/preview`)).status() === 404);
	const otherPage = await other.newPage();
	await open(otherPage, '/terminal/NVDA');
	await sleep(3000);
	check('phone: an unlisted account draws no preview chip', (await otherPage.locator('[data-preview-control]').count()) === 0);
	await other.close();
}

/**
 * Account › Plan & billing at 390 (#365), in each of its five states.
 *
 * Only while the server sells Plus (`BILLING_DRIVER=memory` locally): the
 * account's own `/api/me` is answered with each subscription in turn, so the
 * states are drawn without a webhook apiece. With billing off the section and
 * its link must not exist at all.
 */
async function phoneBilling(browser) {
	const terms = await fetch(`${BASE}/api/plus`).then((r) => r.json()).catch(() => null);
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
	const email = 'check-ui-billing@example.com';
	const password = 'check-ui-password-1';
	const r = await context.request.post(`${BASE}/api/auth/signin`, { data: { email, password, remember: false } });
	if (!r.ok()) {
		await context.request.post(`${BASE}/api/auth/signup`, { data: { fullName: 'Check Billing', email, password, remember: false } });
	}

	if (!terms?.billable) {
		const page = await context.newPage();
		await open(page, '/account#billing');
		await page.waitForSelector('#data', { timeout: 15000 }).catch(() => {});
		await sleep(800);
		const drawn = await page.evaluate(() => ({
			section: document.querySelectorAll('section#billing').length,
			link: [...document.querySelectorAll('nav[aria-label="Account sections"] a')].some((a) => a.textContent?.includes('Plan'))
		}));
		check('phone: billing off, the account page has no Plan & billing', drawn.section === 0 && !drawn.link, drawn);
		await context.close();
		return;
	}

	const DAY = 86_400_000;
	const now = Date.now();
	const states = {
		free: undefined,
		active: { status: 'active', interval: 'month', currentPeriodEnd: now + 30 * DAY, cancelAtPeriodEnd: false, cardOnFile: true },
		trial: { status: 'trialing', interval: 'month', trialEnd: now + 90 * DAY, currentPeriodEnd: now + 90 * DAY, cancelAtPeriodEnd: false, cardOnFile: false },
		past_due: { status: 'past_due', interval: 'year', currentPeriodEnd: now + 300 * DAY, cancelAtPeriodEnd: false, cardOnFile: true },
		ending: { status: 'active', interval: 'month', currentPeriodEnd: now + 12 * DAY, cancelAtPeriodEnd: true, cardOnFile: true },
		// The launch trial's last week (#366): the reminder in the trial's line.
		'trial-reminder': { status: 'trialing', interval: 'month', trialEnd: now + 5 * DAY, currentPeriodEnd: now + 5 * DAY, cancelAtPeriodEnd: false, cardOnFile: false }
	};
	for (const [state, subscription] of Object.entries(states)) {
		const page = await context.newPage();
		const log = instrument(page);
		await page.route('**/api/me', async (route) => {
			if (route.request().method() !== 'GET') return route.continue();
			const real = await route.fetch();
			const body = await real.json();
			const plus = state !== 'free';
			body.subscription = subscription;
			body.entitlements = { ...body.entitlements, plan: plus ? 'plus' : 'free', lists: plus ? 10 : 2 };
			await route.fulfill({ response: real, json: body });
		});
		await open(page, '/account#billing');
		await page.waitForSelector('#billing .card', { timeout: 15000 }).catch(() => {});
		await sleep(800);
		const where = `account billing, ${state}`;
		const text = await page.locator('#billing').innerText().catch(() => '');
		check(`phone: ${where} is drawn`, text.length > 0);
		check(`phone: ${where} has no bracketed placeholder`, !/\[[A-Za-z ]+\]/.test(text), { text: text.slice(0, 200) });
		if (state === 'trial-reminder') {
			check(
				'phone: a trial in its last week says when it ends and what keeping it costs',
				/Your free Plus ends on [A-Z][a-z]+ \d{1,2}, \d{4}\. Keep it for \$2 a month or \$20 a year\./.test(text),
				{ text: text.slice(0, 300) }
			);
		}
		const across = await sideways(page);
		check(`phone: ${where} does not scroll sideways`, across.length === 0, across.slice(0, 6));
		const tiny = await underFloor(page);
		check(`phone: ${where} has no text under 11px`, tiny.length === 0, tiny.slice(0, 6));
		const small = await underTarget(page, 44);
		check(`phone: ${where} has no control under 44×44`, small.length === 0, small.slice(0, 6));
		await contrastCheck(page, `phone: ${where}`);
		await assertClean(log, `phone: ${where}`);
		await shot(page, `phone-account-billing-${state}`);

		/*
		 * The account notice's reminder (#366), on the terminal: from seven
		 * days before a no-card trial ends, with Keep Plus; dismissed, gone
		 * for the rest of the day, a reload included.
		 */
		if (state === 'trial-reminder' || state === 'trial') {
			await open(page, '/terminal/NVDA');
			await page.waitForSelector('.notice.reminder', { timeout: 10000 }).catch(() => {});
			const notice = await page.evaluate(() => {
				const n = document.querySelector('.notice.reminder');
				return n && { text: n.textContent.replace(/\s+/g, ' ').trim(), keep: !!n.querySelector('button.keep') };
			});
			if (state === 'trial') {
				check('phone: a trial ninety days from its end shows no reminder', notice === null, notice);
			} else {
				check('phone: the account notice reminds a trial in its last week, with Keep Plus', !!notice?.keep && /^Your free Plus ends on .+\. Keep it for \$2 a month or \$20 a year\. Keep Plus$/.test(notice.text), notice);
				const across = await sideways(page);
				check('phone: the trial reminder does not scroll sideways', across.length === 0, across.slice(0, 6));
				const tiny = await underFloor(page);
				check('phone: the trial reminder has no text under 11px', tiny.length === 0, tiny.slice(0, 6));
				const small = await underTarget(page, 44);
				check('phone: the trial reminder has no control under 44×44', small.length === 0, small.slice(0, 6));
				await contrastCheck(page, 'phone: trial reminder');
				await shot(page, 'phone-trial-reminder');
				await page.locator('.notice.reminder button[aria-label="Dismiss until tomorrow"]').click();
				await sleep(300);
				await page.reload();
				await sleep(3000);
				check('phone: a dismissed reminder stays gone for the day', (await page.locator('.notice.reminder').count()) === 0, {});
			}
		}
		await page.close();
	}
	await context.close();
}

/**
 * The tablet, panel by panel.
 *
 * From 768 to 1023 the layout is the desk's and the type is the phone's: the
 * 2px lift (`--type-lift`) covers every width below 1024, because Apple sets
 * the same point sizes on iPad as on iPhone. That pairing is its own set of
 * failures — fixed desk columns holding lifted words — and none of it was
 * opened: the responsive suite went from 1100 to 700, so the screener's
 * header ran off the right of every tablet, and the quote header's Alert
 * button after it, under a green run.
 *
 * 820×1180 is an iPad Air in portrait, with touch, so the floor and the
 * edge are checked where the lift is meant for. Every panel gets the three
 * checks: nothing scrolls sideways that did not ask to, no text under 11px,
 * and nothing clipped at the right edge by the frame.
 */
async function suiteTablet(browser) {
	section('Tablet · 820×1180');

	const viewport = { width: 820, height: 1180 };
	const all = async (page, name) => {
		const across = await sideways(page);
		check(`tablet: ${name} does not scroll sideways`, across.length === 0, across.slice(0, 6));
		const small = await underFloor(page, 11);
		check(`tablet: ${name} has no text under 11px`, small.length === 0, small.slice(0, 6));
		const cut = await clipped(page);
		check(`tablet: ${name} is not clipped at the right edge`, cut.length === 0, cut.slice(0, 6));
		await contrastCheck(page, `tablet: ${name}`);
	};

	const page = await browser.newPage({
		viewport,
		isMobile: true,
		hasTouch: true,
		deviceScaleFactor: 2
	});
	const log = instrument(page);

	await open(page, '/terminal/AAPL');
	await sleep(4000);

	await topBarFits(page, 'tablet');

	for (const tab of DRAWER_TABS) {
		const button = page.locator(`#drawer-tab-${tab}`);
		if ((await button.count()) === 0) {
			if (!chainHiddenAsAnswered(tab, log, `tablet`)) check(`tablet: ${tab} tab exists`, false, {});
			continue;
		}

		await button.click({ force: true });
		await sleep(2500);
		await all(page, tab);
		if (tab === 'chain' && (await chainAsAnswered(page, log, 'tablet: chain', 44))) {
			const gap = await chainHeadGap(page);
			check('tablet: every pair of chain heads keeps a gap', gap.heads > 0 && gap.min >= 4, gap);
		}
		await shot(page, `tablet-${tab}`);
	}

	/* The search palette and the watchlist, which is an overlay below 1280. */
	for (const [name, toggle] of [
		['search', 'button[aria-label="Search"]'],
		['watchlist', 'button[aria-label="Open watchlist"]']
	]) {
		await page.locator(toggle).click();
		await sleep(800);
		await all(page, name);
		await shot(page, `tablet-${name}`);
		await page.keyboard.press('Escape');
		await sleep(400);
	}

	await assertClean(log, 'tablet: terminal');
	await page.close();

	for (const [name, path] of [
		['map', '/map'],
		['screener', '/screener'],
		['macro', '/macro'],
		['politicians', '/politicians'],
		['politician', '/politicians/P000197'],
		['signin', '/signin'],
		['signup', '/signup']
	]) {
		const view = await browser.newPage({ viewport, isMobile: true, hasTouch: true });
		const viewLog = instrument(view);

		await open(view, path);
		await sleep(3500);

		await all(view, name);
		await assertClean(viewLog, `tablet: ${name}`);
		await shot(view, `tablet-${name}`);
		await view.close();
	}
}

/**
 * Target size, at the widths the issues measured (#189, #209).
 *
 * 1440 is a desk with a mouse, where the floor is WCAG's 24; 820 and 390 are
 * touch, where it is 44. Each width opens the terminal (with the rail at 1440
 * and the watchlist's overlay below it), the screener and Macro — the views
 * whose controls were measured under the floor — and fails on each control
 * `underTarget()` finds.
 *
 * And 360, the narrowest phone (#209). On a phone (390 and 360) it opens every
 * route and every drawer tab, not only the three views: the phone's controls
 * are drawn at 44 since #209, and the check is what holds them there.
 */
async function suiteTargets(browser) {
	section('Target size');

	for (const [label, viewport, touch] of [
		['1440', { width: 1440, height: 900 }, false],
		['820', { width: 820, height: 1180 }, true],
		['390', { width: 390, height: 844 }, true],
		['360', { width: 360, height: 780 }, true]
	]) {
		const min = touch ? 44 : 24;
		const phone = viewport.width < 768;
		const context = await browser.newContext({ viewport, isMobile: touch, hasTouch: touch });

		/* On a phone every route and every drawer tab (#209); elsewhere the
		   three views #189 measured. */
		const routes = phone
			? [
					['terminal', '/terminal/AAPL'],
					['map', '/map'],
					['screener', '/screener'],
					['macro', '/macro'],
					['politicians', '/politicians'],
					['politician', '/politicians/P000197'],
					['signin', '/signin']
				]
			: [
					['terminal', '/terminal/AAPL'],
					['screener', '/screener'],
					['macro', '/macro']
				];
		for (const [name, path] of routes) {
			const page = await context.newPage();
			await open(page, path);
			await sleep(3500);
			// The rail's movers come from the map's read, which can land after
			// the watchlist; measured without them they would pass by absence.
			if (name === 'terminal' && !touch) {
				await page.waitForSelector('.movers .line', { timeout: 20000 }).catch(() => {});
			}

			const small = await underTarget(page, min);
			check(`${label}: ${name} has no control under ${min}×${min}`, small.length === 0, {
				count: small.length,
				small: small.slice(0, 8)
			});
			if (process.env.TARGETS_VERBOSE) console.log(JSON.stringify(small, null, 1));

			/*
			 * With a mouse the watchlist's remove control is out of sight until
			 * its row is pointed at or holds focus, which also takes it out of
			 * `underTarget()`'s count. So it is measured shown, both ways in:
			 * the pointer on the row, and Tab from the row's own button, which
			 * must land on it with the focus ring drawn.
			 */
			if (name === 'terminal' && !touch) {
				const row = page.locator('.rail .row').first();
				const remove = row.locator('.remove');
				const shown = () =>
					remove.evaluate((el) => Number(getComputedStyle(el).opacity) > 0.2);
				await page.mouse.move(0, 0);
				await sleep(300);
				check(`${label}: watchlist remove is hidden until its row is pointed at`, !(await shown()), {});
				await row.hover();
				await sleep(300);
				const hovered = await underTarget(page, min);
				check(
					`${label}: watchlist remove, shown on hover, is at least ${min}×${min}`,
					(await shown()) && !hovered.some((c) => c.el.startsWith('button.remove')),
					hovered.filter((c) => c.el.startsWith('button.remove')).slice(0, 2)
				);

				await page.mouse.move(0, 0);
				await row.locator('.hit').focus();
				await page.keyboard.press('Tab');
				await sleep(300);
				const ring = await page.evaluate(() => {
					const el = document.activeElement;
					const cs = getComputedStyle(el);
					return {
						remove: el?.classList.contains('remove') ?? false,
						opacity: Number(cs.opacity),
						outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1
					};
				});
				check(
					`${label}: Tab from a watchlist row reaches its remove, drawn with a focus ring`,
					ring.remove && ring.opacity === 1 && ring.outline,
					ring
				);
			}

			if (name === 'terminal' && phone) {
				for (const tab of DRAWER_TABS.filter((t) => t !== 'overview')) {
					// A failed chain read has taken its tab out of the bar.
					if ((await page.locator(`#drawer-tab-${tab}`).count()) === 0 && tab === 'chain') continue;
					await page.locator(`#drawer-tab-${tab}`).click({ force: true });
					await sleep(2500);
					const inTab = await underTarget(page, min);
					check(`${label}: the ${tab} tab has no control under ${min}×${min}`, inTab.length === 0, {
						count: inTab.length,
						small: inTab.slice(0, 8)
					});
					if (process.env.TARGETS_VERBOSE) console.log(tab, JSON.stringify(inTab, null, 1));
				}
				await page.locator('#drawer-tab-overview').click({ force: true });
				await sleep(500);
				await page.evaluate(() => document.querySelector('.centre')?.scrollTo({ top: 0 }));
			}

			/* The search panel open, with a query so Clear is drawn (#248). */
			if (name === 'terminal') {
				await page.locator('button[aria-label="Search"]').first().click();
				await sleep(600);
				await page.getByRole('combobox', { name: /^Search/ }).fill('spy');
				await sleep(2500);
				const inSearch = await underTarget(page, min);
				check(`${label}: search has no control under ${min}×${min}`, inSearch.length === 0, {
					count: inSearch.length,
					small: inSearch.slice(0, 8)
				});
				await page.keyboard.press('Escape');
				await sleep(400);
			}

			if (name === 'terminal' && touch) {
				await page.locator('button[aria-label="Open watchlist"]').click();
				await sleep(800);
				const rail = await underTarget(page, min);
				check(`${label}: the watchlist has no control under ${min}×${min}`, rail.length === 0, {
					count: rail.length,
					small: rail.slice(0, 8)
				});
				if (process.env.TARGETS_VERBOSE) console.log(JSON.stringify(rail, null, 1));
			}
			await page.close();
		}

		/*
		 * Signed in, the top bar draws the initials' 22px circle, unchanged,
		 * and it still has to take a full press. The account is the one the
		 * auth suite uses, made here if this suite runs alone.
		 */
		const email = 'check-ui@example.com';
		const password = 'check-ui-password-1';
		const signin = await context.request.post(`${BASE}/api/auth/signin`, {
			data: { email, password, remember: false }
		});
		if (!signin.ok()) {
			await context.request.post(`${BASE}/api/auth/signup`, {
				data: { fullName: 'Check UI', email, password, remember: false }
			});
		}
		const page = await context.newPage();
		await open(page, '/macro');
		await page.waitForSelector('.avatar.named', { timeout: 15000 }).catch(() => {});
		const avatar = await underTarget(page, min);
		check(
			`${label}: signed in, the top bar has no control under ${min}×${min}`,
			(await page.locator('.avatar.named').count()) === 1 && avatar.length === 0,
			{ count: avatar.length, small: avatar.slice(0, 8) }
		);
		await page.close();
		await context.close();
	}
}

/**
 * Signal Read's sentence never opens a line with punctuation (#418).
 *
 * A named check is a button, a button is an inline-block whatever `display` it
 * is given, and a browser may break the line between it and the comma after
 * it: on 16 December 2026 at 1440×900, NVDA's sentence wrapped as "…two more
 * are bearish; RSI" over ", analysts and one more are bullish". The band now
 * draws a check and its punctuation in one `nowrap` span.
 *
 * Measured as drawn, on the text node after each check: its first character
 * must not sit on a later line than the check's last box, nor start a line
 * (a rect left of where the check ended on a lower line). Returns each
 * offender as the check's name and the character.
 */
async function sentenceLineStarts(page) {
	return page.evaluate(() => {
		const sentence = document.querySelector('section.read .sentence:not(.loading), aside.inspector .sentence:not(.loading)');
		if (!sentence) return null;
		const out = [];
		for (const check of sentence.querySelectorAll('button.check')) {
			const walker = document.createTreeWalker(sentence, NodeFilter.SHOW_TEXT);
			walker.currentNode = check;
			let next = walker.nextNode();
			while (next && (check.contains(next) || next.data === '')) next = walker.nextNode();
			if (!next || !/^[,;.]/.test(next.data)) continue;
			const at = 0;
			const range = document.createRange();
			range.setStart(next, at);
			range.setEnd(next, at + 1);
			const mark = range.getClientRects()[0];
			const box = [...check.getClientRects()].at(-1);
			if (!mark || !box) continue;
			const lineBelow = mark.top > box.top + box.height / 2;
			if (lineBelow && mark.left < box.right) out.push({ check: check.textContent, char: next.data[at] });
		}
		return out;
	});
}

/**
 * The desk, panel by panel: the type's floor where the mouse is.
 *
 * The phone and the tablet were lifted to an 11px floor in October 2026 and
 * the desk was left at the sizes the mock was drawn at: at 1440 on 13 November
 * the terminal's median was 11.5px, 27% of its characters under 11px and 65%
 * under 12px, and the screener's 76% under 12px. #195 raised the desk's ladder
 * to the same floor, and this holds it there — at 1440, the type at `1` with
 * the right rail folded into the drawer, and at 1660, the 1.1 step the other
 * suites run at. Every panel gets the floor, `sideways()` and `clipped()`,
 * since the larger type is what a fixed column clips first.
 *
 * The map is measured with no exemption since #206: no tile label is set
 * under 11px.
 */
async function suiteDesk(browser) {
	section('Desk · the floor at 1440 and 1660');

	for (const viewport of [
		{ width: 1440, height: 900 },
		{ width: 1660, height: 1010 }
	]) {
		const at = `desk ${viewport.width}`;
		const all = async (page, name) => {
			const small = await underFloor(page, 11);
			check(`${at}: ${name} has no text under 11px`, small.length === 0, small.slice(0, 6));
			const across = await sideways(page);
			check(`${at}: ${name} does not scroll sideways`, across.length === 0, across.slice(0, 6));
			const cut = await clipped(page);
			check(`${at}: ${name} is not clipped at the right edge`, cut.length === 0, cut.slice(0, 6));
		};

		const page = await browser.newPage({ viewport });
		const log = instrument(page);

		await open(page, '/terminal/AAPL');
		await sleep(4000);

		for (const tab of DRAWER_TABS) {
			const button = page.locator(`#drawer-tab-${tab}`);
			if ((await button.count()) === 0) {
				if (!chainHiddenAsAnswered(tab, log, `${at}`)) check(`${at}: ${tab} tab exists`, false, {});
				continue;
			}

			await button.click({ force: true });
			await sleep(2500);
			await all(page, tab);
			await shot(page, `desk-${viewport.width}-${tab}`);
		}

		/* The condensed bar, shown: scrolled into the drawer. */
		await page.evaluate(() => {
			const c = document.querySelector('.centre');
			if (c) c.scrollTop = c.scrollHeight;
		});
		await sleep(600);
		check(
			`${at}: the condensed bar shows in the drawer`,
			(await page.locator('[data-condensed-bar].condensed').count()) === 1,
			{}
		);
		await condensedMove(page, at);
		await shot(page, `desk-${viewport.width}-condensed`);
		await page.evaluate(() => document.querySelector('.centre')?.scrollTo({ top: 0 }));

		await page.locator('button[aria-label="Search"]').click();
		await sleep(800);
		await all(page, 'search');
		await page.keyboard.press('Escape');
		await sleep(400);

		await assertClean(log, `${at}: terminal`);
		await page.close();

		/*
		 * No line of Signal Read's sentence starts with a comma or semicolon
		 * (#418), at this width and swept from 1100 to 1700 in steps of 4 (both
		 * widths are on the grid), since where a check lands at a line's end
		 * depends on the width and the day's data: measured 16 December 2026,
		 * NVDA put a comma at a line's start at 1165–1174.
		 */
		for (const name of ['NVDA', 'MSFT', 'AMZN', 'AAPL']) {
			const sentencePage = await browser.newPage({ viewport });
			await open(sentencePage, `/terminal/${name}`);
			await sentencePage
				.waitForFunction(
					() => document.querySelector('section.read .sentence:not(.loading) .check, aside.inspector .sentence:not(.loading) .check'),
					null,
					{
						timeout: 30000
					}
				)
				.catch(() => {});
			const offenders = [];
			let read = 0;
			for (let w = 1100; w <= 1700; w += 4) {
				await sentencePage.setViewportSize({ width: w, height: viewport.height });
				const found = await sentenceLineStarts(sentencePage);
				if (found === null) continue;
				read++;
				for (const f of found) offenders.push({ width: w, ...f });
			}
			check(`${at}: ${name}: the sentence was read`, read > 0, { read });
			check(`${at}: ${name}: no line of the Signal Read sentence starts with punctuation`, offenders.length === 0, offenders.slice(0, 6));
			await sentencePage.close();
		}

		for (const [name, path] of [
			['map', '/map'],
			['screener', '/screener'],
			['macro', '/macro'],
			['politicians', '/politicians'],
			['politician', '/politicians/P000197'],
			['signin', '/signin'],
			['signup', '/signup']
		]) {
			const view = await browser.newPage({ viewport });
			const viewLog = instrument(view);

			await open(view, path);
			await sleep(3500);

			await all(view, name);
			await assertClean(viewLog, `${at}: ${name}`);
			await shot(view, `desk-${viewport.width}-${name}`);
			await view.close();
		}
	}
}

/**
 * Short viewports: the drawer is reachable, panel by panel.
 *
 * From 768 up the drawer takes what the quote, the read, the chips and the
 * chart leave over, and every suite above runs at a height where that is
 * plenty. On a phone held sideways it was nothing: the drawer got one pixel,
 * its panel none, and the column did not scroll, so no tab could be read and
 * no check failed, because nothing overflowed sideways and nothing was cut at
 * the right edge. Clicking a tab made it worse: the browser scrolled the
 * clipping frame to show the button and took the top bar off the screen, with
 * no scroller left to bring it back.
 *
 * So, per tab: scroll the terminal's column as far as it goes and measure how
 * much of the panel is on screen. Only `.centre` is scrolled, deliberately:
 * `scrollIntoView` would also scroll the frame, which is the defect, not a way
 * a reader can reach anything. 160px is Key statistics whole at desk type; the
 * floor in `Drawer.svelte` gives 168. The second assertion is that no
 * `overflow: hidden` box has been scrolled, which a reader has no way to undo.
 *
 * 844×390 is an iPhone sideways and 1024×600 a short laptop window. Both were
 * broken, in different ways: no panel at all, and 102px of one.
 */
async function suiteShort(browser) {
	section('Short viewports');

	for (const [width, height, mobile] of [
		[844, 390, true],
		[1024, 600, false]
	]) {
		const where = `${width}×${height}`;
		const page = await browser.newPage({
			viewport: { width, height },
			isMobile: mobile,
			hasTouch: mobile
		});
		const log = instrument(page);

		await open(page, '/terminal/AAPL');
		await sleep(4000);

		for (const tab of DRAWER_TABS) {
			const button = page.locator(`#drawer-tab-${tab}`);
			if ((await button.count()) === 0) {
				if (!chainHiddenAsAnswered(tab, log, `${where}`)) check(`${where}: ${tab} tab exists`, false, {});
				continue;
			}
			await button.click({ force: true });
			await sleep(2000);

			const reach = await page.evaluate(() => {
				const centre = document.querySelector('.centre');
				const panel = document.querySelector('#drawer-panel');
				if (!centre || !panel) return { shown: 0 };
				centre.scrollTop = centre.scrollHeight;
				const c = centre.getBoundingClientRect();
				const p = panel.getBoundingClientRect();
				const shown = Math.min(p.bottom, c.bottom, innerHeight) - Math.max(p.top, c.top, 0);

				const scrolledShut = [];
				for (const el of document.querySelectorAll('body *')) {
					if (el.scrollTop === 0) continue;
					const { overflowY } = getComputedStyle(el);
					if (overflowY !== 'hidden' && overflowY !== 'clip') continue;
					const cls = typeof el.className === 'string' ? el.className : '';
					scrolledShut.push(`${el.tagName.toLowerCase()}.${cls.replace(/svelte-\w+/g, '').trim()}`);
				}
				return { shown: Math.round(Math.max(0, shown)), scrolledShut };
			});

			check(`${where}: ${tab} panel can be scrolled to (≥160px)`, reach.shown >= 160, reach);
			check(
				`${where}: ${tab} leaves no clipped box scrolled`,
				(reach.scrolledShut ?? []).length === 0,
				reach.scrolledShut
			);

			const across = await sideways(page);
			check(`${where}: ${tab} does not scroll sideways`, across.length === 0, across.slice(0, 6));
			const cut = await clipped(page);
			check(`${where}: ${tab} is not clipped at the right edge`, cut.length === 0, cut.slice(0, 6));
			await shot(page, `short-${width}x${height}-${tab}`);
		}

		await assertClean(log, `${where}: terminal`);
		await page.close();
	}
}

/**
 * News: the rows are the links.
 *
 * The tab used to be a list of buttons beside a reading pane that repeated the
 * selected row, and the pane — the only thing holding the link — was hidden
 * below 768, so on a phone no article could be opened. These assert the fix
 * where it was broken: once per headline, a real link per row, reachable by
 * keyboard, and openable at 390.
 *
 * Opening an article would load a publisher's page, so every host but ours is
 * answered locally: the assertion is the popup's URL, and nothing about the run
 * reaches a third party. The news read is passed through with one row's link,
 * one row's source and one row's time removed, so the absent cases are drawn
 * from the same wire as the rest rather than from a fixture — and with one
 * row marked as stored GDELT coverage, which is what makes the tab draw
 * GDELT's citation: once, under the list, linking to the project.
 */
async function suiteNews(browser) {
	section('News · rows are links');

	const stub = async (context) => {
		await context.route(
			(url) => url.hostname !== 'localhost',
			(r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>article</title>' })
		);
		await context.route(
			(url) => url.pathname === '/api/news' && url.searchParams.has('symbol'),
			async (r) => {
				const res = await r.fetch();
				const body = await res.json();
				if (Array.isArray(body) && body.length >= 4) {
					body[1].url = '';
					body[2].source = '';
					body[2].at = null;
					body[3].origin = 'gdelt';
				}
				await r.fulfill({ response: res, json: body });
			}
		);
	};

	const popupFrom = async (page, act) => {
		const [popup] = await Promise.all([page.waitForEvent('popup', { timeout: 8000 }), act()]);
		await popup.waitForLoadState('domcontentloaded').catch(() => {});
		const url = popup.url();
		await popup.close();
		return url;
	};

	for (const [label, viewport, mobile] of [
		['1660', { width: 1660, height: 1010 }, false],
		['1440', { width: 1440, height: 900 }, false],
		['390', { width: 390, height: 844 }, true]
	]) {
		const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
		await stub(context);
		const page = await context.newPage();
		const log = instrument(page);

		await open(page, '/terminal/AAPL');
		await page.locator('#drawer-tab-news').click({ force: true });
		const panel = page.locator('#drawer-panel');
		await panel.locator('.item').first().waitFor({ timeout: 30000 }).catch(() => {});

		const rows = await panel.locator('.item').evaluateAll((els) =>
			els.map((el) => {
				const head = el.querySelector('a.head');
				const box = el.getBoundingClientRect();
				const at = (sel) => el.querySelector(sel)?.getBoundingClientRect();
				return {
					tag: head?.tagName ?? el.tagName,
					href: head?.getAttribute('href') ?? null,
					target: head?.getAttribute('target'),
					rel: head?.getAttribute('rel'),
					label: head?.getAttribute('aria-label'),
					title: el.querySelector('.title')?.textContent?.trim() ?? '',
					meta: (el.querySelector('.meta')?.textContent ?? '').replace(/\s+/g, ' '),
					sourceHref: el.querySelector('.meta a.go')?.getAttribute('href') ?? null,
					ages: el.querySelectorAll('.meta .age').length,
					focusable: el.querySelectorAll('a[href], [tabindex]').length > 0,
					headLeft: Math.round((at('.title')?.left ?? 0) - box.left),
					// One column: headline over summary over meta, none beside another.
					stacked:
						(!at('.snippet') || at('.title').bottom <= at('.snippet').top + 1) &&
						(!at('.meta') || (at('.snippet') ?? at('.title')).bottom <= at('.meta').top + 1),
					headFont: parseFloat(getComputedStyle(el.querySelector('.title')).fontSize),
					headWeight: getComputedStyle(el.querySelector('.title')).fontWeight,
					snipFont: el.querySelector('.snippet')
						? parseFloat(getComputedStyle(el.querySelector('.snippet')).fontSize)
						: null,
					boxedTag: el.querySelectorAll('.tag').length
				};
			})
		);
		check(`${label}: news rows drawn`, rows.length >= 3, { rows: rows.length });
		check(`${label}: no reading pane`, (await panel.locator('.reader').count()) === 0);
		check(
			`${label}: headline first, then summary, then one meta line; no side column`,
			rows.every((r) => r.stacked && r.headLeft <= 16 && r.boxedTag === 0),
			rows.filter((r) => !r.stacked || r.headLeft > 16 || r.boxedTag).slice(0, 2)
		);
		check(
			`${label}: headline is 600 and a step over its summary`,
			rows.every((r) => r.headWeight === '600' && (r.snipFont === null || r.headFont > r.snipFont)),
			rows.slice(0, 2).map((r) => [r.headFont, r.headWeight, r.snipFont])
		);

		const titles = rows.map((r) => r.title);
		check(`${label}: each headline once in the tab`, new Set(titles).size === titles.length, {
			titles: titles.length,
			unique: new Set(titles).size
		});

		const links = rows.filter((r) => r.href);
		check(
			`${label}: linked rows are new-tab anchors`,
			links.length > 0 &&
				links.every(
					(r) =>
						r.tag === 'A' &&
						r.sourceHref === r.href &&
						r.target === '_blank' &&
						/noopener/.test(r.rel ?? '') &&
						/noreferrer/.test(r.rel ?? '') &&
						/new tab/i.test(r.label ?? '') &&
						/\S ↗/.test(r.meta) && !/Read at/.test(r.meta)
				),
			links.slice(0, 2)
		);

		const bare = rows.filter((r) => !r.href);
		check(
			`${label}: a row with no URL is a plain, unfocusable article`,
			bare.length > 0 && bare.every((r) => r.tag === 'ARTICLE' && !r.focusable && !/Read/.test(r.meta)),
			bare
		);

		// Row 2 had its source and time removed: it names its URL's host and nothing else.
		const sparse = rows[2];
		check(
			`${label}: no source or age invents none`,
			sparse && sparse.ages === 0 && !/^\s*·|·\s*·/.test(sparse.meta) && /^[a-z0-9.-]+\.[a-z]+ ↗/.test(sparse.meta.trim()) && !/now|NaN|undefined/.test(sparse.meta),
			sparse
		);

		const cites = await panel.locator('.cite').evaluateAll((els) =>
			els.map((el) => ({ text: el.textContent ?? '', href: el.querySelector('a')?.getAttribute('href') ?? '' }))
		);
		check(
			`${label}: GDELT is cited once, with its link, under the list`,
			cites.length === 1 && /GDELT/.test(cites[0].text) && cites[0].href === 'https://www.gdeltproject.org/',
			cites
		);

		const first = panel.locator('a.head').first();
		const href = await first.getAttribute('href');
		const clicked = await popupFrom(page, () => first.click()).catch((e) => String(e));
		check(`${label}: clicking a row opens its article`, clicked === href, { clicked, href });

		if (!mobile) {
			// Tab from the News tab into the panel: the first stop is the first link.
			await page.locator('#drawer-tab-news').focus();
			let reached = false;
			for (let i = 0; i < 6 && !reached; i++) {
				await page.keyboard.press('Tab');
				reached = await page.evaluate(
					() => document.activeElement?.matches('#drawer-panel a.head') ?? false
				);
			}
			check(`${label}: rows are reachable with Tab`, reached);
			const focusedHref = await page.evaluate(() => document.activeElement?.getAttribute('href'));
			const entered = await popupFrom(page, () => page.keyboard.press('Enter')).catch((e) => String(e));
			check(`${label}: Enter on a focused row opens its article`, entered === focusedHref, {
				entered,
				focusedHref
			});
		}

		if (mobile) {
			const across = await sideways(page);
			check(`${label}: news does not scroll sideways`, across.length === 0, across.slice(0, 6));
		}

		await shot(page, `news-${label}`);
		await assertClean(log, `news ${label}`);
		await context.close();
	}
}

/**
 * The interactions, driven rather than assumed.
 *
 * Everything here is reachable only by doing something — opening the search
 * overlay, adding a symbol, clicking a map tile — which is why none of it had
 * ever been exercised. A component that renders correctly on load can still be
 * wired to nothing.
 */
async function suiteInteractions(browser) {
	section('Interactions');

	const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
	const log = instrument(page);
	let latestStream = '';
	page.on('request', (r) => {
		if (r.url().includes('/api/stream')) latestStream = decodeURIComponent(r.url());
	});
	await open(page, '/terminal/AAPL');
	await sleep(2500);

	/* Search: open, type, keyboard-select, navigate, close. */
	await page.keyboard.press('ControlOrMeta+k');
	await sleep(400);
	// The overlay's own field, not whichever input happens to come first — the
	// rail's add field is an input too.
	const box = page.getByRole('combobox', { name: /^Search/ });
	check('⌘K opens search', await box.isVisible().catch(() => false));

	// Rows, then the lookup settling, both waited for with the same bound as the
	// empty state below: the listings land after the local names and reorder the
	// set, so a cursor placed before they arrive can be pointing at another row
	// by the time Enter is pressed.
	const panel = page.getByRole('dialog', { name: 'Search' });
	await box.fill('NVDA');
	await page
		.locator('[id^="search-result-"]')
		.first()
		.waitFor({ timeout: 26000 })
		.catch(() => {});
	await panel
		.getByText('searching listings…')
		.waitFor({ state: 'hidden', timeout: 26000 })
		.catch(() => {});
	const results = await page.locator('[id^="search-result-"]').count();
	check('search returns results', results > 0, { results });

	// The page starts on /terminal/AAPL, so "the URL is a terminal" proved
	// nothing — it passed with Enter doing nothing at all. The row the cursor is
	// on names the symbol, and the URL has to become that one.
	//
	// The cursor is walked to a symbol row (`data-kind`) by ArrowDown, because
	// which row sits second is the lookup's to decide: when Nasdaq answers few
	// listings a news headline follows the symbols, and Enter on a headline opens
	// the article, correctly. A row that is the page's own AAPL would pass for a
	// navigation that did nothing, so it is walked past. Bounded, and a miss
	// fails the check naming what the cursor met instead of passing.
	const activeRow = async () => {
		const id = await box.getAttribute('aria-activedescendant').catch(() => null);
		if (!id) return { kind: '', lead: '' };
		const row = page.locator(`[id="${id}"]`);
		return {
			kind: (await row.getAttribute('data-kind').catch(() => null)) ?? '',
			lead: (await row.locator('.lead').innerText().catch(() => '')).trim()
		};
	};
	const seen = [];
	let picked = '';
	for (let presses = 0; presses <= 10; presses++) {
		if (presses > 0) {
			await page.keyboard.press('ArrowDown');
			await sleep(200);
		}
		const row = await activeRow();
		seen.push(`${row.kind || '?'}:${row.lead.slice(0, 24)}`);
		if (row.kind === 'symbol' && row.lead && row.lead !== 'AAPL') {
			picked = row.lead;
			break;
		}
	}
	if (picked) await page.keyboard.press('Enter');
	const opened = picked
		? await page
				.waitForURL((url) => url.pathname === `/terminal/${picked}`, { timeout: 15000 })
				.then(() => true)
				.catch(() => false)
		: false;
	check('Enter opens the picked symbol', Boolean(picked) && opened, {
		picked: picked || 'no symbol row reachable in 10 ArrowDowns',
		seen,
		url: page.url()
	});

	// A query that cannot match anything must say so rather than hang or blank.
	//
	// Waited for rather than slept on: the empty state is held back while the
	// listing lookup is in flight, which is right — "nothing matches" before the
	// exchange has answered would be a guess. An unseen query is a live Nasdaq
	// round trip of one to several seconds, so any fixed sleep is a coin flip.
	// The bound is the server's own worst case, two 12s attempts.
	await page.keyboard.press('ControlOrMeta+k');
	await box.waitFor({ timeout: 5000 }).catch(() => {});
	await box.fill('ZZZQQXNOTREAL').catch(() => {});
	const settled = await panel
		.getByText('searching listings…')
		.waitFor({ state: 'hidden', timeout: 26000 })
		.then(() => true)
		.catch(() => false);
	const emptyText = await panel.innerText({ timeout: 1000 }).catch(() => '');
	check('empty search states the absence', settled && /nothing matches/i.test(emptyText), {
		settled,
		text: emptyText.slice(0, 160)
	});

	await page.keyboard.press('Escape');
	await sleep(400);
	const closed = await page.locator('[id^="search-result-"]').count();
	check('Escape closes search', closed === 0, { rows: closed });

	/*
	 * Modal (#248): Tab cycles inside the panel, both ways, and closing hands
	 * focus back to the control that opened it.
	 */
	const opener = page.locator('button[aria-label="Search"]').first();
	await opener.focus();
	await page.keyboard.press('Enter');
	await box.waitFor({ timeout: 5000 }).catch(() => {});
	await box.fill('spy').catch(() => {});
	await sleep(300);
	const inPanel = () =>
		page.evaluate(() => !!document.activeElement?.closest('[role="dialog"][aria-label="Search"]'));
	let trapped = true;
	for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
		await page.keyboard.press(key);
		if (!(await inPanel())) trapped = false;
	}
	check('Tab and Shift+Tab stay inside the search panel', trapped, {});
	await page.keyboard.press('Escape');
	await sleep(300);
	const returned = await opener.evaluate((el) => document.activeElement === el);
	check('closing search returns focus to the Search button', returned, {});

	/* Watchlist: add and remove round-trip. */
	const rows = () => page.locator('aside.rail button[aria-label^="Remove"]').count();

	const before = await rows();
	if (before > 0) {
		await page.locator('aside.rail button[aria-label^="Remove"]').first().click();
		await sleep(600);
		const after = await rows();
		check('watchlist remove drops a row', after === before - 1, { before, after });
	} else {
		check('watchlist has rows to remove', false, 'no remove controls found');
	}

	// Adding is the other half: the rail's Plus opens the search overlay, and
	// choosing a name there adds it to the list (and opens it).
	const railUrl = page.url();
	const addToggle = page.locator('button[aria-label="Add a symbol"]').first();
	if (await addToggle.count()) {
		const start = await rows();
		await addToggle.click();
		await sleep(400);
		const field = page.getByRole('dialog', { name: 'Search' }).locator('input').first();
		check('the rail Plus opens the search overlay', await field.isVisible(), {});
		await field.fill('KO');
		await page.locator('[id^="search-result-"]').first().waitFor({ timeout: 15000 });
		await field.press('Enter');
		await sleep(1200);
		const after = await rows();
		check('watchlist add appends a row', after === start + 1, { start, after });
		await page.goto(railUrl);
		await sleep(1500);
		// And the new row must price, rather than sitting on a dash forever.
		await sleep(3000);
		const ko = page.locator('aside.rail').filter({ hasText: 'KO' });
		check('the added row prices', (await ko.count()) > 0, { found: await ko.count() });
	} else {
		check('watchlist offers an add control', false, 'no add toggle found');
	}

	// #490: watchlist rows render no mini signal meters and never poll `/api/read/*`.
	const railMeters = await page.locator('aside.rail .row-meter, aside.rail .meter, aside.rail svg.mini').count();
	check('watchlist rail renders no mini signal meters', railMeters === 0, { railMeters });
	const readReqs = [...log.documents, log.apiCounts].reduce((n, doc) => n + (doc.get('/api/read') ?? 0), 0);
	check('watchlist edits fire zero background /api/read/* requests', readReqs === 0, { readReqs });

	/*
	 * The right SignalInspector (#485, #524): pure tabless Signal Read (no
	 * Market tab, header holds only the Signal Read title + collapse toggle,
	 * Notes + Share live permanently in QuoteHeader), fluid tally wrapping
	 * without right-edge clipping, bidirectional cross-highlight from a
	 * breakdown row to the sentence + meter crest, and clicking a check row to
	 * jump to the drawer's Signals tab. Collapsing below 1280 and 1024 keeps
	 * the open name priced and keeps WatchlistRail free of market-context blocks.
	 */
	const inspector = page.locator('aside.inspector').first();
	if (await inspector.count()) {
		await page
			.waitForFunction(() => document.querySelector('aside.inspector .sentence:not(.loading) button.check[data-check]'), null, {
				timeout: 20000
			})
			.catch(() => {});
		await sleep(300);

		const headerShape = await page.evaluate(() => {
			const aside = document.querySelector('aside.inspector');
			const head = aside?.querySelector('header.head');
			const quote = document.querySelector('header.quote');
			return {
				tablist: aside?.querySelectorAll('[role="tablist"]').length ?? 0,
				marketTab: aside?.querySelectorAll('#inspector-tab-market').length ?? 0,
				title: head?.querySelector('.head-title')?.textContent?.trim(),
				collapse: head?.querySelectorAll('button.collapse').length ?? 0,
				headButtons: head?.querySelectorAll('button').length ?? 0,
				inspectorActions: aside?.querySelectorAll('button[aria-label^="Notes on"], button[aria-haspopup="dialog"][aria-label^="Share"]').length ?? 0,
				quoteNotes: quote?.querySelectorAll('button[aria-label^="Notes on"]').length ?? 0,
				quoteShare: quote?.querySelectorAll('button[aria-haspopup="dialog"][aria-label^="Share"]').length ?? 0
			};
		});
		check(
			'SignalInspector is pure Signal Read with only title and collapse in its header',
			headerShape.tablist === 0 &&
				headerShape.marketTab === 0 &&
				headerShape.title === 'Signal Read' &&
				headerShape.collapse === 1 &&
				headerShape.headButtons === 1 &&
				headerShape.inspectorActions === 0,
			headerShape
		);
		check(
			'Notes and Share live permanently in QuoteHeader on desktop',
			headerShape.quoteNotes === 1 && headerShape.quoteShare === 1,
			headerShape
		);

		const tally = await page.evaluate(() => {
			const box = document.querySelector('aside.inspector')?.getBoundingClientRect();
			const counts = document.querySelector('aside.inspector .conviction .counts');
			if (!box || !counts) return { found: false };
			const cr = counts.getBoundingClientRect();
			const clippedChild = [...counts.children].some((el) => el.getBoundingClientRect().right > box.right + 0.5);
			return {
				found: true,
				overflow: Math.round((counts.scrollWidth - counts.clientWidth) * 10) / 10,
				rightOver: Math.round((cr.right - box.right) * 10) / 10,
				clippedChild
			};
		});
		check(
			'inspector tally wraps cleanly without right-edge clipping',
			tally.found && tally.overflow <= 0.5 && tally.rightOver <= 0.5 && !tally.clippedChild,
			tally
		);

		const namedCheck = await page
			.locator('aside.inspector .sentence button.check[data-check]')
			.first()
			.getAttribute('data-check')
			.catch(() => null);
		if (namedCheck) {
			const row = inspector.locator(`.check-row[data-check="${namedCheck}"]`).first();
			await row.hover();
			await sleep(200);
			const highlighted = await page.evaluate((name) => {
				const sent = document.querySelector(`aside.inspector .sentence button.check[data-check="${name}"]`);
				const slot = document.querySelector(`aside.inspector .meter .slot[title="${name}"]`);
				return {
					sentenceActive: sent?.hasAttribute('data-active') ?? false,
					meterCrest: slot?.hasAttribute('data-crest') ?? false
				};
			}, namedCheck);
			check(
				'hovering an inspector check row cross-highlights the sentence and meter crest',
				highlighted.sentenceActive && highlighted.meterCrest,
				{ namedCheck, ...highlighted }
			);

			await row.click();
			await sleep(300);
			const signalsOpen = await page.locator('#drawer-tab-signals').getAttribute('aria-selected').catch(() => null);
			check('clicking an inspector check row jumps to the drawer Signals tab', signalsOpen === 'true', {
				namedCheck,
				signalsOpen
			});
		} else {
			check('inspector sentence names a clickable check', false, 'no button.check[data-check] found');
		}

		const openSym = new URL(page.url()).pathname.split('/').filter(Boolean).at(-1)?.toUpperCase() || 'AAPL';
		const liveFeedSymbols = async () => {
			// While SSE `/api/stream` is open, `LiveFeed` intentionally stops its 20 s
			// `/api/snapshots` poll; inspect the active stream subscription directly,
			// falling back to the REST poll only if no stream was opened.
			if (latestStream) {
				const params = new URL(latestStream).searchParams;
				const syms = (params.get('symbols') ?? '').split(',').filter(Boolean);
				return { via: 'stream', url: latestStream, syms };
			}
			const polled = await page
				.waitForRequest((r) => r.url().includes('/api/snapshot'), { timeout: 25000 })
				.then((r) => decodeURIComponent(r.url()))
				.catch(() => '');
			const syms = polled
				? (new URL(polled).searchParams.get('symbols') ?? '').split(',').filter(Boolean)
				: [];
			return { via: 'poll', url: polled, syms };
		};

		await page.setViewportSize({ width: 1023, height: 1010 });
		await sleep(400);
		check('the inspector is gone below 1024', (await inspector.count()) === 0);
		const belowActions = await page.evaluate(() => ({
			quoteNotes: document.querySelectorAll('header.quote button[aria-label^="Notes on"]').length,
			quoteShare: document.querySelectorAll('header.quote button[aria-haspopup="dialog"][aria-label^="Share"]').length,
			readActions: document.querySelectorAll('section.read button[aria-label^="Notes on"], section.read button[aria-haspopup="dialog"][aria-label^="Share"]').length
		}));
		check(
			'below 1024 Notes and Share stay in QuoteHeader, not TheRead',
			belowActions.quoteNotes === 1 && belowActions.quoteShare === 1 && belowActions.readActions === 0,
			belowActions
		);
		const belowFeed = await liveFeedSymbols();
		// From 768 the top bar's strip holds the four funds under its own owner
		// (#203, #484, #523), so collapsing the inspector below 1024 leaves DIA on the live feed.
		check(
			'collapsing the inspector keeps the open name, and the bar\'s funds, on the poll',
			belowFeed.syms.includes(openSym) && belowFeed.syms.includes('DIA'),
			{ openSym, ...belowFeed }
		);

		// Below 1024 the watchlist overlay holds only Watchlist + MarketMovers (#524).
		await page.locator('button[aria-label="Open watchlist"]').first().click();
		await sleep(400);
		const railContextBlocks = await page.locator('aside.rail .index-funds, aside.rail .against-market, aside.rail .rates-block').count();
		check('below 1024 the watchlist overlay renders no market context blocks', railContextBlocks === 0, { railContextBlocks });
		await page.locator('button[aria-label="Close watchlist"]').first().click();
		await sleep(300);

		// Below 768 the mobile market tape ribbon (`<IndexStrip variant="ribbon" />`, #525)
		// sits beneath TopBar and holds the four index funds under `'mobile-tape'`, so
		// DIA stays on the live feed beside the open name even while the overlay is shut.
		await page.setViewportSize({ width: 767, height: 1010 });
		await sleep(400);
		const narrowFeed = await liveFeedSymbols();
		check(
			'below 768 the mobile market tape ribbon keeps the index funds on the poll beside the open name',
			narrowFeed.syms.includes(openSym) && narrowFeed.syms.includes('DIA'),
			{ openSym, ...narrowFeed }
		);

		await page.setViewportSize({ width: 1660, height: 1010 });
		await sleep(400);
	} else {
		check('the right inspector is docked at 1660', false, 'no aside.inspector found');
	}

	await assertClean(log, 'interactions', { maxPerEndpoint: 40 });
	await shot(page, 'interactions');
	await page.close();

	/* The screener sorts, and says which column it sorted by. */
	const screener = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
	const slog = instrument(screener);
	await open(screener, '/screener');
	await sleep(5000);

	const head = screener.locator('button.th').first();
	if (await head.count()) {
		/*
		 * Read the screener's own rows, not the first `.rows` on the page.
		 *
		 * The watchlist rail uses the same class name and comes first in the DOM,
		 * so the obvious selector compared the rail against itself — an element
		 * the screener's sort has no business changing — and reported the table as
		 * broken. `.row.clickable` is the screener row specifically.
		 */
		const order = async () =>
			(await screener.locator('.row.clickable').allInnerTexts()).slice(0, 12).join('|');

		/*
		 * The two *directions* are compared, not before-against-after.
		 *
		 * Clicking a header twice toggles ascending then descending, which lands
		 * back on the original order whenever that column was already the active
		 * sort — so the obvious version of this check compared a list against
		 * itself and failed on a screener that was sorting perfectly well.
		 */
		await head.click();
		await sleep(1800);
		const ascending = await order();

		await head.click();
		await sleep(1800);
		const descending = await order();

		check('screener sort reverses on a second click', ascending !== descending, {
			ascending: ascending.slice(0, 60),
			descending: descending.slice(0, 60)
		});
		check('screener has rows to sort', ascending.length > 0, { length: ascending.length });

		// #208: the table has semantics, and the sort is the column head's `aria-sort`.
		const sort = await screener.locator('[role="columnheader"]').first().getAttribute('aria-sort');
		check('sorted column announces its direction', /^(ascending|descending)$/.test(sort ?? ''), { sort });
	} else {
		check('screener renders sortable headers', false, 'no header buttons found');
	}

	/*
	 * The search runs on the server over every listing: a link carries the
	 * filters, the count is of the whole market, and an empty result names
	 * the filter that emptied it.
	 */
	await open(screener, '/screener?f=cap:gt:10000000000');
	await sleep(2500);
	const counted = await screener.locator('.sentence').first().innerText().catch(() => '');
	check('a filter from the URL is counted over the market', /[\d,]+ names? match(es)? your filter/.test(counted), counted.slice(0, 120));
	check(
		'the URL filter is drawn as a token with its remove button',
		(await screener.locator('.token').count()) === 1 &&
			(await screener.getByRole('button', { name: 'Remove the filter Market cap > $10B' }).count()) === 1
	);
	await open(screener, '/screener?f=sector:is:Finance&f=pct:gt:100000');
	// An impossible move, so the result is empty on any day: +500% was
	// matched on 17 November 2026 by a real Finance listing ("1 name matches"),
	// which made this check fail in the full run and pass on others' reruns.
	// Waited for, not slept for: `/api/screen` answers a query it has not seen
	// after the full run's other work on the server, and 2.5s was not always
	// enough (it passed alone and failed in a full run, at any hour).
	const noMatches = screener.locator('.no-matches');
	await noMatches.waitFor({ timeout: 20000 }).catch(() => {});
	const empty = await noMatches.innerText({ timeout: 1000 }).catch(() => '');
	check(
		'an empty result names the filter that emptied it',
		/Chg % > [\d,]+% emptied it/.test(empty),
		empty ? empty.slice(0, 160) : await screener.locator('main').innerText().then((t) => t.slice(0, 400)).catch(() => 'no main')
	);

	await assertClean(slog, 'screener', { maxPerEndpoint: 40 });
	await shot(screener, 'interactions-screener');
	await screener.close();

	/* A map tile opens that symbol in the terminal. */
	const map = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
	await open(map, '/map');
	await sleep(4000);
	// Tiles carry their percentage as a second span when they are wide enough, so
	// matching on text alone misses exactly the large ones. The class is stable.
	const tile = map.locator('button.tile').first();
	if (await tile.count()) {
		await tile.click();
		await sleep(2000);
		check('map tile opens the terminal', /\/terminal\//.test(map.url()), { url: map.url() });
	} else {
		check('map renders clickable tiles', false, 'no tile matched');
	}
	/* A watchlist row opens the terminal from any route (owner's choice,
	   2026-10-31), as a new history entry so Back returns to the map. */
	await open(map, '/map');
	await sleep(3000);
	const wlRow = map.locator('aside.rail').filter({ hasText: /Watchlist/ }).first().locator('.rows .row button.hit').first();
	if (await wlRow.count()) {
		const sym = (await wlRow.locator('.symbol').innerText()).trim();
		await wlRow.click();
		const landed = await map
			.waitForURL((url) => /^\/terminal\/[A-Z.\-]+$/.test(url.pathname), { timeout: 10000 })
			.then(() => true)
			.catch(() => false);
		check('a watchlist row on /map opens /terminal/<SYM>', landed, { url: map.url(), sym });
		await map.goBack();
		const back = await map
			.waitForURL((url) => url.pathname === '/map', { timeout: 10000 })
			.then(() => true)
			.catch(() => false);
		check('Back from a watchlist-opened terminal returns to the map', back, { url: map.url() });

		// At 390 the rail is an overlay: choosing a row must close it.
		await map.setViewportSize({ width: 390, height: 844 });
		await sleep(800);
		await map.locator('button[aria-label="Open watchlist"]').click();
		await sleep(800);
		await map.locator('aside.rail .rows .row button.hit').first().click();
		await sleep(1500);
		check(
			'at 390px a watchlist row opens the terminal and closes the overlay',
			/^\/terminal\//.test(new URL(map.url()).pathname) &&
				(await map.locator('button.scrim').count()) === 0,
			{ url: map.url() }
		);
	} else {
		check('the watchlist has a row to click on /map', false, 'no row found');
	}
	await map.close();
}

/**
 * The parts of the interface a keyboard has to be able to reach.
 *
 * `role="tablist"` and friends are promises about behaviour, not decoration:
 * declaring them without the matching key handling describes a widget the markup
 * has not built, which is worse for a screen-reader user than plain buttons.
 */
/**
 * The two views added last: the policy workspace and the ownership register.
 *
 * Both are worth their own suite for the same reason the earnings tab was. Each
 * introduced an `$effect` — one scrolling the release list to today, one
 * starting the macro read — and an effect that tracks state it also writes is
 * the `effect_update_depth_exceeded` loop this file exists to catch. Neither is
 * a type error and neither shows up in a unit test.
 *
 * The assertions are about *states*, not figures. Every number here moves: the
 * band changes eight times a year, the register is refiled quarterly, and the
 * release rows turn over daily. What is stable is which of the three answers a
 * panel is giving.
 */
async function suiteMacroOwnership(browser) {
	section('Macro and Ownership');

	const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
	const log = instrument(page);

	await open(page, '/macro');
	/*
	 * Waits for the view to answer — its sentence, or its error panel — rather
	 * than a fixed 4s. Four seconds held only when an earlier suite had warmed
	 * the dev server; run alone (`--only=macroOwnership`) this is the first
	 * page of the run, and it was still "Reading the policy calendar…" when
	 * read: three FAILs on a page that was about to draw. (Not "The
	 * Committee": a panel heading says that before anything has loaded.)
	 */
	await page
		.waitForFunction(() => !document.body.innerText.includes('Reading the policy calendar'), null, {
			timeout: 45000
		})
		.catch(() => {});
	await sleep(500);

	const body = await page.locator('body').innerText();

	// The sentence is the view's whole thesis: it states a stance rather than
	// listing figures, and it must never be the fallback.
	check('macro: states a policy stance', /The Committee/.test(body), body.slice(0, 160));
	check(
		'macro: the target range resolved',
		/\d\.\d{2}–\d\.\d{2}%/.test(body),
		body.slice(0, 300)
	);

	// The two disclosures this feature is built around. Both are the difference
	// between a panel that is honest about its gaps and one that quietly fills
	// them, so they are asserted rather than trusted to survive an edit.
	check('macro: states the market-implied gap', /No market-implied path/.test(body));
	/*
	 * One of two honest captions, never neither.
	 *
	 * The projections come off a single day of the release feed, and one failed
	 * day is a gap rather than a dead upstream — that is a deliberate call in
	 * `server/macro.ts`, so an empty projection set is a state this panel has to
	 * have a label for. Asserting only the populated caption made this suite
	 * fail whenever that one upstream day happened to be slow.
	 */
	check(
		'macro: labels its projections either way',
		/Medians only/.test(body) || /No projection round in range/.test(body),
		body.match(/.{0,80}(Medians|projection round).{0,40}/)?.[0]
	);
	check(
		'macro: names the Board as the source of the dates',
		/Federal\s+Reserve.s own calendar/.test(body),
		body.match(/.{0,60}own calendar.{0,60}/)?.[0]
	);

	// The schedule reaches past the release feed's six-week horizon, which is
	// the entire reason it is read from the Board's page.
	const years = await page.locator('.years button').count();
	check('macro: the schedule covers more than one year', years >= 2, years);

	const nextRow = await page.locator('.row.next').count();
	check('macro: exactly one meeting is marked next', nextRow === 1, nextRow);

	await assertClean(log, 'macro');
	await shot(page, 'macro');
	await page.close();

	/* ---- The ownership tab ---------------------------------------------- */

	const drawer = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
	const drawerLog = instrument(drawer);

	await open(drawer, '/terminal/NVDA');
	await sleep(2000);
	await drawer.getByRole('tab', { name: 'Ownership' }).click();
	await sleep(3000);

	const insider = await drawer.locator('body').innerText();
	check('ownership: the sentence resolved', /\S/.test(insider) && insider.includes('Insider'));

	/*
	 * The rule the tab is built on: a grant has no market price, the upstream
	 * reports `$0.00` for it, and that has to render as an em dash.
	 *
	 * Scoped to the price cells rather than the page text. A holder that did not
	 * move its position has a change of `+0.00%`, which is a genuine zero and a
	 * correct thing to print — scanning the whole body caught that and called it
	 * a price.
	 */
	// `:not(.header)` — the header row has a `.c-num.narrow` too, and it says "Price".
	const prices = await drawer.locator('.table .row:not(.header) .c-num.narrow').allInnerTexts();
	check(
		'ownership: a missing price is a dash, never zero',
		prices.every((t) => t.trim() === '—' || Number(t.replace(/[^0-9.]/g, '')) > 0),
		prices.filter((t) => t.trim() !== '—' && !(Number(t.replace(/[^0-9.]/g, '')) > 0))
	);
	check('ownership: some prices are absent and some are real', 
		prices.some((t) => t.trim() === '—') && prices.some((t) => t.trim() !== '—'),
		prices.slice(0, 8)
	);

	const rows = await drawer.locator('.table .row').count();
	check('ownership: the register drew rows', rows > 1, rows);

	// The filter is the distinction the panel exists to draw.
	await drawer.getByRole('button', { name: 'Open market only' }).click();
	await sleep(600);
	const filtered = await drawer.locator('.table .row').count();
	check('ownership: the open-market filter narrows the table', filtered < rows, { rows, filtered });

	await drawer.getByRole('tab', { name: 'Institutional' }).click();
	await sleep(1500);
	const holdings = await drawer.locator('body').innerText();
	check('ownership: the register switches', /Institutions|No institutional/.test(holdings));
	check(
		'ownership: a share of the register is unsigned',
		!/\+\d+\.\d%\s*\n?\s*[\d.]+B shares held/.test(holdings),
		holdings.match(/.{0,30}shares held.{0,10}/)?.[0]
	);

	await assertClean(drawerLog, 'ownership');
	await shot(drawer, 'ownership');
	await drawer.close();

	/* ---- A name nothing has filed on ------------------------------------ */

	const etf = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
	await open(etf, '/terminal/SPY');
	await sleep(2000);
	await etf.getByRole('tab', { name: 'Ownership' }).click();
	// Waits for an answer rather than a fixed 3s. Late in a full run the
	// ownership read queues behind the Nasdaq gate's pacing and settles after
	// three seconds; a failure panel is an answer too, and is reported as one.
	await etf
		.getByText(/No insider transactions are on file|Ownership is unavailable/)
		.first()
		.waitFor({ timeout: 30000 })
		.catch(() => {});

	const empty = await etf.locator('body').innerText();
	// Settled and empty is an answer, and it has to be stated. An ETF has no
	// insiders; drawing a skeleton forever would tell a reader to keep waiting.
	check(
		'ownership: an ETF states the absence',
		/No insider transactions are on file/.test(empty),
		empty.match(/Ownership is unavailable.{0,120}/s)?.[0] ?? 'no answer within 30s'
	);
	await etf.close();
}

async function suiteA11y(browser) {
	section('Keyboard & accessibility');

	const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
	await open(page, '/terminal/AAPL');
	await sleep(3000);

	/* Roving tabindex: each tablist independently keeps one tab in the tab order. */
	const tablists = await page.evaluate(() =>
		[...document.querySelectorAll('[role="tablist"]')].map((list) => ({
			label: list.getAttribute('aria-label') ?? '',
			tabs: list.querySelectorAll('[role="tab"]').length,
			tabbable: list.querySelectorAll('[role="tab"][tabindex="0"]').length,
			selected: list.querySelectorAll('[role="tab"][aria-selected="true"]').length
		}))
	);
	check(
		'each tablist uses a roving tabindex',
		tablists.length >= 1 && tablists.every((l) => l.tabbable === 1 && l.tabs > 1),
		tablists
	);

	/* The bar draws the wire's list, in its order. */
	const drawn = await page
		.locator('[role="tablist"][aria-label="Drawer panels"] [role="tab"]')
		.evaluateAll((tabs) => tabs.map((t) => t.id.replace('drawer-tab-', '')));
	// The upstream refusing this address takes the chain tab out of the bar, so the
	// list the keys walk is the wire's less that one (`domain/drawerTabs.ts`).
	const order = DRAWER_TABS.filter((t) => t !== 'chain' || drawn.includes(t));
	check('drawer tabs are DRAWER_TABS, in order', drawn.join() === order.join(), { drawn });

	/*
	 * The keys follow that order: right steps forward, left from the first wraps
	 * to the last, End and Home jump. Each press moves focus *and* selection,
	 * so both are read.
	 */
	const current = () =>
		page.evaluate(() => ({
			focused: document.activeElement?.id ?? '',
			selected: document.querySelector('[role="tablist"][aria-label="Drawer panels"] [role="tab"][aria-selected="true"]')?.id ?? ''
		}));
	const id = (tab) => `drawer-tab-${tab}`;
	const last = order[order.length - 1];

	await page.locator(`#${id(order[0])}`).click();
	await page.locator(`#${id(order[0])}`).focus();
	for (const [key, want] of [
		['ArrowRight', order[1]],
		['ArrowLeft', order[0]],
		['ArrowLeft', last],
		['ArrowRight', order[0]],
		['End', last],
		['Home', order[0]]
	]) {
		await page.keyboard.press(key);
		await sleep(300);
		const at = await current();
		check(`${key} lands on ${want}`, at.focused === id(want) && at.selected === id(want), at);
	}

	const selectedPerList = await page.evaluate(() =>
		[...document.querySelectorAll('[role="tablist"]')].map((list) => ({
			label: list.getAttribute('aria-label') ?? '',
			selected: list.querySelectorAll('[role="tab"][aria-selected="true"]').length
		}))
	);
	check(
		'exactly one tab is selected per tablist',
		selectedPerList.length >= 1 && selectedPerList.every((l) => l.selected === 1),
		selectedPerList
	);

	/* Every tabpanel must be named by its tab. */
	const panels = await page.evaluate(() =>
		[...document.querySelectorAll('[role="tabpanel"]')].map((p) => {
			const by = p.getAttribute('aria-labelledby');
			return { id: p.id, labelled: by, exists: !!(by && document.getElementById(by)) };
		})
	);
	check('every tabpanel is labelled by its tab', panels.length >= 1 && panels.every((p) => p.exists), panels);

	/*
	 * An `svg[role="img"]` is a promise that there is an image worth describing,
	 * so each one must either carry a name or be hidden as decoration. Both are
	 * correct answers; having neither is what leaves a screen reader announcing
	 * an unlabelled graphic.
	 */
	const svgs = await page.locator('svg[role="img"]').count();
	const ok = await page.locator('svg[role="img"][aria-label], svg[role="img"][aria-hidden]').count();
	check('every img-role SVG is named or hidden', svgs === ok, { svgs, resolved: ok });

	/*
	 * Text inputs, app-wide rather than only on the auth pages.
	 *
	 * A placeholder is not a label: it vanishes the moment anything is typed and
	 * is announced inconsistently. The rail's add-symbol field had nothing else,
	 * which made the one free-text control in the shell the one with no reliable
	 * name.
	 */
	await page.locator('button[aria-label="Add a symbol"]').first().click();
	await sleep(400);
	const unlabelledInputs = await page.evaluate(() =>
		[...document.querySelectorAll('input')].filter((el) => {
			const id = el.getAttribute('id');
			return (
				!el.getAttribute('aria-label') &&
				!(id && document.querySelector(`label[for="${id}"]`)) &&
				!el.closest('label')
			);
		}).length
	);
	check('every input has an accessible name', unlabelledInputs === 0, { unlabelledInputs });
	await page.keyboard.press('Escape');

	/* Icon-only controls need accessible names. */
	const unnamed = await page.evaluate(() =>
		[...document.querySelectorAll('button')].filter(
			(b) =>
				!b.textContent?.trim() &&
				!b.getAttribute('aria-label') &&
				!b.getAttribute('title') &&
				b.offsetParent !== null
		).length
	);
	check('no unnamed icon-only buttons', unnamed === 0, { unnamed });

	await page.close();
}

/**
 * The pre- and post-market line, which has never been seen drawing.
 *
 * It only renders when the extended-hours read comes back with a session of
 * `pre` or `post` and a price — so every test run so far, all of them inside
 * regular hours, has exercised the branch that draws nothing. Rather than wait
 * for a session boundary, the read is answered with a synthetic print.
 *
 * This is the one place the driver fabricates a payload. It is justified because
 * the alternative is a branch that can only be checked twice a day, and because
 * what is being tested is the rendering, not the upstream — `check:api` already
 * proves the real endpoint's shape, and this uses that same shape.
 */
/** A trade time for the synthetic print: 12:42 UTC today, shown in whatever zone the browser has. */
const TRADED_AT = (() => {
	const d = new Date();
	d.setUTCHours(12, 42, 0, 0);
	return d.getTime();
})();

async function suiteExtended(browser) {
	section('Extended hours');

	for (const session of ['pre', 'post']) {
		const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
		const log = instrument(page);

		await page.route('**/api/extended/**', async (r) => {
			const symbol = new URL(r.request().url()).pathname.split('/').pop();
			await r.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					symbol,
					session,
					px: 211.42,
					change: 1.18,
					pct: 0.56,
					volume: 128_400,
					// Pre-market carries its trade time; post does not, and must
					// then draw no time at all — never the fetch time.
					...(session === 'pre' ? { tradedAt: TRADED_AT } : {}),
					at: Date.now()
				})
			});
		});

		await open(page, '/terminal/AAPL');
		// The print's line, not a fixed 4s: alone (`--only=extended`) this is
		// the run's first page, and a cold dev server had not drawn it yet.
		await page.locator('header.quote .after-hours').first().waitFor({ timeout: 30000 }).catch(() => {});
		await sleep(1000);

		// `header.quote` specifically: the top bar is also a <header>, and matching
		// the first one on the page tested the wrong element entirely.
		const header = await page.locator('header.quote').first().innerText();
		// The session is an icon, not words (owner, 7 November 2026): its name is
		// the image's accessible label and hover title, on the print and on its
		// stamp, and the visible text no longer spells it.
		const word = session === 'pre' ? 'Pre-market' : 'After hours';
		const marks = await page.locator('header.quote .session-mark').evaluateAll((els) =>
			els.map((el) => ({
				role: el.getAttribute('role'),
				label: el.getAttribute('aria-label'),
				title: el.getAttribute('title'),
				svg: !!el.querySelector('svg[aria-hidden="true"]'),
				fill: el.querySelector('svg') && getComputedStyle(el.querySelector('svg')).color === getComputedStyle(el.parentElement).color
			}))
		);
		check(
			`${session}: the print and its stamp each carry the session's icon, named "${word}"`,
			marks.length === 2 &&
				marks.every((m) => m.role === 'img' && m.label === word && m.title === word && m.svg && m.fill),
			{ marks }
		);
		check(`${session}: the words are not spelled on screen`, !/Pre-market|After hours/i.test(header), {
			header: header.slice(0, 160)
		});
		check(`${session}: the print's line draws`, (await page.locator('header.quote .after-hours').count()) === 1, {});
		// The synthetic print must appear as a price, not be silently dropped.
		check(`${session}: shows the extended print`, /211\.42/.test(header), {
			header: header.slice(0, 160)
		});
		// The print's own line holds the label, price and move only; its stamp
		// is on the as-of line under the price, named for its session.
		const printLine = await page.locator('header.quote .after-hours').first().innerText();
		// The print is a price, not a footnote (owner, 10 November 2026): the price
		// in the body ink, the move green (+0.56 here), the icon still muted.
		const inks = await page.evaluate(() => {
			const c = (s) => getComputedStyle(document.querySelector(s)).color;
			const probe = document.createElement('span');
			probe.style.color = 'var(--ink-body)';
			document.body.append(probe);
			const body = getComputedStyle(probe).color;
			probe.remove();
			return {
				body,
				last: c('header.quote .after-last'),
				move: c('header.quote .after-move'),
				mark: c('header.quote .after-hours .session-mark'),
				up: getComputedStyle(document.querySelector('header.quote .after-move')).getPropertyValue('--up')
			};
		});
		check(
			`${session}: the print's price is body ink, its up move green, its icon muted`,
			inks.last === inks.body && inks.move !== inks.last && inks.mark !== inks.last,
			inks
		);
		check(`${session}: the print's line carries no stamp`, !/\d:\d{2}|refreshes/.test(printLine), { printLine });
		// The print's own stamp, not the whole line: during the regular session the
		// headline's stamp beside it carries a time of its own ("As of 3:07:26 PM"),
		// which is not the print's and made this case pass or fail with the hour.
		const line = await page.locator('header.quote .as-of .after-stamp').first().innerText();
		const traded = await page.evaluate(
			(at) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(at)),
			TRADED_AT
		);
		check(
			session === 'pre'
				? 'pre: the print carries its trade time, on the reader\'s clock'
				: 'post: no tradedAt, no time on the line',
			session === 'pre' ? line.includes(traded) : !/\d:\d{2}/.test(line),
			{ line, traded }
		);
		// And how often it is re-read, in the headline stamp's words, with or
		// without a trade time (owner, 6 November 2026).
		check(`${session}: the print states its refresh`, /refreshes every \d/.test(line), { line });

		await assertClean(log, `extended ${session}`);
		await shot(page, `extended-${session}`);
		await page.close();
	}

	/* A closed session must draw no line at all — absence, not a zero. */
	const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
	await page.route('**/api/extended/**', async (r) => {
		const symbol = new URL(r.request().url()).pathname.split('/').pop();
		await r.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ symbol, session: 'closed', at: Date.now() })
		});
	});
	const closedAsked = page.waitForResponse((r) => /\/api\/extended\//.test(r.url()), { timeout: 30000 }).catch(() => {});
	await open(page, '/terminal/AAPL');
	// An absence is only an answer once the read has been asked and answered.
	await closedAsked;
	await sleep(2000);
	const header = await page.locator('header.quote').first().innerText();
	check(
		'closed session draws no extended line',
		!/Pre-market|After hours/i.test(header) && (await page.locator('header.quote .session-mark').count()) === 0,
		{ header: header.slice(0, 160) }
	);
	await page.close();
}

/**
 * The `1D` chart's extended hours, and the move's order in the header.
 *
 * Whether there is an after-hours or a pre-market line depends on the hour the
 * run happens in, so both reads are answered with one fixed Friday: a session
 * from 09:30 to 16:00 and the extended bars either side, in the shape
 * `/api/bars/{symbol}/extended` sends. What is tested is the drawing — which
 * lines appear, whether they are filled, how far the axis runs, and that the
 * labels still fit a phone — not the upstream, which `check:api` covers.
 */
async function suiteChartExtended(browser) {
	section('1D extended hours');

	const at = (h, m) => new Date(Date.UTC(2026, 9, 30, h + 4, m)).toISOString();
	const bar = (h, m, close, session) => ({
		date: at(h, m),
		open: close,
		high: close,
		low: close,
		close,
		...(session ? { session } : {})
	});
	const series = (from, to, session, base) => {
		const out = [];
		for (let t = from; t < to; t += 5) {
			out.push(bar(Math.floor(t / 60), t % 60, +(base + Math.sin(t / 37) * 0.3).toFixed(2), session));
		}
		return out;
	};
	const regular = series(570, 960, undefined, 12);
	const pre = series(240, 570, 'pre', 12.3);
	const post = series(960, 1200, 'post', 12.1);

	const cases = [
		{ name: 'after hours', regular, extended: [...pre, ...post], paths: ['post'], late: true },
		{ name: 'no extended bars', regular, extended: [], paths: [], late: false },
		{ name: 'before the open', regular: [], extended: pre, paths: ['pre'], late: false, first: '02:00' }
	];

	// Read in Los Angeles, so the axis is on the reader's clock (owner, 6 November
	// 2026): New York's 16:00 close is 13:00 here, and the pre-market's first even hour is 02:00.
	const CLOSE_HERE = '13:00';

	for (const width of [1660, 390]) {
		for (const c of cases) {
			const page = await browser.newPage({
				viewport: { width, height: width > 400 ? 1010 : 844 },
				timezoneId: 'America/Los_Angeles'
			});
			const log = instrument(page);
			await page.route('**/api/bars/**', async (r) => {
				const url = new URL(r.request().url());
				if (url.pathname.endsWith('/extended')) {
					return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(c.extended) });
				}
				if (url.searchParams.get('range') === '1D') {
					return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(c.regular) });
				}
				return r.continue();
			});

			await open(page, '/terminal/AAPL');
			await page.locator('button', { hasText: /^1D$/ }).first().click();
			await page.waitForSelector('.chart svg', { timeout: 20000 });
			await sleep(1500);

			const where = `${c.name} at ${width}`;
			const drawn = await page.$$eval('.chart path.line.extended', (ps) =>
				ps.map((p) => ({ session: p.dataset.session, fill: getComputedStyle(p).fill }))
			);
			check(
				`${where}: grey lines are ${c.paths.join(', ') || 'none'}`,
				JSON.stringify(drawn.map((d) => d.session)) === JSON.stringify(c.paths),
				drawn
			);
			check(`${where}: the grey line is not filled`, drawn.every((d) => d.fill === 'none'), drawn);
			const washes = await page.locator('.chart path[fill^="url("]').count();
			check(`${where}: one wash at most, under the session`, washes === (c.regular.length ? 1 : 0), washes);

			const ticks = await page.$$eval('.chart .time-tick', (ts) =>
				ts.map((t) => {
					const b = t.getBoundingClientRect();
					return { label: t.textContent, left: b.left, right: b.right };
				})
			);
			// After the close only when there is an after hours to label: absent means no padding.
			const late = ticks.some((t) => t.label >= CLOSE_HERE);
			check(`${where}: the axis ${c.late ? 'runs past' : 'stops at'} the close (${CLOSE_HERE} PT)`, late === c.late, ticks.map((t) => t.label));
			if (c.first) check(`${where}: the axis starts at ${c.first}`, ticks[0]?.label === c.first, ticks.map((t) => t.label));
			const crowded = ticks.filter((t, i) => i && t.left < ticks[i - 1].right + 4);
			check(`${where}: no time label overlaps the one before`, crowded.length === 0, ticks);

			await assertClean(log, where);
			await shot(page, `chart-extended-${c.name.replace(/ /g, '-')}-${width}`);
			await page.close();
		}
	}

	/* The move reads percentage first, in its pill, then the points (#202). */
	const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
	await open(page, '/terminal/AAPL');
	await page.waitForSelector('header.quote .change', { timeout: 20000 });
	const move = (await page.locator('header.quote .change').first().innerText()).trim();
	check('the header reads +x.xx% then +y.yy', /^[+−-]?[\d.,]+%\s+[+−-]?[\d.,]+$/.test(move), move);
	await page.close();
}

/**
 * The headline locked to the regular session (`domain/dayMove.ts`).
 *
 * INTC as `/api/snapshots` answers on Saturday 31 October 2026 — Friday's close,
 * 65.76, down 28.58% from 92.07 — with Friday's after-hours trade, 64.88, on
 * the extended line. Fulfilled rather than read live for the reason the
 * extended suite gives: a closed market is a state, and a weekday run never
 * sees it. The second page drops the move, as the server does when Nasdaq's
 * close cannot be read, and the header must say so with a dash rather than a
 * zero or a NaN.
 */
async function suiteDayMove(browser) {
	section('Day move outside the session');

	const intc = {
		symbol: 'INTC', px: 65.76, pct: -28.58, open: 68.34, high: 68.77, low: 63.2001,
		prevClose: 92.07, volume: 455_599_430, source: 'nasdaq',
		at: Date.parse('2026-10-31T06:13:17Z')
	};

	for (const [label, row] of [
		['locked', intc],
		['absent', { ...intc, px: 64.89, pct: undefined, prevClose: undefined }]
	]) {
		const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
		const log = instrument(page);

		await page.route('**/api/snapshots**', async (r) => {
			// Only a batch carrying INTC is answered here, and only with INTC; the
			// rest of the page's prices go to the real server.
			const asked = new URL(r.request().url()).searchParams.get('symbols') ?? '';
			if (!asked.split(',').includes('INTC')) return r.continue();
			await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([row]) });
		});
		await page.route('**/api/stream**', async (r) => {
			// Quiet SSE response with a long retry window so live server ticks never
			// overwrite the Saturday close fixture or trigger a reconnect storm.
			await r.fulfill({ status: 200, contentType: 'text/event-stream', body: 'retry: 600000\n: ping\n\n' });
		});
		await page.route('**/api/extended/**', async (r) => {
			const symbol = new URL(r.request().url()).pathname.split('/').pop();
			await r.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(
					symbol === 'INTC'
						? { symbol, session: 'post', px: 64.88, change: -0.88, pct: -1.34, at: Date.now() }
						: { symbol, session: 'closed', at: Date.now() }
				)
			});
		});

		await open(page, '/terminal/INTC');
		// Both fulfilled reads drawn, not a fixed 4s: alone (`--only=dayMove`)
		// this is the run's first page, and on a cold dev server the
		// after-hours line had not landed yet.
		await page
			.waitForFunction(
				(px) =>
					document.querySelector('header.quote .after-hours') &&
					document.querySelector('header.quote')?.textContent.includes(px),
				label === 'locked' ? '65.76' : '64.89',
				{ timeout: 30000 }
			)
			.catch(() => {});
		await sleep(1000);

		const header = (await page.locator('header.quote').first().innerText()).replace(/\s+/g, ' ');
		const detail = { header: header.slice(0, 220) };
		if (label === 'locked') {
			check('the headline is the regular close', /65\.76/.test(header), detail);
			check('the change is the session\'s, not the after-hours move', /[−-]28\.58%/.test(header) && /[−-]26\.31/.test(header), detail);
			check('prev is the close before it', /92\.07/.test(header), detail);
			check('the after-hours trade stays on its own line', (await page.locator('header.quote .after-hours .session-mark[aria-label="After hours"]').count()) === 1 && /64\.88/.test(header), detail);
			check('the after-hours move is not the headline\'s', !/[−-]1\.32%/.test(header), detail);
		} else {
			check('an unestablished move is a dash, not a zero', !/NaN|0\.00%/.test(header) && header.includes('—'), detail);
		}

		await assertClean(log, `day move ${label}`);
		await shot(page, `day-move-${label}`);
		await page.close();
	}
}

/**
 * The `(auth)` group, which has entirely different chrome and no shell.
 *
 * Never opened by any previous pass, so neither its layout nor its form had been
 * seen rendering — and the headline figures on it turned out to be four years
 * and one migration out of date.
 */
async function suiteAuth(browser) {
	section('Auth screens');

	for (const [name, path] of [
		['signin', '/signin'],
		['signup', '/signup']
	]) {
		const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
		const log = instrument(page);

		await open(page, path);
		await sleep(1500);

		await assertClean(log, name);

		// Exactly one h1, and it belongs to the editorial panel — the form's
		// heading is deliberately an h2 beneath it.
		const h1 = await page.locator('h1').count();
		check(`${name}: has a single h1`, h1 === 1, { h1 });

		// Every input needs a programmatic name, not just visible text beside it.
		const unlabelled = await page.evaluate(() =>
			[...document.querySelectorAll('input')].filter((el) => {
				const id = el.getAttribute('id');
				return (
					!el.getAttribute('aria-label') &&
					!(id && document.querySelector(`label[for="${id}"]`)) &&
					!el.closest('label')
				);
			}).length
		);
		check(`${name}: every input is labelled`, unlabelled === 0, { unlabelled });

		// The disclaimer must not claim the data is simulated — it isn't, and the
		// status chip in the app says so explicitly.
		const body = await page.locator('body').innerText();
		check(`${name}: no stale "simulated data" claim`, !/simulated/i.test(body), {
			match: body.match(/.{0,40}simulated.{0,40}/i)?.[0]
		});

		await shot(page, `auth-${name}`);
		await page.close();
	}

	/*
	 * The email action page (#324): one landing page for every account mail,
	 * dispatched on `mode`, with `/reset` redirecting to it.
	 */
	{
		const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
		const log = instrument(page);
		const heading = () => page.locator('h2').first().textContent().catch(() => null);

		for (const path of ['/account/action?mode=bogus&oobCode=x', '/account/action?oobCode=x']) {
			await open(page, path);
			await sleep(800);
			check(`${path}: an unknown or missing mode is a 404`, (await heading()) === 'Link not recognised', {
				heading: await heading()
			});
		}

		await open(page, '/reset?oobCode=check-ui&lang=en');
		await sleep(800);
		const landed = new URL(page.url());
		check(
			'an old /reset link lands on the action page as a reset, its query kept',
			landed.pathname === '/account/action' &&
				landed.searchParams.get('mode') === 'resetPassword' &&
				landed.searchParams.get('oobCode') === 'check-ui' &&
				landed.searchParams.get('lang') === 'en',
			{ url: page.url() }
		);
		check('the reset form is drawn there', (await heading()) === 'Choose a new password', {
			heading: await heading()
		});

		await assertClean(log, 'action page');

		// Refused on purpose, so its 400 is not checked as a fault.
		await open(page, '/account/action?mode=verifyAndChangeEmail&oobCode=check-ui-unknown');
		await sleep(1500);
		const refused = await page.getByRole('alert').textContent().catch(() => null);
		check(
			'a change link that cannot be used says so in the design’s words',
			refused === "That link can't be used. Your email is unchanged." || /Too many attempts/.test(refused ?? ''),
			{ refused }
		);
		await shot(page, 'auth-action-refused');
		await page.close();
	}

	/*
	 * Signing in, against a real account.
	 *
	 * This used to click "Sign in" on an empty form and expect the terminal,
	 * from when the form was drawn and checked nothing. It checks credentials
	 * now, so the account has to exist first. One fixed address rather than one
	 * per run: sign-up is throttled to ten an hour per address, and against a
	 * reused dev server a fresh account each run would hit that. So it signs in
	 * first and signs up only if that fails — once per server on the memory
	 * driver, once ever on `gcp`. A correct password clears the sign-in
	 * counters, so the wrong-password attempt below never accumulates.
	 */
	const email = 'check-ui@example.com';
	const password = 'check-ui-password-1';
	const post = (path, body) =>
		fetch(`${BASE}${path}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		});
	if (!(await post('/api/auth/signin', { email, password, remember: false })).ok) {
		const r = await post('/api/auth/signup', {
			fullName: 'Check UI',
			email,
			password,
			remember: false
		});
		check('test account can be created', r.ok, { status: r.status });
	}

	const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	await open(page, '/signin');
	await sleep(1200);
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(`${password}x`);
	await page.getByRole('button', { name: /^Sign in$/i }).first().click();
	await sleep(1500);
	const alert = await page.getByRole('alert').textContent().catch(() => null);
	check('a wrong password stays on the form', /\/signin/.test(page.url()), { url: page.url() });
	check('a wrong password says so, and only so', alert === 'Email or password is incorrect', {
		alert
	});

	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: /^Sign in$/i }).first().click();
	await page.waitForURL(/\/terminal/, { timeout: 15000 }).catch(() => {});
	check('signing in opens the terminal', /\/terminal/.test(page.url()), { url: page.url() });

	/*
	 * The avatar opens the account menu; it does not sign out. It used to sign
	 * out on the click itself, which is how the owner found it.
	 */
	const avatar = page.locator('.avatar');
	const signedIn = async () => (await page.request.get(`${BASE}/api/me`)).ok();
	await avatar.click();
	await sleep(300);
	const menu = page.getByRole('menu');
	check('avatar opens the account menu', await menu.isVisible(), {});
	check('opening the menu keeps the session', await signedIn(), {});
	check('the menu says who is signed in', (await menu.innerText()).includes(email), {
		text: await menu.innerText().catch(() => null)
	});
	check(
		'focus lands on the first item',
		await page.evaluate(() => document.activeElement?.getAttribute('role') === 'menuitem'),
		{}
	);
	await page.keyboard.press('Escape');
	await sleep(200);
	check('Escape closes the menu', !(await menu.isVisible()), {});
	check(
		'Escape hands focus back to the avatar',
		await page.evaluate(() => document.activeElement?.classList.contains('avatar')),
		{}
	);
	await avatar.click();
	await sleep(200);
	await page.mouse.click(700, 500);
	await sleep(200);
	check('a click outside closes the menu', !(await menu.isVisible()), {});
	check('still signed in after all that', await signedIn(), {});

	await avatar.click();
	await page.getByRole('menuitem', { name: /^Sign out$/ }).click();
	await sleep(800);
	check('Sign out in the menu signs out', !(await signedIn()), {});
	// Signed out, the control is a button that says so (#189), not an empty circle.
	const offer = page.locator('.account .signin');
	const after = (await offer.textContent().catch(() => null))?.trim();
	check('signed out, the account control says "Sign in"', after === 'Sign in', { text: after });
	await offer.click();
	await sleep(1000);
	check('signed out, "Sign in" goes to /signin', /\/signin/.test(page.url()), { url: page.url() });
	await page.close();
}

/**
 * The account page (#323, design/account.md): signed in at 1280 and at 390,
 * the phone's three checks on every section and on both in-place confirms,
 * and the states of §10 — skeletons with the navigation already working, a
 * failed read said per section and never read as "signed out", and the
 * signed-out redirect to `/signin` that comes back after.
 *
 * Its own account, so the delete and sign-out-everywhere it does not perform
 * cannot touch the auth suite's; signed in first, signed up only if that fails.
 */
async function suiteAccount(browser) {
	section('Account page');

	const email = 'check-ui-account@example.com';
	const password = 'check-ui-password-1';
	const signIn = async (context) => {
		const r = await context.request.post(`${BASE}/api/auth/signin`, {
			data: { email, password, remember: true }
		});
		if (r.ok()) return;
		const up = await context.request.post(`${BASE}/api/auth/signup`, {
			data: { fullName: 'Check Account', email, password, remember: true }
		});
		check('account: the test account can be created', up.ok(), { status: up.status() });
	};
	const ids = ['profile', 'security', 'preferences', 'lists', 'data'];

	// Signed out, the page goes to sign in and names itself as the way back.
	{
		const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
		const page = await context.newPage();
		await open(page, '/account#data');
		await page.waitForURL(/\/signin/, { timeout: 15000 }).catch(() => {});
		check('account: signed out goes to /signin?next=/account#data', page.url().endsWith('/signin?next=%2Faccount%23data'), {
			url: page.url()
		});
		await context.close();
	}

	// 1280: islands, every section, the navigation following the hash.
	{
		const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
		await signIn(context);
		const page = await context.newPage();
		const log = instrument(page);
		await open(page, '/account#preferences');
		await page.waitForSelector('#preferences [role=radiogroup]', { timeout: 15000 }).catch(() => {});
		await sleep(800);
		for (const id of ids) check(`desk: account has #${id}`, (await page.locator(`section#${id}`).count()) === 1);
		const current = await page.locator('nav[aria-label="Account sections"] [aria-current]').innerText().catch(() => null);
		check('desk: the hash picks the open section', current === 'Preferences', { current });
		const small = await underTarget(page, 24);
		check('desk: account has no control under 24×24', small.length === 0, small.slice(0, 6));
		await contrastCheck(page, 'desk: account');
		await assertClean(log, 'desk: account');
		await shot(page, 'account-desk');

		// Download your data (#326), from the avatar menu: the same file, saved
		// from wherever the reader is, and the row reports it.
		await page.locator('.avatar').click();
		await sleep(200);
		const fromMenu = page.waitForEvent('download', { timeout: 15000 }).catch(() => null);
		await page.getByRole('menuitem', { name: 'Download your data' }).click();
		const saved = await fromMenu;
		const named = saved?.suggestedFilename() ?? null;
		check('desk: the menu downloads meridian-account-YYYY-MM-DD.json', /^meridian-account-\d{4}-\d{2}-\d{2}\.json$/.test(named ?? ''), { named });
		const doneLine = await page.locator('#data [role=status] .done').innerText().catch(() => null);
		check('desk: the row says what the download held', !!named && doneLine?.startsWith(`${named} · your profile, preferences`) === true, { doneLine });
		await context.close();
	}

	// 390: the phone's checks, at rest and with both confirms open.
	{
		const context = await browser.newContext({
			viewport: { width: 390, height: 844 },
			isMobile: true,
			hasTouch: true
		});
		await signIn(context);
		const page = await context.newPage();
		const log = instrument(page);
		await open(page, '/account');
		await page.waitForSelector('#data button', { timeout: 15000 }).catch(() => {});
		await sleep(800);
		const phone = async (where) => {
			const across = await sideways(page);
			check(`phone: ${where} does not scroll sideways`, across.length === 0, across.slice(0, 6));
			const tiny = await underFloor(page);
			check(`phone: ${where} has no text under 11px`, tiny.length === 0, tiny.slice(0, 6));
			const small = await underTarget(page, 44);
			check(`phone: ${where} has no control under 44×44`, small.length === 0, small.slice(0, 6));
			await contrastCheck(page, `phone: ${where}`);
		};
		await phone('account');
		const download = page.waitForEvent('download', { timeout: 15000 }).catch(() => null);
		await page.locator('#data').getByRole('button', { name: 'Download', exact: true }).click();
		check('phone: Download saves the JSON', !!(await download));
		await page.waitForSelector('#data [role=status]', { timeout: 5000 }).catch(() => {});
		const csvLinks = await page.locator('#data [role=status] button').count();
		check('phone: a CSV is offered for each list', csvLinks >= 1, { csvLinks });
		await phone('account, after a download');
		await page.getByRole('button', { name: 'Sign out everywhere' }).click();
		await page.locator('#data').getByRole('button', { name: 'Delete account' }).click();
		await sleep(300);
		await phone('account, both confirms open');
		const focused = await page.evaluate(() => document.activeElement?.textContent?.trim());
		check('phone: Keep my account takes focus', focused === 'Keep my account', { focused });
		const del = page.locator('#data button', { hasText: /^Delete account$/ });
		await page.locator('#data input').fill('someone@else.com');
		check('phone: Delete stays disabled until the email matches', await del.isDisabled());
		await page.locator('#data input').fill(` ${email.toUpperCase()} `);
		check('phone: the account email, in any case, enables Delete', await del.isEnabled());
		await shot(page, 'account-phone');
		await assertClean(log, 'phone: account');
		await context.close();
	}

	/*
	 * Lists and notes (#321, design/account.md §6), at both widths: every list
	 * against "of 2", no delete on the last one, the rename field in place;
	 * the notes index with a row a link to the name's Notes tab, its first
	 * line under the symbol at 390; and the index failing in its own half,
	 * the lists above it untouched. Notes are written only when the account
	 * has none, so a reused dev server never fills a name's hundred.
	 */
	for (const width of [1280, 390]) {
		const where = width === 390 ? 'phone' : 'desk';
		const context = await browser.newContext(
			width === 390
				? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
				: { viewport: { width: 1280, height: 860 } }
		);
		await signIn(context);
		const index = await context.request.get(`${BASE}/api/me/notes`).then((r) => r.json()).catch(() => ({}));
		if (!index.rows?.length) {
			const about = marketToday();
			for (const [symbol, text] of [
				['NVDA', 'Data center carries it\nwatch the margins #bullish'],
				['MSFT', 'A first line long enough that the row has to cut it with an ellipsis at any width at all #neutral']
			]) {
				const r = await context.request.post(`${BASE}/api/me/notes/${symbol}`, { data: { text, about } });
				check(`${where}: a note can be written for ${symbol}`, r.ok(), { status: r.status() });
			}
		}
		const page = await context.newPage();
		const log = instrument(page);
		await open(page, '/account#lists');
		await page.waitForSelector('#lists .index a', { timeout: 15000 }).catch(() => {});
		await sleep(600);

		const eyebrows = await page.locator('#lists h3').allTextContents();
		const lists = await page.locator('#lists .row').count();
		// The cap is the account's own (`entitlements.lists`, #357): two on Free,
		// ten on Plus, and ten while billing is off, when nothing is gated.
		const cap = (await (await context.request.get(`${BASE}/api/me`)).json()).entitlements?.lists;
		check(`${where}: lists eyebrow counts against the plan's cap`, eyebrows[0] === `Watchlists · ${lists} of ${cap}`, { eyebrows, lists, cap });
		check(`${where}: one list says "opens first"`, (await page.locator('#lists .row', { hasText: 'opens first' }).count()) === 1);
		const trash = await page.locator('#lists button[title="Delete list"]').count();
		check(`${where}: no delete on the last list`, lists > 1 ? trash === lists : trash === 0, { lists, trash });
		const rows = page.locator('#lists .index a');
		const n = await rows.count();
		check(`${where}: notes eyebrow counts the names`, eyebrows[1] === `Notes · ${n} ${n === 1 ? 'name' : 'names'}`, { eyebrows, n });
		const hrefs = await rows.evaluateAll((as) => as.map((a) => a.getAttribute('href')));
		check(`${where}: a notes row links to its Notes tab`, n > 0 && hrefs.every((h) => /^\/terminal\/[A-Z.]+\?tab=notes$/.test(h)), { hrefs });
		const cut = await page.locator('#lists .index a', { hasText: 'MSFT' }).locator('.line').evaluate((el) => el.scrollWidth > el.clientWidth).catch(() => null);
		check(`${where}: a long first line is cut, not wrapped`, cut === true, { cut });
		if (width === 390) {
			const under = await rows.first().evaluate((a) => {
				const s = a.querySelector('.symbol').getBoundingClientRect();
				const l = a.querySelector('.first').getBoundingClientRect();
				return l.top >= s.bottom - 1;
			});
			check('phone: a note row puts its first line under the symbol', under === true);
		}
		const across = await sideways(page);
		check(`${where}: lists and notes do not scroll sideways`, across.length === 0, across.slice(0, 6));
		const small = await underTarget(page, width === 390 ? 44 : 24);
		check(`${where}: lists and notes have no control under the target`, small.length === 0, small.slice(0, 6));
		await page.locator('#lists button[title="Rename list"]').first().click();
		await sleep(150);
		const field = page.locator('#lists input[aria-label="List name"]');
		check(`${where}: rename opens a focused field`, await field.evaluate((el) => el === document.activeElement).catch(() => false));
		const box = await field.boundingBox();
		check(`${where}: the rename field is one line high`, !!box && box.height <= 60, { box });
		const blocked = await sideways(page);
		check(`${where}: rename open does not scroll sideways`, blocked.length === 0, blocked.slice(0, 6));
		await contrastCheck(page, `${where}: lists and notes`);
		await shot(page, `account-lists-${where}`);
		await field.press('Escape');
		await assertClean(log, `${where}: lists and notes`);

		// The index failing: said in its half, with Retry; the lists stay.
		const failing = await context.newPage();
		await failing.route('**/api/me/notes', (route) =>
			route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'down', status: 500 }) })
		);
		await open(failing, '/account#lists');
		await failing.waitForSelector('#lists .row', { timeout: 15000 }).catch(() => {});
		await sleep(800);
		check(`${where}: a failed index says "Your notes did not load."`, (await failing.locator('#lists').getByText('Your notes did not load.').count()) === 1);
		check(`${where}: a failed index is never "No notes yet"`, (await failing.getByText('No notes yet').count()) === 0);
		check(`${where}: a failed index leaves the lists`, (await failing.locator('#lists .row').count()) === lists);
		check(`${where}: a failed index is not the account's failure`, (await failing.getByText('Your account did not load.').count()) === 0);
		await failing.unroute('**/api/me/notes');
		await failing.locator('#lists').getByRole('button', { name: 'Retry' }).click();
		await failing.waitForSelector('#lists .index a', { timeout: 10000 }).catch(() => {});
		check(`${where}: Retry loads the index`, (await failing.locator('#lists .index a').count()) === n);
		await context.close();
	}

	// §10: loading, then a read that failed.
	{
		const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
		await signIn(context);
		const page = await context.newPage();
		let release;
		const held = new Promise((r) => (release = r));
		await page.route('**/api/me', async (route) => {
			await held;
			await route.continue().catch(() => {});
		});
		await open(page, '/account');
		await sleep(600);
		check('loading: rows are skeletons', (await page.locator('section#profile [aria-busy="true"]').count()) === 1);
		await page.locator('a[href="#data"]').click();
		await sleep(200);
		check('loading: the navigation works at once', page.url().endsWith('/account#data'), { url: page.url() });
		release();
		await page.unroute('**/api/me');
		await sleep(800);

		const failing = await context.newPage();
		await failing.route('**/api/me', (route) =>
			route.fulfill({
				status: 500,
				contentType: 'application/json',
				body: JSON.stringify({ error: 'Something went wrong — try again', status: 500 })
			})
		);
		await open(failing, '/account');
		await sleep(1500);
		const said = await failing.getByText('Your account did not load.').count();
		check('failed read: said in every section', said === ids.length, { said });
		check('failed read: not sent to sign in', /\/account$/.test(failing.url()), { url: failing.url() });
		await failing.unroute('**/api/me');
		// The section's own Retry, not the first on the page: the shell's stale
		// banner, above the content, has a Retry of its own whenever a price
		// wave fails (as Nasdaq's CDN refusing this address does), and pressing
		// that one asked the feed again and `/api/me` never (19 December 2026).
		// Then wait for the account's answer itself, not a time.
		await Promise.all([
			failing.waitForResponse((r) => new URL(r.url()).pathname === '/api/me', { timeout: 15000 }).catch(() => {}),
			failing.locator('#profile').getByRole('button', { name: 'Retry' }).click()
		]);
		await failing.waitForSelector('#profile button', { timeout: 15000 }).catch(() => {});
		check('failed read: Retry loads the account', (await failing.getByText('Your account did not load.').count()) === 0);
		await context.close();
	}
}

/**
 * Contrast at desk width: 1440, where the right rail folds into the drawer's
 * tabs and the type is at `1`, the size #187 measured. Every drawer tab, the
 * search palette, and every view but the map (see `contrast()`); the phone and
 * tablet suites run the same check panel by panel at their own widths.
 */
async function suiteContrast(browser) {
	section('Contrast · 1440×900');

	const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	const log = instrument(page);
	await open(page, '/terminal/AAPL');
	await sleep(4000);
	await contrastCheck(page, 'desk: terminal');

	for (const tab of DRAWER_TABS) {
		const button = page.locator(`#drawer-tab-${tab}`);
		if ((await button.count()) === 0) {
			if (!chainHiddenAsAnswered(tab, log, `desk`)) check(`desk: ${tab} tab exists`, false, {});
			continue;
		}
		await button.click({ force: true });
		await sleep(2500);
		if (tab === 'earnings') {
			await page
				.waitForSelector('section[aria-label="Income statement"] :is(.sankey, .stated, [data-error])', {
					timeout: 30000
				})
				.catch(() => {});
		}
		await contrastCheck(page, `desk: ${tab}`);
		await shot(page, `contrast-${tab}`);
	}

	await page.locator('button[aria-label="Search"]').click();
	await sleep(800);
	await contrastCheck(page, 'desk: search');
	await searchGlass(page, 'desk');
	await page.getByRole('combobox', { name: /^Search/ }).fill('spy');
	await sleep(2500);
	await contrastCheck(page, 'desk: search with a query');
	const tall = await page.getByRole('dialog', { name: 'Search' }).evaluate((el) => {
		const rows = el.querySelector('.results');
		return { panel: Math.round(el.getBoundingClientRect().height), overflow: rows.scrollHeight - rows.clientHeight };
	});
	// As tall as its results: it only reaches its cap when they overflow it.
	check('desk: the search panel is as tall as its results', tall.panel < 704 || tall.overflow > 0, tall);
	await page.keyboard.press('Escape');

	/* Reduced transparency (#248): the panel is the opaque raised surface. */
	{
		const view = await browser.newPage({ viewport: { width: 1440, height: 900 } });
		const cdp = await view.context().newCDPSession(view);
		await cdp.send('Emulation.setEmulatedMedia', {
			features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }]
		});
		await open(view, '/terminal/AAPL');
		await sleep(2500);
		await view.locator('button[aria-label="Search"]').click();
		await sleep(800);
		await searchGlass(view, 'desk: reduced transparency', { opaque: true });
		await contrastCheck(view, 'desk: search, reduced transparency');
		await shot(view, 'desk-search-reduced-transparency');
		await view.close();
	}

	await assertClean(log, 'contrast: terminal');
	await page.close();

	for (const [name, path] of [
		['map', '/map'],
		['screener', '/screener'],
		['macro', '/macro'],
		['politicians', '/politicians'],
		['politician', '/politicians/P000197'],
		['signin', '/signin'],
		['signup', '/signup'],
		['reset', '/reset'],
		['action', '/account/action?mode=verifyAndChangeEmail'],
		// The shared note components (#315), every state, on the dev-only
		// fixture page — what the Notes tab and the chart draw them from.
		['notes-components', '/dev/notes'],
		// The Plus lock UI (#359): the chip, the dot, the locked tile and the
		// lock card in its three button states, on its dev-only page.
		['plus-components', '/dev/plus'],
		// The plans page (#363), at desk width.
		['plans', '/plus']
	]) {
		const view = await browser.newPage({ viewport: { width: 1440, height: 900 } });
		const viewLog = instrument(view);
		await open(view, path);
		await sleep(3500);
		await contrastCheck(view, `desk: ${name}`);
		await assertClean(viewLog, `contrast: ${name}`);
		await shot(view, `contrast-${name}`);
		await view.close();
	}
}

/**
 * The top bar from 768 to 1920 (#203): lockup, the five views, the index-fund
 * strip, the session, search and the account, on one row at every width the
 * desk and the tablet are drawn at, signed out and signed in.
 *
 * The strip's figures are the price store's, which an outage can leave empty
 * (Nasdaq's batch quote answered "Error while calling vendor" from 14 November
 * 2026), so `/api/snapshots` is answered here with fixed rows — the same for
 * the bar and the rail, which is the point of the 1660 check: both draw the
 * one `live` state, and a second read in either would show up as a mismatch
 * against a fixture the other never saw. A second pass widens every move to
 * two digits so the strip has to drop funds as the window narrows, and checks
 * that the count shown never grows as it does. A third holds the answer back
 * to see a skeleton per fund, and a fourth leaves IWM's move out to see it
 * drawn without one rather than as 0.00%.
 */
const BAR_WIDTHS = [1920, 1660, 1440, 1280, 1024, 820, 768];

function barFixture(wide = false, at = Date.now()) {
	const row = (symbol, px, pct) => ({ symbol, px, pct, prevClose: px / (1 + pct / 100), source: 'nasdaq', at, tier: 'fast' });
	return {
		SPY: row('SPY', 671.93, wide ? -10.65 : -0.65),
		QQQ: row('QQQ', 608.4, wide ? -11.52 : -1.52),
		DIA: row('DIA', 471.12, wide ? -10.04 : -0.04),
		IWM: row('IWM', 238.05, wide ? 10.56 : 0.56),
		AAPL: row('AAPL', 272.41, -0.2)
	};
}

async function answerSnapshots(target, rows, { hold = 0 } = {}) {
	await target.route('**/api/snapshots**', async (r) => {
		const asked = (new URL(r.request().url()).searchParams.get('symbols') ?? '').split(',');
		if (hold) await sleep(hold);
		await r
			.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(asked.map((sym) => rows[sym]).filter(Boolean))
			})
			.catch(() => {});
	});
	await target.route('**/api/stream**', async (r) => {
		if (hold) await sleep(hold);
		await r
			.fulfill({
				status: 200,
				contentType: 'text/event-stream',
				body: 'retry: 600000\n: ping\n\n'
			})
			.catch(() => {});
	});
}

async function suiteTopBar(browser) {
	section('Top bar · 768 to 1920');

	for (const signed of ['signed out', 'signed in']) {
		const context = await browser.newContext();
		if (signed === 'signed in') {
			const email = 'check-ui@example.com';
			const password = 'check-ui-password-1';
			const r = await context.request.post(`${BASE}/api/auth/signin`, { data: { email, password, remember: false } });
			if (!r.ok()) {
				await context.request.post(`${BASE}/api/auth/signup`, {
					data: { fullName: 'Check UI', email, password, remember: false }
				});
			}
		}
		await answerSnapshots(context, barFixture());
		const page = await context.newPage();
		const log = instrument(page);
		await page.setViewportSize({ width: 1920, height: 900 });
		await open(page, '/terminal/AAPL');
		await page.waitForSelector(signed === 'signed in' ? '.avatar.named' : '.signin', { timeout: 15000 }).catch(() => {});
		await sleep(2500);

		for (const width of BAR_WIDTHS) {
			await page.setViewportSize({ width, height: 900 });
			await sleep(500);
			await topBarFits(page, `${width} ${signed}`);

			const account = await page.evaluate(() => ({
				signin: document.querySelectorAll('.topbar .signin').length,
				named: document.querySelectorAll('.topbar .avatar.named').length
			}));
			check(
				`${width} ${signed}: the account control is ${signed === 'signed in' ? 'the initials' : '"Sign in"'}`,
				signed === 'signed in' ? account.named === 1 : account.signin === 1,
				account
			);

			if (width === 1660) {
				const strip = await page.evaluate(() =>
					[...document.querySelectorAll('.topbar .strip .cycle:not(.clone) .fund')].map(
						(f) => `${f.querySelector('.symbol').textContent.trim()} ${f.querySelector('.move')?.textContent.trim()}`
					)
				);
				check(
					`1660 ${signed}: the strip draws all four index funds`,
					strip.length === 4 && strip.every((t) => /%$/.test(t)),
					strip
				);
			}
			if ([1920, 1660, 1440, 1280, 1024].includes(width)) await shot(page, `topbar-${width}-${signed.replace(' ', '-')}`);
		}

		// The walk crosses 1280 twice, where the watchlist rail turns into an
		// overlay and back, so each of the account's rows (nine once the
		// interactions suite has added KO) can ask for its read more than once.
		await assertClean(log, `top bar ${signed}`, { maxPerEndpoint: 24 });
		await page.close();
		await context.close();
	}

	/*
	 * Signed in, the rail queues a Signal Read for each of the browser's
	 * defaults until `/api/me` answers, held while the open name's band loads.
	 * An account whose list answers empty withdraws every waiting row under
	 * the queue's armed timer, which then fired on an empty queue and threw
	 * "Cannot read properties of undefined (reading 'key')" — the flake of
	 * "top bar signed in: no uncaught page errors" (19 December 2026). Made
	 * certain here: KO's bars never answer, and `/api/me` answers late, empty.
	 */
	{
		const context = await browser.newContext({ viewport: { width: 1920, height: 900 } });
		const email = 'check-ui@example.com';
		const password = 'check-ui-password-1';
		const r = await context.request.post(`${BASE}/api/auth/signin`, { data: { email, password, remember: false } });
		if (!r.ok()) {
			await context.request.post(`${BASE}/api/auth/signup`, {
				data: { fullName: 'Check UI', email, password, remember: false }
			});
		}
		const page = await context.newPage();
		const errors = [];
		page.on('pageerror', (e) => errors.push(String(e.message ?? e)));
		await page.route('**/api/bars/KO**', () => {});
		await page.route('**/api/me', async (route) => {
			await sleep(2500);
			const res = await route.fetch().catch(() => null);
			if (!res) return;
			const body = await res.json();
			for (const list of body.lists ?? []) if (Array.isArray(list.symbols)) list.symbols = [];
			await route.fulfill({ response: res, json: body }).catch(() => {});
		});
		const answered = page.waitForResponse((res) => new URL(res.url()).pathname === '/api/me', { timeout: 15000 }).catch(() => {});
		await open(page, '/terminal/KO');
		await answered;
		await sleep(1500);
		check('signed in, an empty list landing under a held read queue throws nothing', errors.length === 0, errors.slice(0, 3));
		await context.close();
	}

	// Wide moves: narrowing 1920 to 1024 keeps the market tape stationary on
	// wide desktops and switches cleanly to the Nasdaq marquee once narrower
	// than the track (#525).
	{
		const context = await browser.newContext();
		await answerSnapshots(context, barFixture(true));
		const page = await context.newPage();
		await page.setViewportSize({ width: 1920, height: 900 });
		await open(page, '/macro');
		await sleep(2500);
		const states = [];
		const widths = [];
		for (let width = 1920; width >= 1040; width -= 40) widths.push(width);
		widths.push(1024);
		for (const width of widths) {
			await page.setViewportSize({ width, height: 900 });
			await sleep(250);
			const strip = await topBarFits(page, `${width} wide moves`);
			states.push([width, !!strip.bar?.scrolling]);
		}
		check(
			'narrowing 1920 to 1024, market tape is stationary at 1920/1440 and scrolls cleanly at 1024',
			states.find(([w]) => w === 1920)?.[1] === false &&
				states.find(([w]) => w === 1440)?.[1] === false &&
				states.at(-1)?.[1] === true,
			states
		);
		await page.close();
		await context.close();
	}

	// Pending: a skeleton per fund, and no figure.
	{
		const context = await browser.newContext();
		await answerSnapshots(context, barFixture(), { hold: 8000 });
		const page = await context.newPage();
		await page.setViewportSize({ width: 1660, height: 900 });
		await open(page, '/macro');
		await page.waitForSelector('.topbar .strip', { timeout: 15000 }).catch(() => {});
		await sleep(800);
		const pending = await page.evaluate(() =>
			[...document.querySelectorAll('.topbar .strip .cycle:not(.clone) .fund')].map((f) => ({
				skeleton: f.querySelectorAll('.move .skeleton, .move [class*="skeleton"]').length > 0,
				text: f.textContent.trim()
			}))
		);
		check(
			'pending: a skeleton per fund, and no figure',
			pending.length === 4 && pending.every((f) => f.skeleton && !/\d/.test(f.text)),
			pending
		);
		await page.close();
		await context.close();
	}

	// A fund with no move: drawn without one, never 0.00%.
	{
		const rows = barFixture();
		rows.IWM = { ...rows.IWM, pct: undefined, prevClose: undefined };
		const context = await browser.newContext();
		await answerSnapshots(context, rows);
		const page = await context.newPage();
		await page.setViewportSize({ width: 1920, height: 900 });
		await open(page, '/macro');
		await sleep(2500);
		const iwm = await page.evaluate(
			() =>
				[...document.querySelectorAll('.topbar .strip .cycle:not(.clone) .fund')]
					.find((f) => f.textContent.includes('IWM'))
					?.textContent.trim() ?? ''
		);
		check('a fund with no move is drawn without one, never 0.00%', /^IWM/.test(iwm) && !/\d/.test(iwm.slice(3)), { iwm });
		await page.close();
		await context.close();
	}
}

/* ---- Run --------------------------------------------------------------- */

/**
 * Rail & inspector ownership (#204, #484, #485, #523, #524): WatchlistRail
 * holds strictly the Watchlist and MarketMovers at every breakpoint (no
 * IndexFundsBlock, AgainstMarketBlock, or RatesBlock), SignalInspector is a
 * pure tabless Signal Read pane from 1024 up (`296px` at 1024–1279, `320px`
 * from 1280 up), and Notes + Share live permanently in QuoteHeader. A list of
 * twenty scrolls cleanly as one scroller, and the open name's row, fifteenth,
 * is reached by Tab.
 */
async function suiteRailContext(browser) {
	section('Rail & inspector ownership · pure SignalInspector from 1024, Watchlist + Movers only');
	const BLOCKS = ['.index-funds', '.against-market', '.rates-block'];
	const order = (page) =>
		page.evaluate((blocks) => {
			const rail = document.querySelector('aside.rail');
			if (!rail) return null;
			const kids = [...rail.children].map((el) =>
				el.matches('.list') ? 'list' : el.matches('.movers') ? 'movers' : blocks.find((b) => el.matches(b)) ?? '?'
			);
			return kids.join(' ');
		}, BLOCKS);

	for (const width of [1024, 1280, 1440, 1600, 1920]) {
		const page = await browser.newPage({ viewport: { width, height: 900 } });
		await open(page, '/terminal/AAPL');
		const inspector = page.locator('aside.inspector');
		await inspector.first().waitFor({ timeout: 45000 });
		await sleep(1500);
		const wantW = width < 1280 ? 296 : 320;
		const inspW = await inspector.first().evaluate((el) => Math.round(el.getBoundingClientRect().width));
		check(`${width}px: SignalInspector is docked on the right at ${wantW}px`, (await inspector.count()) === 1 && inspW === wantW, { inspW, wantW });
		const marketTabs = await inspector.locator('[role="tablist"], #inspector-tab-market').count();
		const inInspector = await Promise.all(BLOCKS.map((b) => inspector.locator(b).count()));
		check(`${width}px: SignalInspector is pure Signal Read with no Market tab`, marketTabs === 0 && inInspector.every((n) => n === 0), {
			marketTabs,
			inInspector
		});
		const actions = await page.evaluate(() => ({
			quoteNotes: document.querySelectorAll('header.quote button[aria-label^="Notes on"]').length,
			quoteShare: document.querySelectorAll('header.quote button[aria-haspopup="dialog"][aria-label^="Share"]').length,
			inspectorActions: document.querySelectorAll('aside.inspector button[aria-label^="Notes on"], aside.inspector button[aria-haspopup="dialog"][aria-label^="Share"]').length
		}));
		check(
			`${width}px: Notes and Share live in QuoteHeader, not SignalInspector`,
			actions.quoteNotes === 1 && actions.quoteShare === 1 && actions.inspectorActions === 0,
			actions
		);

		if (width < 1280) {
			// 1024–1279: Watchlist is an overlay (list + movers only) and inspector is collapsible.
			await page.locator('button[aria-label="Open watchlist"]').first().click();
			await page.locator('aside.rail .list').first().waitFor({ timeout: 15000 });
			await sleep(300);
			const left = await order(page);
			check(`${width}px: the watchlist overlay holds the list and the movers only`, left === 'list movers', { left });
			await page.locator('button[aria-label="Close watchlist"]').first().click();
			await sleep(250);
			await page.locator('button[aria-label="Hide signal inspector"]').first().click();
			await sleep(250);
			check(`${width}px: SignalInspector collapses via TopBar toggle`, (await inspector.count()) === 0);
			await page.locator('button[aria-label="Show signal inspector"]').first().click();
			await sleep(250);
			check(`${width}px: SignalInspector restores via TopBar toggle`, (await inspector.count()) === 1);
		} else {
			await page.locator('aside.rail .list').first().waitFor({ timeout: 45000 });
			const left = await order(page);
			check(`${width}px: the watchlist rail holds the list and the movers only`, left === 'list movers', { left });
			const meters = await page.locator('aside.rail .row-meter, aside.rail .meter, aside.rail svg.mini').count();
			check(`${width}px: the watchlist rail renders no mini signal meters`, meters === 0, { meters });
		}
		await shot(page, `rail-context-${width}`);
		await page.close();
	}

	/* Twenty names, the open one fifteenth: docked at 1440 and overlay at 820 (list + movers in one scroller). */
	const twenty = ['NVDA', 'MSFT', 'TSLA', 'AMD', 'JPM', 'XOM', 'SPY', 'GOOGL', 'AMZN', 'META', 'AVGO', 'KO', 'COST', 'WMT', 'AAPL', 'NFLX', 'LLY', 'V', 'MA', 'BRK.B'];
	const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	await ctx.addInitScript((l) => {
		try {
			localStorage.setItem('meridian:watchlist', JSON.stringify(l));
		} catch {
			/* a private window */
		}
	}, twenty);
	const page = await ctx.newPage();
	await open(page, '/terminal/AAPL');
	await page.locator('aside.rail .rows .row').nth(19).waitFor({ timeout: 45000 });
	const geo = await page.evaluate(() => {
		const rail = document.querySelector('aside.rail');
		const rows = rail.querySelectorAll('.rows .row');
		const movers = rail.querySelector('.movers');
		return {
			rows: rows.length,
			scrolls: rail.scrollHeight > rail.clientHeight + 1,
			overflowY: getComputedStyle(rail).overflowY,
			below: movers ? movers.getBoundingClientRect().top >= rows[rows.length - 1].getBoundingClientRect().bottom : false,
			nested: [...rail.querySelectorAll('*')].filter((el) => {
				const o = getComputedStyle(el).overflowY;
				return (o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1;
			}).length
		};
	});
	check('twenty names at 1440: the rail is one scroller with movers below the list', geo.rows === 20 && geo.scrolls && geo.below && geo.nested === 0, geo);

	// Tab from the list's first row until the open name's row holds focus.
	await page.locator('aside.rail .rows .row button.hit').first().focus();
	let reached = false;
	for (let i = 0; i < 60 && !reached; i++) {
		reached = await page.evaluate(() => document.activeElement?.getAttribute('aria-current') === 'true');
		if (!reached) await page.keyboard.press('Tab');
	}
	const seen = await page.evaluate(() => {
		const el = document.activeElement;
		const rail = document.querySelector('aside.rail');
		if (!el || !rail) return false;
		const a = el.getBoundingClientRect();
		const r = rail.getBoundingClientRect();
		return a.top >= r.top - 1 && a.bottom <= r.bottom + 1;
	});
	check('twenty names: the open name\'s row is reached by Tab and scrolled into view', reached && seen, { reached, seen });
	await page.evaluate(() => document.querySelector('aside.rail')?.scrollTo(0, 1e6));
	await shot(page, 'rail-context-twenty');

	// At 820 (below 1024), the overlay holds the 20-name list with movers below it in one scroller.
	await page.setViewportSize({ width: 820, height: 900 });
	await sleep(400);
	await page.locator('button[aria-label="Open watchlist"]').first().click();
	await page.locator('aside.rail .rows .row').nth(19).waitFor({ timeout: 15000 });
	await sleep(300);
	const overlayGeo = await page.evaluate(() => {
		const rail = document.querySelector('aside.rail');
		const rows = rail.querySelectorAll('.rows .row');
		const movers = rail.querySelector('.movers');
		return {
			rows: rows.length,
			scrolls: rail.scrollHeight > rail.clientHeight + 1,
			below: movers ? movers.getBoundingClientRect().top >= rows[rows.length - 1].getBoundingClientRect().bottom : false,
			nested: [...rail.querySelectorAll('*')].filter((el) => {
				const o = getComputedStyle(el).overflowY;
				return (o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1;
			}).length
		};
	});
	check(
		'twenty names at 820: the overlay rail is one scroller with movers below the list',
		overlayGeo.rows === 20 && overlayGeo.scrolls && overlayGeo.below && overlayGeo.nested === 0,
		overlayGeo
	);
	await ctx.close();

	/* Below 1024 the overlay holds strictly Watchlist + MarketMovers, with no inspector. */
	for (const [width, height] of [
		[820, 1180],
		[768, 1024]
	]) {
		const narrow = await browser.newPage({ viewport: { width, height } });
		await open(narrow, '/terminal/AAPL');
		await narrow.locator('button[aria-controls], button[aria-expanded]').first().waitFor({ timeout: 45000 });
		check(`${width}px: there is no SignalInspector`, (await narrow.locator('aside.inspector').count()) === 0);
		const actions = await narrow.evaluate(() => ({
			quoteNotes: document.querySelectorAll('header.quote button[aria-label^="Notes on"]').length,
			quoteShare: document.querySelectorAll('header.quote button[aria-haspopup="dialog"][aria-label^="Share"]').length,
			readActions: document.querySelectorAll('section.read button[aria-label^="Notes on"], section.read button[aria-haspopup="dialog"][aria-label^="Share"]').length
		}));
		check(
			`${width}px: Notes and Share live in QuoteHeader, not TheRead`,
			actions.quoteNotes === 1 && actions.quoteShare === 1 && actions.readActions === 0,
			actions
		);
		const toggle = narrow.locator('button[aria-label*="atchlist"]').first();
		if (await toggle.count()) {
			await toggle.click();
			await sleep(800);
			const left = await order(narrow);
			check(`${width}px: the overlay holds the watchlist and the movers only`, left === 'list movers', { left });
			await shot(narrow, `rail-context-overlay-${width}`);
		} else {
			check(`${width}px: the watchlist toggle is present`, false, 'no toggle');
		}
		await narrow.close();
	}
}

/**
 * The option chain (#244): one expiry row, no green or red, quotes first on a
 * phone.
 *
 * - At 1440, 1024 and 768 the expiry control is one row — every chip and the
 *   "N later" button on one line — and the chosen expiry is drawn in it, also
 *   after choosing one from the menu, which is driven by the keyboard alone.
 * - Nothing in the tab is green or red: every drawn colour is read and any
 *   saturated one in the gain or loss hues fails, at 1440 and at 390.
 * - At 390 each of the three views (Quotes, Last, Volume and OI) is five
 *   columns that do not scroll sideways, and holds the floor, contrast and
 *   44px targets; at 1440, the floor, contrast and 24px targets.
 * - A name with no listed options still says so.
 */
async function chainColours(page) {
	return page.evaluate(() => {
		const parse = (c) => {
			const m = c.match(/rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/);
			if (!m) return null;
			const [r, g, b] = [m[1], m[2], m[3]].map((v) => Number(v) / 255);
			const a = m[4] === undefined ? 1 : Number(m[4]);
			const max = Math.max(r, g, b);
			const min = Math.min(r, g, b);
			const l = (max + min) / 2;
			const d = max - min;
			if (a < 0.05 || d < 0.08) return null;
			const sat = d / (1 - Math.abs(2 * l - 1));
			let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
			h = (h * 60 + 360) % 360;
			return { h: Math.round(h), sat };
		};
		const out = [];
		const panel = document.querySelector('#drawer-panel');
		for (const el of panel ? [panel, ...panel.querySelectorAll('*')] : []) {
			if (!el.checkVisibility({ visibilityProperty: true })) continue;
			const cs = getComputedStyle(el);
			const colours = [cs.color, cs.backgroundColor, cs.borderTopColor, cs.fill, cs.stroke];
			for (const c of colours) {
				const hsl = parse(c ?? '');
				if (!hsl || hsl.sat < 0.25) continue;
				// Green 75–170°, red 330–30°; the accent's cyan is 187°.
				const green = hsl.h >= 75 && hsl.h <= 170;
				const red = hsl.h >= 330 || hsl.h <= 30;
				if (green || red) out.push({ el: `${el.tagName.toLowerCase()}.${String(el.className).replace(/svelte-\w+/g, '').trim()}`, c });
			}
		}
		return out;
	});
}

async function suiteChain(browser) {
	section('Option chain · one expiry row, no green or red, quotes first on a phone');

	/*
	 * Opens AAPL's chain and asserts the answer the route gave: rows on a 200,
	 * the error panel on a 502 (upstream refusing this address). True when there
	 * are rows to run the layout checks below on; a refused run says so in a
	 * note and does not wait out a timeout for rows that cannot come.
	 */
	const openChain = async (page, log, where, min) => {
		await open(page, '/terminal/AAPL');
		await sleep(2500);
		if ((await page.locator('#drawer-tab-chain').count()) === 0) {
			const status = log.chain.at(-1);
			check(`${where}: the chain tab is absent only when /api/chain failed`, status !== undefined && status !== 200, { status });
			return false;
		}
		await openTab(page, 'chain');
		const rows = await chainAsAnswered(page, log, where, min);
		await sleep(800);
		return rows;
	};

	const oneRow = (page) =>
		page.evaluate(() => {
			const row = document.querySelector('#drawer-panel .desk');
			if (!row) return { ok: false, why: 'no expiry row' };
			const parts = [...row.querySelectorAll(':scope > .chips > button, :scope > .more > .menu-button, :scope > .title')];
			const tops = parts.map((el) => Math.round(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2));
			const chips = row.querySelector('.chips').getBoundingClientRect();
			const chosen = row.querySelector('.chips > button[aria-pressed="true"]');
			const c = chosen?.getBoundingClientRect();
			return {
				ok: true,
				lines: new Set(tops).size,
				spread: Math.max(...tops) - Math.min(...tops),
				chips: parts.length - 1,
				chosen: chosen?.textContent.trim(),
				chosenShown: !!c && c.left >= chips.left - 1 && c.right <= chips.right + 1,
				menu: !!row.querySelector('.menu-button')
			};
		});

	for (const width of [1440, 1024, 768]) {
		const page = await browser.newPage({ viewport: { width, height: 900 } });
		const log = instrument(page);
		if (!(await openChain(page, log, `chain at ${width}`, width < 1024 ? 44 : 24))) {
			await assertClean(log, `chain at ${width}`);
			await page.close();
			continue;
		}

		const r = await oneRow(page);
		check(`${width}: the expiry control is one row`, r.ok && r.spread <= 2, r);
		check(`${width}: the chosen expiry is drawn in it`, r.ok && r.chosenShown, r);

		if (r.menu) {
			// The menu, by keyboard alone: open, move, choose.
			await page.locator('#drawer-panel .desk button.menu-button').focus();
			await page.keyboard.press('Enter');
			await sleep(200);
			const focused = await page.evaluate(() => document.activeElement?.getAttribute('role'));
			check(`${width}: Enter opens the later expiries with focus in them`, focused === 'menuitemradio', { focused });
			await page.keyboard.press('End');
			const target = await page.evaluate(() => document.activeElement?.textContent.trim().split(/[\s,]+/).slice(0, 2).join(' '));
			await page.keyboard.press('Enter');
			await page.waitForFunction(
				(label) =>
					document.querySelector('#drawer-panel .desk .chips > button[aria-pressed="true"]')?.textContent.trim().startsWith(label),
				target,
				{ timeout: 20000 }
			).catch(() => {});
			await sleep(1500);
			const after = await oneRow(page);
			const back = await page.evaluate(() => document.activeElement?.classList.contains('menu-button'));
			check(`${width}: choosing ${target} from the menu draws it in the row`, after.ok && after.chosenShown && after.chosen?.startsWith(target), after);
			check(`${width}: …and the row is still one line`, after.ok && after.spread <= 2, after);
			check(`${width}: focus returns to the menu button`, back === true, {});
		} else {
			check(`${width}: the expiry row has a menu for the later expiries`, false, r);
		}

		if (width === 1440) {
			const hues = await chainColours(page);
			check('1440: nothing in the chain is green or red', hues.length === 0, hues.slice(0, 6));
			const small = await underFloor(page);
			check('1440: the chain has no text under 11px', small.length === 0, small.slice(0, 6));
			await contrastCheck(page, '1440: the chain');
			const tiny = await underTarget(page, 24);
			check('1440: every control in the chain is 24px or more', tiny.length === 0, tiny.slice(0, 6));
			await shot(page, 'chain-1440');
		}
		await assertClean(log, `chain at ${width}`);
		await page.close();
	}

	// A phone: three views, five columns each, nothing sideways.
	const page = await browser.newPage({
		viewport: { width: 390, height: 844 },
		isMobile: true,
		hasTouch: true,
		deviceScaleFactor: 2
	});
	const log = instrument(page);
	const rows = await openChain(page, log, 'chain at 390', 44);

	if (rows) {
		const hues = await chainColours(page);
		check('390: nothing in the chain is green or red', hues.length === 0, hues.slice(0, 6));
		const track = await page.evaluate(() => {
			const t = document.querySelector('#drawer-panel .phone .track');
			const chip = t?.querySelector('button');
			return { sideways: t?.hasAttribute('data-sideways'), height: chip ? Math.round(chip.getBoundingClientRect().height) : 0 };
		});
		check('390: the expiry chips are one deliberate sideways row of 44px chips', track.sideways && track.height >= 44, track);

		for (const name of ['Quotes', 'Last', 'Volume and OI']) {
			await page.locator('#drawer-panel .views button', { hasText: name }).click();
			await sleep(400);
			const grid = await page.evaluate(() => {
				const wrap = document.querySelector('#drawer-panel .grid-wrap');
				const heads = [...wrap.querySelectorAll('.head > *')].filter((el) => el.checkVisibility()).map((el) => el.textContent.trim());
				return { over: wrap.scrollWidth - wrap.clientWidth, heads };
			});
			check(`390 ${name}: five columns that do not scroll sideways`, grid.over <= 1 && grid.heads.length === 5, grid);
			const across = await sideways(page);
			check(`390 ${name}: nothing else scrolls sideways`, across.length === 0, across.slice(0, 6));
			const small = await underFloor(page);
			check(`390 ${name}: no text under 11px`, small.length === 0, small.slice(0, 6));
			await contrastCheck(page, `390 ${name}`);
			const tiny = await underTarget(page, 44);
			check(`390 ${name}: every control is 44px or more`, tiny.length === 0, tiny.slice(0, 6));
			const gap = await chainHeadGap(page);
			check(`390 ${name}: every pair of heads keeps a gap`, gap.heads === 5 && gap.min >= 4, gap);
			await shot(page, `chain-390-${name.split(' ')[0].toLowerCase()}`);
		}
	}
	await assertClean(log, 'chain at 390');
	await page.close();

	// No listed options: the route's 404, settled empty. No tab either.
	const none = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	await none.route('**/api/chain/**', (r) =>
		r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'No listed options', source: 'nasdaq/chain', status: 404 }) })
	);
	await open(none, '/terminal/AAPL');
	await none.locator('#drawer-tab-overview').waitFor({ timeout: 20000 });
	await sleep(2500);
	// Settled with no chain is hidden like a failure (owner, 25 November 2026).
	const noneTabs = await none.locator('[role="tablist"][aria-label="Drawer panels"] [role="tab"]').count();
	check(
		'a name with no listed options has no Option Chain tab',
		(await none.locator('#drawer-tab-chain').count()) === 0 && noneTabs === DRAWER_TABS.length - 1,
		{ noneTabs }
	);
	await none.close();

	/*
	 * A failed chain, on every run: the route's 502, in the shape
	 * `respond.failed` sends, at a desk and a phone. The nearest-expiry read
	 * failing takes the tab out of the bar (`domain/drawerTabs.ts`), so there
	 * is no panel to open: the bar is the other five tabs, one in the tab
	 * order, and the arrows cycle those alone. A 502 with the documented body
	 * is an outage the instrument notes, not a failed request.
	 */
	for (const width of [1440, 390]) {
		const refused = await browser.newPage({
			viewport: { width, height: width > 400 ? 900 : 844 },
			...(width > 400 ? {} : { isMobile: true, hasTouch: true })
		});
		const refusedLog = instrument(refused);
		await refused.route('**/api/chain/**', (r) =>
			r.fulfill({
				status: 502,
				contentType: 'application/json',
				body: JSON.stringify({ error: 'nasdaq/chain 403: CDN block page', source: 'nasdaq/chain', status: 403 })
			})
		);
		await open(refused, '/terminal/AAPL');
		await refused.locator('#drawer-tab-overview').waitFor({ timeout: 20000 });
		await sleep(2500);
		const tabs = await refused
			.locator('[role="tablist"][aria-label="Drawer panels"] [role="tab"]')
			.evaluateAll((els) => els.map((e) => ({ id: e.id, tabindex: e.tabIndex })));
		check(`failed at ${width}: the Option Chain tab is not in the bar`, !tabs.some((t) => t.id === 'drawer-tab-chain'), tabs);
		check(`failed at ${width}: the other five tabs are`, tabs.length === DRAWER_TABS.length - 1, tabs);
		check(`failed at ${width}: exactly one tab is in the tab order`, tabs.filter((t) => t.tabindex === 0).length === 1, tabs);
		await refused.locator('#drawer-tab-overview').focus();
		const seen = [];
		for (let i = 0; i < tabs.length; i += 1) {
			await refused.keyboard.press('ArrowRight');
			seen.push(await refused.evaluate(() => document.activeElement?.id));
		}
		check(
			`failed at ${width}: ArrowRight cycles the visible tabs and wraps`,
			seen.length === tabs.length && new Set(seen).size === tabs.length && seen.at(-1) === 'drawer-tab-overview',
			seen
		);
		await assertClean(refusedLog, `failed at ${width}`);
		await refused.close();
	}
}

/* ---- Share cards at feed size (#290) ---------------------------------- */

/**
 * The card type floor, read out of `domain/shareCard.ts` rather than restated,
 * for the reason `DRAWER_TABS` is: a second copy is the one that drifts.
 */
const CARD_TYPE_MIN = (() => {
	const source = readFileSync(join(ROOT_DIR, 'src/lib/domain/shareCard.ts'), 'utf8');
	const n = Number(source.match(/export const CARD_TYPE_MIN = (\d+(?:\.\d+)?);/)?.[1]);
	if (!n) throw new Error('CARD_TYPE_MIN not found in src/lib/domain/shareCard.ts');
	return n;
})();

/**
 * Every share card, and how to open it. A new card is one entry.
 *
 * - `path` — the page that has the card's Share button.
 * - `open(page)` — presses it; the suite then waits for the dialog's card.
 * - `exclude` — selectors, inside the card, for text the floor does not
 *   cover: only the map's tile labels and its sector strip (#290, #293).
 * - `expectFail` — the issue that brings the card to the floor. The card is
 *   still measured and its small text listed, but it does not fail the run;
 *   once it passes, the suite fails until the mark is removed, so a card
 *   that reaches the floor is held there.
 */
const SHARE_CARDS = [
	{
		name: 'company',
		path: '/terminal/AAPL',
		open: (page) => page.locator('header.quote button[aria-haspopup="dialog"][aria-label^="Share"]').click()
	},
	{
		// The same card on the toolbar's 1D: the session, under "Today" (2026-11-23).
		name: 'company-1d',
		path: '/terminal/AAPL',
		open: async (page) => {
			await page.locator('button', { hasText: /^1D$/ }).first().click();
			await page.locator('header.quote button[aria-haspopup="dialog"][aria-label^="Share"]').click();
		}
	},
	{
		name: 'flow',
		path: '/terminal/AAPL',
		open: async (page) => {
			await openTab(page, 'earnings');
			const button = page.locator('button[aria-haspopup="dialog"][aria-label$="earnings"]');
			await page
				.waitForFunction(
					() => {
						const b = document.querySelector('button[aria-haspopup="dialog"][aria-label$="earnings"]');
						return b && b.getAttribute('aria-disabled') !== 'true';
					},
					null,
					{ timeout: 45000 }
				)
				.catch(() => {});
			await button.click();
		}
	},
	{
		name: 'map',
		path: '/map',
		open: (page) => page.locator('button[aria-haspopup="dialog"][aria-label^="Share"]').click(),
		exclude: ['text.tile-label', 'text.strip']
	},
	{
		name: 'signals',
		path: '/terminal/AAPL/signals',
		open: async (page) => {
			const button = page.locator('button[aria-haspopup="dialog"][aria-label$="signals"]');
			await page
				.waitForFunction(() => document.querySelector('button[aria-haspopup="dialog"][aria-label$="signals"]')?.disabled === false, null, {
					timeout: 45000
				})
				.catch(() => {});
			await button.click();
		}
	}
];

/**
 * Every visible text in the open share card under `min` card pixels.
 *
 * Every run of text is measured at the element that sets it — a `<tspan>`
 * with its own size is that size, not its `<text>`'s. Measured in the card's own units — its 1600 × 900 viewBox — not the
 * preview's: a text's computed size times the scale from its own user space
 * to the card's (the ratio of the two screen CTMs), so a `<g transform=
 * scale()>` inside a card counts, and the panel's preview scale does not.
 */
async function cardUnderFloor(page, min, exclude = []) {
	return page.evaluate(
		({ min, exclude }) => {
			const svg = document.querySelector('[role="dialog"] svg[data-share-card]');
			if (!svg) return { missing: true, small: [], count: 0 };
			const root = svg.getScreenCTM();
			const unit = Math.hypot(root.a, root.b);
			const small = [];
			let count = 0;
			// Each run of text at the element that sets it: a `<tspan>` carries its own size.
			const walker = document.createTreeWalker(svg, NodeFilter.SHOW_TEXT);
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				const text = node.textContent.trim();
				const t = node.parentElement;
				if (!text || !t || !t.closest('text')) continue;
				if (exclude.some((sel) => t.closest(sel))) continue;
				const cs = getComputedStyle(t);
				if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
				count += 1;
				const m = t.getScreenCTM() ?? t.closest('text').getScreenCTM();
				const px = (parseFloat(cs.fontSize) * Math.hypot(m.a, m.b)) / unit;
				if (px < min - 0.01) small.push({ text: text.slice(0, 32), px: Math.round(px * 100) / 100 });
			}
			return { missing: false, small, count };
		},
		{ min, exclude }
	);
}

async function suiteShareCards(browser) {
	section(`share cards: no text under ${CARD_TYPE_MIN}px of the 1600 × 900 card (#290)`);
	for (const card of SHARE_CARDS) {
		const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
		const page = await ctx.newPage();
		const log = instrument(page);
		const where = `share card: ${card.name}`;
		await open(page, card.path);
		await page.waitForSelector('button[aria-haspopup="dialog"][aria-label^="Share"]', { timeout: 45000 }).catch(() => {});
		await card.open(page).catch(() => {});
		await page.waitForSelector('[role="dialog"] svg[data-share-card]', { timeout: 20000 }).catch(() => {});
		// The card lays out again once its faces land and its reads settle.
		await sleep(2500);
		const r = await cardUnderFloor(page, CARD_TYPE_MIN, card.exclude);
		check(`${where} opens`, !r.missing, {});
		if (!r.missing) {
			const label = `${where}: no text under ${CARD_TYPE_MIN}px (${r.count} runs)`;
			if (!card.expectFail) {
				check(label, r.small.length === 0, r.small.slice(0, 8));
			} else if (r.small.length) {
				console.log(`  \x1b[33mxfail\x1b[0m ${label} — expected until ${card.expectFail}: ${r.small.length} under, ${JSON.stringify(r.small.slice(0, 4))}`);
			} else {
				check(`${where} reaches the floor: remove its expectFail (${card.expectFail}) from SHARE_CARDS`, false, {});
			}
		}
		await shot(page, `share-card-${card.name}`);
		await assertClean(log, where);
		await ctx.close();
	}
}

/**
 * The Notes tab (#318), signed in, at 1280 and 390: it comes after Option
 * chain and is the last tab; `?tab=notes` opens it and leaves the address;
 * a note written in the box heads the timeline with one grey dot, counts on
 * the tab's label and in the side card; and at a phone's width nothing
 * scrolls sideways, is clipped or is set under 11px. Signed out, every tab
 * including this one is walked by the phone suite.
 */
async function suiteNotes(browser) {
	section('Notes tab · 1280 and 390');

	for (const width of [1280, 390]) {
		const context = await browser.newContext();
		const email = `check-ui-notes-${width}@example.com`;
		const password = 'check-ui-password-1';
		const r = await context.request.post(`${BASE}/api/auth/signin`, { data: { email, password, remember: false } });
		if (!r.ok()) {
			await context.request.post(`${BASE}/api/auth/signup`, {
				data: { fullName: 'Check UI', email, password, remember: false }
			});
		}
		const page = await context.newPage();
		const log = instrument(page);
		await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
		await open(page, '/terminal/AAPL?tab=notes');

		const ready = await page
			.waitForFunction(() => document.querySelector('[data-notes-state]')?.getAttribute('data-notes-state') === 'ready', null, {
				timeout: 45000
			})
			.then(() => true)
			.catch(() => false);
		check(`${width}: ?tab=notes opens the Notes tab, and it loads`, ready, {});
		if (!ready) {
			await page.close();
			await context.close();
			continue;
		}
		await sleep(500);

		const tabs = await page.evaluate(() =>
			[...document.querySelectorAll('[role="tablist"][aria-label="Drawer panels"] [role="tab"]')].map((t) =>
				t.id.replace('drawer-tab-', '')
			)
		);
		check(`${width}: Notes is the last tab, after Option chain`, tabs.at(-1) === 'notes' && (!tabs.includes('chain') || tabs.at(-2) === 'chain'), tabs);
		check(
			`${width}: the Notes tab is selected`,
			(await page.locator('#drawer-tab-notes').getAttribute('aria-selected')) === 'true'
		);
		check(`${width}: the link's query is taken back out of the address`, !new URL(page.url()).search, page.url());
		if (width >= 768) {
			const hint = (await page.locator('.tabbar .hint').innerText()).trim();
			check(`${width}: the subtitle reads "Private to you · AAPL"`, hint === 'Private to you · AAPL', hint);
		}

		const before = await page.locator('.timeline .entry').count();
		const text = `check:ui note ${Date.now()} #neutral`;
		await page.getByRole('combobox', { name: 'Note on AAPL' }).fill(text);
		await page.keyboard.press('Control+Enter');
		const saved = await page
			.waitForFunction((t) => document.querySelector('.timeline .entry .text')?.textContent?.includes(t.slice(0, 24)), text, { timeout: 15000 })
			.then(() => true)
			.catch(() => false);
		check(`${width}: a saved note heads the timeline`, saved, {});

		const after = await page.evaluate(() => ({
			entries: document.querySelectorAll('.timeline .entry').length,
			dots: [...new Set([...document.querySelectorAll('.timeline .entry .dot')].map((d) => getComputedStyle(d).backgroundColor))],
			label: document.querySelector('#drawer-tab-notes .tab-count')?.textContent?.trim(),
			card: document.querySelector('aside.card')?.textContent ?? ''
		}));
		check(`${width}: the timeline grew by one`, after.entries === before + 1, { before, after: after.entries });
		check(`${width}: every dot on the spine is one ink`, after.dots.length === 1, after.dots);
		check(`${width}: the tab's label counts the notes`, after.label === String(after.entries), after.label);
		check(`${width}: the side card counts them`, after.card.includes(`· ${after.entries} note`), after.card.slice(0, 80));

		if (width < 768) {
			const across = await sideways(page);
			check(`${width}: notes do not scroll sideways`, across.length === 0, across.slice(0, 6));
			const small = await underFloor(page);
			check(`${width}: notes have no text under 11px`, small.length === 0, small.slice(0, 6));
			const cut = await clipped(page);
			check(`${width}: notes are not clipped at the right edge`, cut.length === 0, cut.slice(0, 6));
		}
		await contrastCheck(page, `${width}: notes`);
		await shot(page, `notes-${width}`);

		// Tidy up, so a rerun's counts start where this one's did.
		const id = await page.locator('.timeline .entry').first().getAttribute('data-note-id');
		if (id) await context.request.delete(`${BASE}/api/me/notes/AAPL/${id}`);

		await assertClean(log, `notes ${width}`, { maxPerEndpoint: 24 });
		await page.close();
		await context.close();
	}
}

/**
 * What a crawler and a tab see (#423, #424).
 *
 * The app is `ssr = false`, so a crawler (X, Slack, Discord, iMessage) reads
 * the page shell and never the bundle: the served HTML, read here with a plain
 * fetch before any script runs, must carry the unfurl tags, the server's own
 * words per route (`domain/pageHead.ts`), the image and the colour; the
 * manifest and its icons must answer. Then in the browser each view's tab
 * must name it, the terminal's from its symbol.
 */
async function suiteHead(browser) {
	section('Head · the served shell and the tab');

	const tag = (html, attr, key) =>
		html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]*)"`))?.[1];
	for (const [path, title] of [
		['/', 'Meridian — the stock terminal that tells you what it thinks'],
		['/terminal/NVDA', 'NVDA · Meridian'],
		['/map', 'S&amp;P 500 map · Meridian']
	]) {
		const res = await fetch(`${BASE}${path}`, { headers: { 'user-agent': 'Twitterbot/1.0' } });
		const html = await res.text();
		check(`shell ${path}: answers 200`, res.status === 200, res.status);
		check(`shell ${path}: og:title is its own`, tag(html, 'property', 'og:title') === title, tag(html, 'property', 'og:title'));
		check(`shell ${path}: <title> matches`, html.includes(`<title>${title}</title>`));
		check(`shell ${path}: og:image is absolute`, /^https:\/\/meridianstock\.app\/og\.png$/.test(tag(html, 'property', 'og:image') ?? ''));
		check(`shell ${path}: theme-color`, /^#[0-9a-f]{6}$/i.test(tag(html, 'name', 'theme-color') ?? ''));
		check(`shell ${path}: description`, (tag(html, 'name', 'description') ?? '').length > 40);
	}
	const odd = await (await fetch(`${BASE}/terminal/NOT_A_SYMBOL!`)).text();
	check('shell of a malformed symbol: the site-wide tags', odd.includes('<meta property="og:url" content="https://meridianstock.app/" />'));

	const manifest = await fetch(`${BASE}/manifest.webmanifest`);
	const icons = manifest.ok ? (await manifest.json()).icons ?? [] : [];
	check('manifest: answers with two icons', manifest.ok && icons.length === 2, manifest.status);
	for (const src of ['/apple-touch-icon.png', '/og.png', ...icons.map((i) => i.src)]) {
		const res = await fetch(`${BASE}${src}`);
		check(`${src}: a PNG`, res.ok && res.headers.get('content-type') === 'image/png', res.status);
	}

	const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
	await open(page, '/terminal/NVDA');
	await page.waitForFunction(() => document.title.startsWith('NVDA '), null, { timeout: 30000 }).catch(() => {});
	const terminalTitle = await page.title();
	check('tab /terminal/NVDA: starts with the symbol, ends on the site', /^NVDA( [\d,.]+ [+−][\d.]+%)? · Meridian$/.test(terminalTitle), terminalTitle);
	for (const [path, title] of [
		['/map', 'S&P 500 map · Meridian'],
		['/screener', 'Screener · Meridian']
	]) {
		await open(page, path);
		await page.waitForFunction((t) => document.title === t, title, { timeout: 15000 }).catch(() => {});
		check(`tab ${path}: its own title`, (await page.title()) === title, await page.title());
	}
	await page.close();
}

/**
 * Real-time SSE price stream (#549, #550; `design/realtime-prices.md` §5).
 *
 * Verifies the browser `EventSource` client (`meridian.stream`), `LiveFeed`
 * hot-focus scoping, authoritative `ApiPriceTick` merging, and graceful REST
 * fallback when the stream drops:
 *   1. Opening `/terminal/NVDA` requests `GET /api/stream` with `NVDA` and the
 *      four TopBar index funds (`SPY`, `QQQ`, `DIA`, `IWM`) in `hot`, while
 *      background watchlist rows stay in `symbols` only.
 *   2. An `event: tick` SSE batch updates `QuoteHeader`'s live headline price,
 *      renders `"refreshes every 4s"`, and updates the TopBar index strip.
 *   3. When `/api/stream` aborts while `/api/snapshots` succeeds, the terminal
 *      keeps rendering the snapshot price with zero uncaught errors and no
 *      false stale banner.
 *   4. After-hours `event: extended` on an open `/api/stream` updates the
 *      header's second line (`143.25`, `+2.32%`, `"refreshes every 4s"`) over
 *      an older 60s REST `/api/extended` print while keeping the headline
 *      locked to the regular close (`140.00`).
 */
async function suiteStream(browser) {
	section('Price stream · SSE ticks, hot focus & fallback');

	/* 1. Live SSE tick updates QuoteHeader + TopBar and scopes `&hot=` cleanly. */
	{
		const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
		const log = instrument(page);
		const now = Date.now();
		const streamUrls = [];

		const initial = {
			NVDA: { symbol: 'NVDA', px: 140.0, pct: 1.0, prevClose: 138.61, source: 'nasdaq', at: now, tier: 'fast', refreshMs: 25_000, basis: 'live' },
			SPY: { symbol: 'SPY', px: 600.0, pct: 0.0, prevClose: 600.0, source: 'nasdaq', at: now, tier: 'fast', refreshMs: 25_000, basis: 'live' },
			QQQ: { symbol: 'QQQ', px: 520.0, pct: 0.1, prevClose: 519.48, source: 'nasdaq', at: now, tier: 'fast', refreshMs: 25_000, basis: 'live' },
			DIA: { symbol: 'DIA', px: 430.0, pct: -0.05, prevClose: 430.22, source: 'nasdaq', at: now, tier: 'fast', refreshMs: 25_000, basis: 'live' },
			IWM: { symbol: 'IWM', px: 225.0, pct: 0.2, prevClose: 224.55, source: 'nasdaq', at: now, tier: 'fast', refreshMs: 25_000, basis: 'live' }
		};

		await page.route('**/api/snapshots**', async (r) => {
			const asked = (new URL(r.request().url()).searchParams.get('symbols') ?? '').split(',');
			const rows = asked.map((s) => initial[s] ?? { symbol: s, px: 100, pct: 0.5, prevClose: 99.5, source: 'nasdaq', at: now, tier: 'fast', refreshMs: 25_000, basis: 'live' });
			await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
		});

		await page.route('**/api/stream**', async (r) => {
			const url = new URL(r.request().url());
			streamUrls.push({
				symbols: (url.searchParams.get('symbols') ?? '').split(',').filter(Boolean),
				hot: (url.searchParams.get('hot') ?? '').split(',').filter(Boolean)
			});
			const ticks = [
				{ symbol: 'NVDA', px: 142.5, pct: 2.81, prevClose: 138.61, basis: 'live', refreshMs: 4000, at: Date.now() },
				{ symbol: 'SPY', px: 605.1, pct: 0.85, prevClose: 600.0, basis: 'live', refreshMs: 4000, at: Date.now() }
			];
			await r.fulfill({
				status: 200,
				contentType: 'text/event-stream',
				body: `retry: 600000\nevent: tick\ndata: ${JSON.stringify(ticks)}\n\n`
			});
		});

		await open(page, '/terminal/NVDA');
		await page
			.waitForFunction(
				() => {
					const h = document.querySelector('header.quote')?.textContent ?? '';
					return h.includes('142.50') && /refreshes every 4s/i.test(h);
				},
				null,
				{ timeout: 30000 }
			)
			.catch(() => {});
		await sleep(500);

		const headerText = (await page.locator('header.quote').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
		const headerFull = (await page.locator('header.quote').first().textContent().catch(() => '')) ?? '';
		const stripText = (await page.locator('.topbar [aria-label="Market tape"]').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
		const lastStream = streamUrls.at(-1);
		const expectedHot = ['NVDA', 'SPY', 'QQQ', 'DIA', 'IWM'];

		check('stream tick updates QuoteHeader price to 142.50', headerFull.includes('142.50') && /\+2\.81%/.test(headerText), {
			headerText: headerText.slice(0, 220)
		});
		check('stream tick updates QuoteHeader freshness to "refreshes every 4s"', /refreshes every 4s/i.test(headerText), {
			headerText: headerText.slice(0, 220)
		});
		check('stream tick updates TopBar SPY move to +0.85%', /SPY\s*\+0\.85%/.test(stripText), {
			stripText: stripText.slice(0, 160)
		});
		check(
			'/api/stream marks open terminal + 4 index funds hot, leaving watchlist symbols non-hot',
			!!lastStream &&
				expectedHot.every((s) => lastStream.hot.includes(s)) &&
				lastStream.hot.length === expectedHot.length &&
				lastStream.symbols.length > lastStream.hot.length,
			lastStream
		);

		await assertClean(log, 'stream live');
		await shot(page, 'stream-live');
		await page.close();
	}

	/* 2. Aborted /api/stream falls back cleanly to /api/snapshots with no stale banner. */
	{
		const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
		const log = instrument(page);
		const now = Date.now();

		await page.route('**/api/snapshots**', async (r) => {
			const asked = (new URL(r.request().url()).searchParams.get('symbols') ?? '').split(',');
			const rows = asked.map((s) => ({
				symbol: s,
				px: s === 'NVDA' ? 140.0 : 100.0,
				pct: 1.0,
				prevClose: s === 'NVDA' ? 138.61 : 99.01,
				source: 'nasdaq',
				at: now,
				tier: 'fast',
				refreshMs: 25_000,
				basis: 'live'
			}));
			await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
		});
		await page.route('**/api/stream**', (r) => r.abort('failed'));

		await open(page, '/terminal/NVDA');
		await page
			.waitForFunction(
				() => (document.querySelector('header.quote')?.textContent ?? '').includes('140.00'),
				null,
				{ timeout: 30000 }
			)
			.catch(() => {});
		await sleep(500);

		const headerFull = (await page.locator('header.quote').first().textContent().catch(() => '')) ?? '';
		const banner = await page.locator('.banner[role="status"]').count();
		check('stream fallback keeps rendering REST snapshot price', headerFull.includes('140.00'), {
			header: headerFull.slice(0, 160)
		});
		check('stream fallback raises no stale banner when snapshots succeed', banner === 0, { banner });
		check('stream fallback throws no uncaught page errors', log.errors.length === 0, log.errors.slice(0, 3));
		await page.close();
	}

	/* 3. Extended-hours `event: extended` updates second line at 4s while locking headline to close. */
	{
		const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
		const log = instrument(page);
		const now = Date.now();
		// 17:42 ET on 2026-12-29 (inside post-market 16:00–20:00 ET).
		const postTradedAt = Date.parse('2026-12-29T22:42:00Z');
		const extTicks = [
			{
				symbol: 'NVDA',
				session: 'post',
				px: 143.25,
				change: 3.25,
				pct: 2.32,
				tradedAt: postTradedAt,
				at: now,
				refreshMs: 4000
			}
		];

		// Keep the SSE connection open so `live.status` stays `'streaming'`
		// (a buffered `route.fulfill` hits EOF and flips `EventSource` to error/polling).
		const openStreams = new Set();
		const sseServer = createServer((req, res) => {
			res.writeHead(200, {
				'Content-Type': 'text/event-stream',
				'Cache-Control': 'no-cache',
				'Access-Control-Allow-Origin': '*'
			});
			res.write(`retry: 600000\nevent: extended\ndata: ${JSON.stringify(extTicks)}\n\n`);
			openStreams.add(res);
			req.on('close', () => openStreams.delete(res));
		});
		await new Promise((resolve) => sseServer.listen(0, '127.0.0.1', resolve));
		const ssePort = sseServer.address().port;

		try {
			await page.route('**/api/snapshots**', async (r) => {
				const asked = (new URL(r.request().url()).searchParams.get('symbols') ?? '').split(',');
				const rows = asked.map((s) => ({
					symbol: s,
					px: s === 'NVDA' ? 140.0 : 100.0,
					pct: 1.0,
					prevClose: s === 'NVDA' ? 138.61 : 99.01,
					source: 'nasdaq',
					at: now,
					basis: 'close',
					closeDate: '2026-12-29'
				}));
				await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
			});

			await page.route('**/api/extended/NVDA**', async (r) => {
				await r.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({
						symbol: 'NVDA',
						session: 'post',
						px: 141.0,
						change: 1.0,
						pct: 0.71,
						tradedAt: postTradedAt - 60_000,
						at: now - 5_000,
						refreshMs: 60_000
					})
				});
			});

			await page.route('**/api/stream**', async (r) => {
				await r.fulfill({
					status: 307,
					headers: { Location: `http://127.0.0.1:${ssePort}/stream` }
				});
			});

			await open(page, '/terminal/NVDA');
			await page
				.waitForFunction(
					() => {
						const after = document.querySelector('header.quote .after-hours')?.textContent ?? '';
						const stamp = document.querySelector('header.quote .as-of .after-stamp')?.textContent ?? '';
						return after.includes('143.25') && /refreshes every 4s/i.test(stamp);
					},
					null,
					{ timeout: 30000 }
				)
				.catch(() => {});
			await sleep(500);

			const headline = (await page.locator('header.quote .last').first().textContent().catch(() => '')) ?? '';
			const afterLine = (await page.locator('header.quote .after-hours').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
			const afterStamp = (await page.locator('header.quote .as-of .after-stamp').first().innerText().catch(() => '')).replace(/\s+/g, ' ');

			check('extended stream keeps QuoteHeader headline locked to regular close 140.00', headline.includes('140.00'), {
				headline: headline.trim()
			});
			check(
				'extended stream updates second line to 143.25 (+2.32%) over older REST print',
				afterLine.includes('143.25') && /\+2\.32%/.test(afterLine),
				{ afterLine }
			);
			check('extended stream displays "refreshes every 4s" on the second-line stamp', /refreshes every 4s/i.test(afterStamp), {
				afterStamp
			});

			await assertClean(log, 'stream extended');
			await shot(page, 'stream-extended');
		} finally {
			for (const res of openStreams) res.end();
			openStreams.clear();
			await new Promise((resolve) => sseServer.close(resolve));
			await page.close();
		}
	}
}

const SUITES = {
	baseline: suiteBaseline,
	pending: suitePending,
	error: suiteError,
	responsive: suiteResponsive,
	phone: suitePhone,
	tablet: suiteTablet,
	targets: suiteTargets,
	desk: suiteDesk,
	short: suiteShort,
	news: suiteNews,
	interactions: suiteInteractions,
	macroOwnership: suiteMacroOwnership,
	extended: suiteExtended,
	chartExtended: suiteChartExtended,
	dayMove: suiteDayMove,
	stream: suiteStream,
	auth: suiteAuth,
	account: suiteAccount,
	contrast: suiteContrast,
	a11y: suiteA11y,
	topBar: suiteTopBar,
	railContext: suiteRailContext,
	chain: suiteChain,
	shareCards: suiteShareCards,
	notes: suiteNotes,
	head: suiteHead
};

const server = await serve();
const browser = await chromium.launch({
	executablePath: CHROME,
	args: ['--no-sandbox', '--disable-dev-shm-usage']
});

try {
	for (const [name, run] of Object.entries(SUITES)) {
		if (only && only !== name) continue;
		await run(browser);
	}
} finally {
	await browser.close();
	// Kill the whole tree, not just the launcher — see `serve`. A negative pid
	// signals a process group on POSIX and means nothing on Windows, where
	// `taskkill /T` is the equivalent.
	if (server?.pid) {
		try {
			if (process.platform === 'win32') {
				spawn('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
			} else {
				process.kill(-server.pid);
			}
		} catch {
			/* already gone */
		}
	}
}

const verdict = failures === 0 ? '\x1b[32m' : '\x1b[31m';
console.log(`\n${verdict}${checks - failures}/${checks} checks passed\x1b[0m`);
if (shots) console.log(`screenshots in ${SHOT_DIR}`);
process.exit(failures === 0 ? 0 : 1);
