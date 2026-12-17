import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	OG_IMAGE,
	SITE_HEAD,
	SITE_TITLE,
	SITE_URL,
	escapeHtml,
	headFor,
	memberTitle,
	rewriteHead,
	routeTags,
	terminalTitle,
	viewTitle
} from './pageHead';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const APP_HTML = read('../../app.html');
const DESK = read('../../styles/tokens.css').match(/--desk:\s*(#[0-9a-f]{6})/i)?.[1];

describe('tab titles (#423)', () => {
	it('names each view, ending on the site', () => {
		expect(viewTitle('map')).toBe('S&P 500 map · Meridian');
		expect(viewTitle('screener')).toBe('Screener · Meridian');
		expect(viewTitle('macro')).toBe('Macro · Meridian');
		expect(viewTitle('politicians')).toBe('Congress · Meridian');
	});

	it('follows the headline in the header’s formatters, a true minus', () => {
		expect(terminalTitle('NVDA', 122.55, 2.79)).toBe('NVDA 122.55 +2.79% · Meridian');
		expect(terminalTitle('NVDA', 1234.5, -0.4)).toBe('NVDA 1,234.50 −0.40% · Meridian');
		expect(terminalTitle('SPY', 600, 0)).toBe('SPY 600.00 +0.00% · Meridian');
	});

	it('is the symbol alone while pending or when the move is absent', () => {
		expect(terminalTitle('NVDA')).toBe('NVDA · Meridian');
		expect(terminalTitle('NVDA', 122.55)).toBe('NVDA · Meridian');
		expect(terminalTitle('NVDA', undefined, 2.79)).toBe('NVDA · Meridian');
		expect(terminalTitle('NVDA', Number.NaN, 1)).toBe('NVDA · Meridian');
	});

	it('is the site’s title before a symbol is chosen', () => {
		expect(terminalTitle('')).toBe(SITE_TITLE);
		expect(SITE_TITLE).toBe('Meridian — the stock terminal that tells you what it thinks');
	});

	it('names a member once the page has them', () => {
		expect(memberTitle('Nancy Pelosi')).toBe('Nancy Pelosi · Congress · Meridian');
		expect(memberTitle(undefined)).toBe('Congress · Meridian');
		expect(memberTitle('  ')).toBe('Congress · Meridian');
	});
});

describe('unfurl tags by path (#424)', () => {
	const names: Record<string, string> = { NVDA: 'NVIDIA Corporation', 'BRK.B': 'Berkshire Hathaway Inc.' };
	const nameOf = (s: string) => names[s];

	it('names the company where the server holds it', () => {
		const t = headFor('/terminal/NVDA', nameOf);
		expect(t.title).toBe('NVDA · Meridian');
		expect(t.description).toMatch(/^NVIDIA Corporation \(NVDA\) on Meridian: /);
		expect(t.url).toBe(`${SITE_URL}/terminal/NVDA`);
	});

	it('is the symbol alone where it does not, upper-cased', () => {
		const t = headFor('/terminal/spy', nameOf);
		expect(t.title).toBe('SPY · Meridian');
		expect(t.description).toMatch(/^SPY on Meridian: /);
		expect(t.url).toBe(`${SITE_URL}/terminal/SPY`);
		expect(headFor('/terminal/BRK.B', nameOf).description).toMatch(/^Berkshire/);
	});

	it('unfurls the share cards’ links as the terminal, at their own URL', () => {
		expect(headFor('/terminal/NVDA/earnings', nameOf).url).toBe(`${SITE_URL}/terminal/NVDA/earnings`);
		expect(headFor('/terminal/NVDA/signals', nameOf).title).toBe('NVDA · Meridian');
		expect(headFor('/terminal/NVDA/other', nameOf)).toBe(SITE_HEAD);
	});

	it('gives the views their own words', () => {
		expect(headFor('/map').title).toBe('S&P 500 map · Meridian');
		expect(headFor('/screener').url).toBe(`${SITE_URL}/screener`);
		expect(headFor('/macro').title).toBe('Macro · Meridian');
		expect(headFor('/politicians').title).toBe('Congress · Meridian');
		expect(headFor('/politicians/P000197').url).toBe(`${SITE_URL}/politicians/P000197`);
	});

	it('answers a malformed symbol or an unknown path with the site’s tags', () => {
		for (const path of ['/', '/terminal', '/terminal/NOT_A_SYMBOL!', '/terminal/%E0%A4%A', '/terminal/<script>', '/nowhere', '/map/x', '/politicians/nobody', '/account']) {
			expect(headFor(path, nameOf)).toBe(SITE_HEAD);
		}
	});
});

describe('the shell', () => {
	it('carries every site-wide route tag exactly as rewriteHead looks for it', () => {
		for (const tag of routeTags(SITE_HEAD)) expect(APP_HTML).toContain(tag);
	});

	it('carries the image, the card and the colour', () => {
		expect(APP_HTML).toContain(`<meta property="og:image" content="${SITE_URL}${OG_IMAGE.path}" />`);
		expect(APP_HTML).toContain(`<meta property="og:image:alt" content="${escapeHtml(OG_IMAGE.alt)}" />`);
		expect(APP_HTML).toContain('<meta name="twitter:card" content="summary_large_image" />');
		expect(APP_HTML).toContain(`<meta name="theme-color" content="${DESK}" />`);
	});

	it('copies --desk into the manifest', () => {
		const manifest = JSON.parse(read('../../../static/manifest.webmanifest'));
		expect(DESK).toBeDefined();
		expect(manifest.theme_color).toBe(DESK);
		expect(manifest.background_color).toBe(DESK);
		expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(['192x192', '512x512']);
	});

	it('swaps a route’s tags in, escaped, and leaves the rest', () => {
		const out = rewriteHead(APP_HTML, headFor('/terminal/AT', () => 'AT&T <Inc> "Common"'));
		expect(out).toContain('<title>AT · Meridian</title>');
		expect(out).toContain('content="AT&amp;T &lt;Inc&gt; &quot;Common&quot; (AT) on Meridian:');
		expect(out).toContain('<meta property="og:url" content="https://meridianstock.app/terminal/AT" />');
		expect(out).not.toContain(SITE_TITLE);
		expect(out).toContain('<meta name="theme-color"');
		expect(out).toContain('%sveltekit.head%');
		expect(rewriteHead(APP_HTML, SITE_HEAD)).toBe(APP_HTML);
	});
});
