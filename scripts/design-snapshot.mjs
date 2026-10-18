/**
 * Captures what the app currently looks like.
 *
 *   npm run design:snapshot
 *
 * ## Why this exists
 *
 * The design bundle used to carry fifteen hand-captured screenshots of an HTML
 * prototype. They were accurate on the day they were taken and wrong within a
 * release: by the time anyone looked again, four of them showed a chart, a frame
 * and a status chip the product no longer had. A reference that drifts is worse
 * than no reference, because it reads as authoritative — someone designing from
 * those captures would "fix" things that had been changed on purpose.
 *
 * So the current look is **generated, never maintained**. This script drives the
 * real app in a real browser and writes what it sees. Nothing here is edited by
 * hand, nothing is committed, and the output cannot disagree with the product
 * because it *is* the product.
 *
 * `design/README.md` keeps what this cannot: the intent behind the pixels — why
 * The read exists, what absent means, which rules a new screen inherits. That is
 * the half a screenshot was never able to carry, and the only half worth writing
 * down by hand.
 *
 * ## What it writes
 *
 * To `design/current/` (gitignored) — or `--out=<dir>`:
 *
 *   *.png        one capture per view and state, at the width it was drawn for
 *   tokens.md    every design token, resolved from the running app
 *   README.md    a manifest naming each capture, for whoever reads the folder
 *
 * Hand the whole folder to a design tool. It needs no other context.
 *
 * ## Prerequisites
 *
 * `playwright-core`, resolved at runtime and deliberately not a dependency —
 * see the note in `ui-check.mjs`. Set `CHROME_PATH` if Chrome is somewhere this
 * cannot guess.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

// `fileURLToPath`, not `URL.pathname`: on Windows the latter yields `/C:/…`,
// which produces `C:\C:\…` the moment it is joined to anything.
const ROOT = fileURLToPath(new URL('..', import.meta.url));

/* ---- playwright-core, resolved the same way `ui-check.mjs` does --------- */

let chromium;
{
	const roots = [
		import.meta.url,
		process.env.PLAYWRIGHT_ROOT && `file://${process.env.PLAYWRIGHT_ROOT}/`,
		'file:///tmp/',
		process.env.HOME && `file://${process.env.HOME}/`,
		process.env.USERPROFILE && `file:///${process.env.USERPROFILE.replace(/\\/g, '/')}/`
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

const argv = process.argv.slice(2);
const arg = (name, fallback) =>
	argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;

/*
 * The port to capture from.
 *
 * Defaults to 5199 rather than Vite's 5173 so a run never collides with a dev
 * server you already have open. Point it at that server instead with
 * `--port=5173`: an already-running one is reused rather than replaced, which
 * is the faster loop when you are iterating on a change and want to see it.
 */
const PORT = Number(arg('port', process.env.UI_PORT ?? 5199));
const BASE = `http://localhost:${PORT}`;
const OUT = arg('out', join(ROOT, 'design', 'current'));

/** Also write `BUNDLE.md` — everything textual in one attachable file. */
const wantsBundle = argv.includes('--bundle');

/**
 * The symbol every terminal capture uses.
 *
 * Fixed rather than arbitrary so two runs a week apart differ only by the market
 * moving, which is the only difference worth looking at. A liquid megacap also
 * guarantees the option chain has strikes to draw.
 */
const SYMBOL = arg('symbol', 'AAPL');

/* ---- Dev server -------------------------------------------------------- */

async function alive() {
	try {
		const r = await fetch(BASE, { signal: AbortSignal.timeout(1000) });
		return r.ok || r.status < 500;
	} catch {
		return false;
	}
}

/**
 * Starts a dev server unless one is already up.
 *
 * Detached and in its own process group so killing it later takes the Vite child
 * with it — a bare `spawn().kill()` orphans the real server holding the port.
 */
async function serve() {
	if (await alive()) {
		console.log(`  reusing dev server on ${BASE}`);
		return null;
	}

	/*
	 * Vite is launched through Node directly rather than through `npm run dev`.
	 *
	 * Going via npm means spawning `npm.cmd` on Windows, which Node 20+ refuses
	 * outright (`EINVAL`) unless `shell: true` — and `shell: true` with an args
	 * array concatenates rather than escapes, which Node also warns about. Both
	 * problems disappear by skipping the wrapper: this is the same process npm
	 * would have ended up starting, one layer less indirection, and it behaves
	 * identically on all three platforms.
	 */
	const proc = spawn(
		process.execPath,
		[join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'dev', '--port', String(PORT), '--strictPort'],
		{ cwd: ROOT, detached: process.platform !== 'win32', stdio: 'ignore' }
	);

	for (let i = 0; i < 60; i += 1) {
		await sleep(500);
		if (await alive()) {
			console.log(`  started dev server on ${BASE}`);
			return proc;
		}
	}
	throw new Error(`dev server did not come up on ${BASE}`);
}

/**
 * Stops a server this script started, taking the Vite child with it.
 *
 * Killing the npm wrapper alone orphans the real server holding the port, and
 * the next run then silently captures the *previous* build. The two platforms
 * need different tools for that: a negative pid signals a process group on
 * POSIX and is meaningless on Windows, where `taskkill /T` is the equivalent.
 */
function stop(proc) {
	if (!proc) return;
	try {
		if (process.platform === 'win32') {
			spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
		} else {
			process.kill(-proc.pid);
		}
	} catch {
		proc.kill();
	}
}

/* ---- Capture ----------------------------------------------------------- */

/**
 * Navigates and waits for paint, then for the data to land.
 *
 * The settle is a sleep rather than a network-idle wait on purpose: this app
 * polls, so the network is never idle, and a capture taken at first paint is a
 * picture of skeletons. Loading states are captured deliberately below instead.
 */
async function open(page, path, settle = 4000) {
	await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
	await page.waitForFunction(() => (document.body?.innerText?.trim().length ?? 0) > 0, {
		timeout: 45000
	});
	await sleep(settle);
}

const manifest = [];

async function capture(browser, { name, path, width, height, shows, prepare, settle }) {
	const page = await browser.newPage({ viewport: { width, height } });
	try {
		await open(page, path, settle);
		if (prepare) await prepare(page);
		await page.screenshot({ path: `${OUT}/${name}.png` });
		manifest.push({ name, shows, size: `${width}×${height}` });
		console.log(`  \x1b[32m✓\x1b[0m ${name}.png`);
	} catch (e) {
		console.log(`  \x1b[31m✗\x1b[0m ${name} — ${e.message.split('\n')[0]}`);
	} finally {
		await page.close();
	}
}

/** Switches the drawer to a tab and lets its panel fetch. */
const tab = (id) => async (page) => {
	await page.locator(`#drawer-tab-${id}`).click({ timeout: 10000 });
	await sleep(3000);
};

/* ---- Tokens ------------------------------------------------------------ */

/**
 * Every custom property on `:root`, with the value the browser resolved.
 *
 * Enumerated from the live stylesheet rather than from a list kept here, so a
 * token added to `tokens.css` appears in the next snapshot without anyone
 * remembering to add it. Resolved values mean `var()` chains and `oklch()` are
 * reported as what actually paints.
 */
async function tokens(browser) {
	const page = await browser.newPage({ viewport: { width: 1660, height: 1010 } });
	try {
		await open(page, `/terminal/${SYMBOL}`, 1500);

		const rows = await page.evaluate(() => {
			const names = new Set();
			for (const sheet of document.styleSheets) {
				let rules;
				try {
					rules = sheet.cssRules;
				} catch {
					continue; // cross-origin sheet, not ours
				}
				for (const rule of rules ?? []) {
					if (!rule.style || !rule.selectorText?.includes(':root')) continue;
					for (const prop of rule.style) if (prop.startsWith('--')) names.add(prop);
				}
			}
			const computed = getComputedStyle(document.documentElement);
			return [...names].sort().map((n) => [n, computed.getPropertyValue(n).trim()]);
		});

		const body = [
			'# Design tokens — as the running app resolves them',
			'',
			'Generated by `npm run design:snapshot`. Do not edit.',
			'',
			'`src/styles/tokens.css` is the source; this is what the browser computed',
			'from it, so `var()` chains and `oklch()` appear as the values that paint.',
			'',
			`${rows.length} tokens.`,
			'',
			'| Token | Resolved value |',
			'| --- | --- |',
			...rows.map(([n, v]) => `| \`${n}\` | \`${v}\` |`),
			''
		].join('\n');

		writeFileSync(`${OUT}/tokens.md`, body);
		console.log(`  \x1b[32m✓\x1b[0m tokens.md (${rows.length} tokens)`);
		return rows;
	} catch (e) {
		console.log(`  \x1b[31m✗\x1b[0m tokens.md — ${e.message.split('\n')[0]}`);
		return [];
	} finally {
		await page.close();
	}
}

/* ---- Bundle ------------------------------------------------------------ */

/**
 * Everything textual in one file, for handing to a design tool.
 *
 * The folder is already small, but "which of these do I attach, and what do I
 * say about them?" is a question worth answering once rather than every time.
 * So this inlines the intent doc, the resolved tokens and the manifest behind a
 * brief that states what the reader is looking at.
 *
 * Images stay as separate files: a design tool wants them as images, and
 * base64-inlining thirteen screenshots would produce several megabytes of text
 * that no reader benefits from. The manifest names them so they can be attached
 * alongside and matched up.
 */
function bundle(tokenRows) {
	let intent = '';
	try {
		intent = readFileSync(join(ROOT, 'design', 'README.md'), 'utf8')
			// Drop its title — this file supplies its own.
			.replace(/^# .*?\n/, '')
			// Demote every heading one level so the inlined doc nests under
			// "Design intent" rather than sitting as a sibling of it.
			.replace(/^(#{2,5}) /gm, '#$1 ')
			.trim();
	} catch {
		intent = '_`design/README.md` not found._';
	}

	const body = [
		'# Meridian — design brief',
		'',
		`Generated ${new Date().toISOString().slice(0, 10)} by \`npm run design:snapshot -- --bundle\`.`,
		'',
		'## Read this first',
		'',
		'This is an **existing, shipped product** — not a new one. The screenshots',
		'accompanying this file are captures of the running app taken the same day,',
		'so they are the current state, and anything new has to sit alongside them.',
		'',
		'- The **token table** below is the complete palette and scale. Use those',
		'  values; do not introduce new ones.',
		'- The **design intent** below is binding. In particular: every figure needs',
		'  three states specified (pending → skeleton, absent → em dash, failed →',
		'  scoped error panel), and the accent cyan is never used for price direction.',
		'- **Constraints:** the price chart is a hand-drawn SVG line of closes',
		'  with a crosshair, deliberately without candles, volume or zoom — each',
		'  would mean a third-party library and a credit on the page. There is no',
		'  order path anywhere in the product. Per-symbol data costs upstream',
		'  requests, so nothing rich should be designed across hundreds of rows at',
		'  once.',
		'',
		'---',
		'',
		'## Captures',
		'',
		'| File | Shows | Viewport |',
		'| --- | --- | --- |',
		...manifest
			.slice()
			.sort((a, b) => a.name.localeCompare(b.name))
			.map((m) => `| \`${m.name}.png\` | ${m.shows} | ${m.size} |`),
		'',
		'---',
		'',
		'## Design tokens',
		'',
		`Resolved from the running app — ${tokenRows.length} tokens, what actually paints.`,
		'',
		'| Token | Value |',
		'| --- | --- |',
		...tokenRows.map(([n, v]) => `| \`${n}\` | \`${v}\` |`),
		'',
		'---',
		'',
		'## Design intent',
		'',
		intent,
		''
	].join('\n');

	writeFileSync(`${OUT}/BUNDLE.md`, body);
	console.log(`  \x1b[32m✓\x1b[0m BUNDLE.md`);
}

/* ---- Run --------------------------------------------------------------- */

mkdirSync(OUT, { recursive: true });

const server = await serve();

const CHROME = process.env.CHROME_PATH;
let browser;
try {
	browser = await chromium.launch(
		CHROME && existsSync(CHROME) ? { executablePath: CHROME } : {}
	);
} catch (e) {
	console.error(
		`could not launch Chrome — ${e.message.split('\n')[0]}\n\n` +
			'Set CHROME_PATH to a Chrome or Chromium binary, or install browsers for\n' +
			'playwright-core:  npx playwright install chromium\n'
	);
	stop(server);
	process.exit(2);
}

console.log(`\n\x1b[1mCapturing ${SYMBOL} → ${OUT}\x1b[0m\n`);

/* Desk width — what the product was drawn at, and where it still reads best. */
for (const [name, path, shows, prepare] of [
	['01-terminal-overview', `/terminal/${SYMBOL}`, 'Terminal, Overview tab'],
	['02-terminal-signals', `/terminal/${SYMBOL}`, 'Terminal, Signals tab — the seven checks', tab('signals')],
	['03-terminal-sentiment', `/terminal/${SYMBOL}`, 'Terminal, Sentiment tab', tab('sentiment')],
	['04-option-chain', `/terminal/${SYMBOL}`, 'Terminal, Option chain tab', tab('chain')],
	['05-terminal-news', `/terminal/${SYMBOL}`, 'Terminal, News tab', tab('news')],
	['06-market-map', '/map', 'Market map — sectors by weight, tiles by cap'],
	['07-screener', '/screener', 'Screener — filters, sortable table'],
	['10-account-signin', '/signin', 'Account screen, sign in'],
	['11-account-signup', '/signup', 'Account screen, create account']
]) {
	await capture(browser, { name, path, width: 1660, height: 1010, shows, prepare });
}

/* Search — reachable only by doing something, so it needs a prepare step. */
await capture(browser, {
	name: '08-search-empty',
	path: `/terminal/${SYMBOL}`,
	width: 1660,
	height: 1010,
	shows: 'Search overlay, empty query — Recent / Jump to / Try',
	prepare: async (page) => {
		await page.keyboard.press('ControlOrMeta+k');
		await sleep(700);
	}
});

await capture(browser, {
	name: '09-search-query',
	path: `/terminal/${SYMBOL}`,
	width: 1660,
	height: 1010,
	shows: 'Search overlay, typed query — grouped results',
	prepare: async (page) => {
		await page.keyboard.press('ControlOrMeta+k');
		await sleep(500);
		await page.keyboard.type('nvd', { delay: 60 });
		await sleep(2000);
	}
});

/* The two breakpoints that change the layout rather than just the spacing. */
await capture(browser, {
	name: '12-laptop-1280',
	path: `/terminal/${SYMBOL}`,
	width: 1280,
	height: 900,
	shows: 'Laptop — right rail collapsed into drawer tabs'
});

await capture(browser, {
	name: '13-phone-390',
	path: `/terminal/${SYMBOL}`,
	width: 390,
	height: 844,
	shows: 'Phone — single column, bottom tab bar'
});

const tokenRows = await tokens(browser);
if (wantsBundle) bundle(tokenRows);

/* ---- Manifest ---------------------------------------------------------- */

writeFileSync(
	`${OUT}/README.md`,
	[
		'# Meridian — current look',
		'',
		`Captured ${new Date().toISOString().slice(0, 10)} from the running app at \`${SYMBOL}\`.`,
		'',
		'**Generated by `npm run design:snapshot`. Do not edit, and do not commit —',
		're-run it instead.** These are captures of the real product, so they cannot',
		'disagree with it. Prices differ between runs because the data is live; that',
		'is the only thing that should differ.',
		'',
		'For the *intent* behind any of this — why The read exists, what an em dash',
		'means, which rules a new screen inherits — read `design/README.md`. This',
		'folder is the look; that file is the reasoning, and it is the one a new',
		'design round actually needs.',
		'',
		'| File | Shows | Viewport |',
		'| --- | --- | --- |',
		...manifest
			.sort((a, b) => a.name.localeCompare(b.name))
			.map((m) => `| \`${m.name}.png\` | ${m.shows} | ${m.size} |`),
		'| `tokens.md` | Every design token, resolved from the running app | — |',
		''
	].join('\n')
);

console.log(`  \x1b[32m✓\x1b[0m README.md\n`);
console.log(`\x1b[1m${manifest.length} captures\x1b[0m in ${OUT}\n`);

await browser.close();
stop(server);
