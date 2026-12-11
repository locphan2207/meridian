#!/usr/bin/env node
/**
 * The Plus screenshots: `npm run plus:shots`.
 *
 * A lock shows a product screenshot of its feature under the card (owner,
 * 11 December 2026: "Sample data here means the pictures that is like a
 * product advertisement screenshots"; `src/lib/plus/PlusShot.svelte`). The
 * pictures are the app's own components drawn from the example data in
 * `src/lib/data/samples.ts` on the dev-only page `/dev/plus-shots/{shot}`,
 * and this script photographs them: a desktop and a phone shot of each, at
 * twice the pixels, encoded as WebP by the browser itself (no image library
 * to install), into `static/plus/`, with their sizes in
 * `src/lib/data/plusShots.json` so the `<img>` reserves its box.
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
 * Each picture: the capture page it is taken from, what on it is photographed
 * (`from` the frame's top, to `to`'s bottom, with `pad` of the panel around
 * it), and the tallest it may be, in CSS pixels, per form factor. Earnings is the read and the bar cards; the
 * Flow is the same page's income statement.
 */
const SHOTS = [
	{ key: 'earnings', page: 'earnings', from: '[data-shot-frame]', to: 'section[aria-label="Reaction history"]', cap: { desktop: 1000, phone: 1300 } },
	{ key: 'flow', page: 'earnings', from: 'section[aria-label="Income statement"]', to: 'section[aria-label="Income statement"]', pad: 20, cap: { desktop: 1000, phone: 1300 } },
	{ key: 'ownership', page: 'ownership', from: '[data-shot-frame]', to: '[data-shot-frame]', cap: { desktop: 860, phone: 1100 } },
	{ key: 'notes', page: 'notes', from: '[data-shot-frame]', to: '[data-shot-frame]', cap: { desktop: 760, phone: 1100 } },
	{ key: 'macro', page: 'macro', from: '[data-shot-frame]', to: '[data-shot-frame]', cap: { desktop: 980, phone: 1100 } },
	{ key: 'politicians', page: 'politicians', from: '[data-shot-frame]', to: '[data-shot-frame]', cap: { desktop: 900, phone: 1100 } },
	{ key: 'member', page: 'member', from: '[data-shot-frame]', to: '[data-shot-frame]', cap: { desktop: 980, phone: 1100 } }
];

/** A drawer tab is photographed at a drawer's width; a view at a workspace's. */
const VIEWPORT = {
	desktop: (page) => ({ width: ['earnings', 'ownership', 'notes'].includes(page) ? 1120 : 1280, height: 900 }),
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

			const box = await page.evaluate(
				({ from, to }) => {
					const a = document.querySelector(from)?.getBoundingClientRect();
					const b = document.querySelector(to)?.getBoundingClientRect();
					if (!a || !b) return null;
					return { x: a.left, y: a.top + window.scrollY, width: a.width, height: b.bottom - a.top };
				},
				{ from: shot.from, to: shot.to }
			);
			if (!box) throw new Error(`${shot.key}: nothing to photograph on /dev/plus-shots/${shot.page}`);
			const pad = shot.pad ?? 0;
			const x = Math.max(0, box.x - pad);
			const clip = {
				x,
				y: Math.max(0, box.y - pad),
				width: Math.round(Math.min(box.width + 2 * pad, viewport.width - x)),
				height: Math.round(Math.min(box.height + 2 * pad, shot.cap[form]))
			};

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
