#!/usr/bin/env node
/**
 * The Plus screenshots: `npm run plus:shots`.
 *
 * A locked feature is a showcase: what the feature is for, and product shots
 * of it in a browser window and a phone (owner, 11 December 2026: "Think of
 * this similarly to product marketing page"; `src/lib/plus/PlusShowcase.svelte`,
 * its copy and which pictures each surface pairs in
 * `src/lib/data/plusShowcase.ts`). The
 * pictures are the app's own components drawn from the example data in
 * `src/lib/data/samples.ts` on the dev-only page `/dev/plus-shots/{shot}`,
 * and this script photographs them: a desktop and a phone shot of each, at
 * twice the pixels, encoded as WebP by the browser itself (no image library
 * to install), into `static/plus/`, with their sizes in
 * `src/lib/data/plusShots.json` so the `<img>` reserves its box.
 *
 * Every picture is cut to its frame's shape, so the composition is the same
 * on every surface: a desktop shot is 16:10 from the top of the feature (the
 * browser window), a phone shot 390×800 (the phone's screen). Where the
 * feature is shorter than that, the rest is its own background.
 *
 * Run it after a design change to any of the six features and commit what it
 * writes. It starts `vite dev` unless one is already answering on the port
 * (`PLUS_SHOTS_PORT`, default 5187), and needs playwright-core and a
 * Chromium, as `check:ui` does (`PLAYWRIGHT_ROOT`, `CHROME_PATH`).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = Number(process.env.PLUS_SHOTS_PORT ?? 5187);
const BASE = `http://localhost:${PORT}`;
const OUT = join(ROOT, 'static', 'plus');
const SIZES = join(ROOT, 'src', 'lib', 'data', 'plusShots.json');
const CHROME = process.env.CHROME_PATH ?? '/opt/pw-browsers/chromium';

// playwright-core is not a dependency, for `check:ui`'s reason; found where it lives.
let chromium;
for (const root of [
	import.meta.url,
	process.env.PLAYWRIGHT_ROOT && `file://${process.env.PLAYWRIGHT_ROOT}/`,
	'file:///tmp/',
	`file://${process.env.HOME}/`
].filter(Boolean)) {
	try {
		({ chromium } = createRequire(root)('playwright-core'));
		break;
	} catch {
		/* the next root */
	}
}
if (!chromium) {
	console.error('playwright-core not found — see scripts/README.md, "check:ui".');
	process.exit(2);
}

/**
 * Each picture: the capture page it is taken from and what on it is
 * photographed (`from`'s top, with `pad` of the panel around it). Earnings
 * is the read and the bar cards; the Flow is the same page's income
 * statement; Holders is the Ownership tab's 13F register, the phone's half of
 * the Ownership showcase.
 */
const SHOTS = [
	{ key: 'earnings', page: 'earnings', from: '[data-shot-frame]' },
	{ key: 'flow', page: 'earnings', from: 'section[aria-label="Income statement"]', pad: 20 },
	{ key: 'ownership', page: 'ownership', from: '[data-shot-frame]' },
	{ key: 'holders', page: 'holders', from: '[data-shot-frame]' },
	{ key: 'notes', page: 'notes', from: '[data-shot-frame]' },
	{ key: 'macro', page: 'macro', from: '[data-shot-frame]' },
	{ key: 'politicians', page: 'politicians', from: '[data-shot-frame]' },
	{ key: 'member', page: 'member', from: '[data-shot-frame]' }
];

/** The frame's shape: the browser window's 16:10, the phone's screen. */
const HEIGHT = {
	desktop: (width) => Math.round((width * 10) / 16),
	phone: () => 800
};

/** A drawer tab is photographed at a drawer's width; a view at a workspace's. */
const VIEWPORT = {
	desktop: (page) => ({ width: ['earnings', 'ownership', 'holders', 'notes'].includes(page) ? 1120 : 1280, height: 900 }),
	phone: () => ({ width: 390, height: 844 })
};

async function alive() {
	try {
		return (await fetch(`${BASE}/dev/plus-shots/earnings`)).ok;
	} catch {
		return false;
	}
}

async function serve() {
	if (await alive()) return null;
	const proc = spawn(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'dev', '--port', String(PORT), '--strictPort'], {
		cwd: ROOT,
		detached: process.platform !== 'win32',
		stdio: 'ignore'
	});
	for (let i = 0; i < 90; i += 1) {
		await sleep(500);
		if (await alive()) return proc;
	}
	throw new Error(`dev server did not come up on ${BASE}`);
}

const server = await serve();
const browser = await chromium.launch({ executablePath: CHROME });
const sizes = {};
mkdirSync(OUT, { recursive: true });

try {
	for (const form of ['desktop', 'phone']) {
		for (const shot of SHOTS) {
			const viewport = VIEWPORT[form](shot.page);
			const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
			const page = await context.newPage();
			await page.goto(`${BASE}/dev/plus-shots/${shot.page}`, { waitUntil: 'networkidle' });
			await page.evaluate(() => document.fonts.ready);
			await sleep(1200); // the flow measures its box, then lays out

			const box = await page.evaluate((from) => {
				const a = document.querySelector(from)?.getBoundingClientRect();
				if (!a) return null;
				return { x: a.left, y: a.top + window.scrollY, width: a.width };
			}, shot.from);
			if (!box) throw new Error(`${shot.key}: nothing to photograph on /dev/plus-shots/${shot.page}`);
			const pad = shot.pad ?? 0;
			const x = Math.max(0, box.x - pad);
			const y = Math.max(0, box.y - pad);
			const width = Math.round(Math.min(box.width + 2 * pad, viewport.width - x));
			// The frame's shape; the page is lengthened when the feature ends sooner.
			const height = HEIGHT[form](width);
			await page.evaluate((h) => {
				const frame = document.querySelector('[data-shot-frame]');
				frame.style.minHeight = `${h - frame.getBoundingClientRect().top - window.scrollY}px`;
			}, y + height + 1);
			const clip = { x, y, width, height };

			const png = await page.screenshot({ clip, fullPage: true });
			const webp = await page.evaluate(async (b64) => {
				const img = new Image();
				img.src = `data:image/png;base64,${b64}`;
				await img.decode();
				const canvas = document.createElement('canvas');
				canvas.width = img.naturalWidth;
				canvas.height = img.naturalHeight;
				canvas.getContext('2d').drawImage(img, 0, 0);
				return canvas.toDataURL('image/webp', 0.82).split(',')[1];
			}, png.toString('base64'));
			const bytes = Buffer.from(webp, 'base64');
			writeFileSync(join(OUT, `${shot.key}-${form}.webp`), bytes);
			(sizes[shot.key] ??= {})[form] = [clip.width, clip.height];
			console.log(`  ${shot.key}-${form}.webp  ${clip.width}×${clip.height}  ${Math.round(bytes.length / 1024)} KB`);
			await context.close();
		}
	}
	writeFileSync(SIZES, JSON.stringify(sizes, null, '\t') + '\n');
	console.log(`  sizes → ${SIZES.slice(ROOT.length)}`);
} finally {
	await browser.close();
	if (server) {
		try {
			process.kill(-server.pid);
		} catch {
			server.kill();
		}
	}
}
