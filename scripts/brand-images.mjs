#!/usr/bin/env node
/**
 * The brand images: `npm run brand:images` (#424).
 *
 * What a link to Meridian unfurls with and what a home screen shows: the
 * 1200 × 630 link card (`static/og.png`, the `og:image` in `src/app.html`),
 * the favicon's tile at 180 px for iOS (`static/apple-touch-icon.png`) and at
 * 192 and 512 px for `static/manifest.webmanifest`. They are drawn by the
 * dev-only page `/dev/brand/{og,icon}` from the app's own Logo, fonts and
 * tokens, and photographed here as PNGs by the browser itself (no image
 * library to install).
 *
 * Run it after the mark, a font or `--desk` / `--panel` / `--accent` changes,
 * and commit what it writes. It starts `vite dev` unless one is already
 * answering on the port (`BRAND_IMAGES_PORT`, default 5188), and needs
 * playwright-core and a Chromium, as `check:ui` does (`PLAYWRIGHT_ROOT`,
 * `CHROME_PATH`).
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = Number(process.env.BRAND_IMAGES_PORT ?? 5188);
const BASE = `http://localhost:${PORT}`;
const OUT = join(ROOT, 'static');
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

/** Each file: the capture page and the pixel size it is photographed at. */
const IMAGES = [
	{ file: 'og.png', page: 'og', width: 1200, height: 630 },
	{ file: 'apple-touch-icon.png', page: 'icon', width: 180, height: 180 },
	{ file: 'icon-192.png', page: 'icon', width: 192, height: 192 },
	{ file: 'icon-512.png', page: 'icon', width: 512, height: 512 }
];

async function alive() {
	try {
		return (await fetch(`${BASE}/dev/brand/icon`)).ok;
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

try {
	for (const image of IMAGES) {
		const page = await browser.newPage({ viewport: { width: image.width, height: image.height }, deviceScaleFactor: 1 });
		await page.goto(`${BASE}/dev/brand/${image.page}`, { waitUntil: 'networkidle' });
		await page.locator('[data-brand-image]').waitFor();
		await page.evaluate(() => document.fonts.ready);
		await page.screenshot({ path: join(OUT, image.file), clip: { x: 0, y: 0, width: image.width, height: image.height } });
		console.log(`static/${image.file}  ${image.width}×${image.height}`);
		await page.close();
	}
} finally {
	await browser.close();
	if (server) process.kill(process.platform === 'win32' ? server.pid : -server.pid);
}
