/**
 * Live check — the real routes, the real upstreams, real payloads.
 *
 *   npm run check:api
 *
 * `npm run check` proves the code typechecks and `npm run build` proves it
 * ships. Neither says whether Cboe, Nasdaq, CNN and Stocktwits still answer the
 * way the adapters believe they do, and that is the one thing a stub can never
 * tell you: an upstream renaming a field is invisible to a test that supplies
 * the field itself.
 *
 * So this loads the app's own modules through Vite — same aliases, same runes —
 * and puts them on the wire. It asserts *shapes* rather than values, because
 * every value here is a real market figure and will be different tomorrow.
 *
 * It also loads the whole state layer, which catches the class of failure a
 * typecheck cannot: a circular import between the runes stores, or a module
 * that throws while initialising.
 */

import { createRequire } from 'node:module';

const require = createRequire(new URL('../package.json', import.meta.url));
const { createServer } = require('vite');

const ROOT = new URL('..', import.meta.url).pathname;

let failures = 0;
let checks = 0;

function check(label, cond, detail) {
	checks += 1;
	if (cond) {
		console.log(`  \x1b[32mok\x1b[0m   ${label}`);
	} else {
		failures += 1;
		const extra = detail === undefined ? '' : ` — ${JSON.stringify(detail)?.slice(0, 200)}`;
		console.log(`  \x1b[31mFAIL\x1b[0m ${label}${extra}`);
	}
}

const section = (name) => console.log(`\n\x1b[1m${name}\x1b[0m`);

let upstreamCalls = 0;
const nativeFetch = globalThis.fetch;
globalThis.fetch = (url, init) => {
	const host = String(url);
	if (!host.startsWith('/')) upstreamCalls += 1;
	return nativeFetch(url, init);
};

const server = await createServer({
	configFile: `${ROOT}vite.config.ts`,
	server: { middlewareMode: true },
	logLevel: 'error'
});

const num = (v) => typeof v === 'number' && Number.isFinite(v);
/** Optional: absent is fine, but present must be the right type. */
const optNum = (v) => v === undefined || num(v);
const str = (v) => typeof v === 'string' && v.length > 0;

try {
	const market = await server.ssrLoadModule('/src/lib/server/market.ts');
	const chain = await server.ssrLoadModule('/src/lib/server/chain.ts');
	const tape = await server.ssrLoadModule('/src/lib/server/tape.ts');
	const screen = await server.ssrLoadModule('/src/lib/server/screen.ts');
	const stocktwits = await server.ssrLoadModule('/src/lib/server/sources/stocktwits.ts');
	const nasdaq = await server.ssrLoadModule('/src/lib/server/sources/nasdaq.ts');

	/* ---- Price ---------------------------------------------------------- */

	section('Snapshots');
	const snaps = await market.snapshots(['AAPL', 'NVDA', 'SPY']);
	check('three symbols answered', snaps.length === 3, snaps.map((s) => s.symbol));
	for (const s of snaps) {
		check(
			`${s.symbol} has a price and a previous close`,
			num(s.px) && num(s.prevClose) && num(s.pct),
			s
		);
		check(`${s.symbol} names its source`, s.source === 'cboe' || s.source === 'nasdaq', s.source);
	}

	section('Extended hours');
	const ext = await nasdaq.extendedHours('AAPL');
	check('answers with a session', ['pre', 'post', 'closed'].includes(ext?.session), ext);
	check('price is a number when present', optNum(ext?.px), ext);

	/* ---- Bars ----------------------------------------------------------- */

	section('Bars');
	const daily = await market.bars('AAPL', '1Y');
	check('a year of daily bars', daily.length > 180, daily.length);
	check('ascending by date', daily[0].date < daily[daily.length - 1].date, [
		daily[0]?.date,
		daily[daily.length - 1]?.date
	]);
	check(
		'each bar is OHLC',
		daily.every((b) => num(b.open) && num(b.high) && num(b.low) && num(b.close)),
		daily[0]
	);
	const intraday = await market.bars('AAPL', '1D');
	check('intraday bars exist', intraday.length > 0, intraday.length);
	check(
		'intraday carries no fabricated volume',
		intraday.every((b) => b.volume === undefined),
		intraday[0]
	);

	/* ---- The company record --------------------------------------------- */

	section('Company record');
	const aapl = await market.company('AAPL');
	check('identity', str(aapl?.name) && str(aapl?.symbol), aapl?.name);
	check('market cap in whole units', num(aapl?.marketCap) && aapl.marketCap > 1e11, aapl?.marketCap);
	check('trailing P/E', optNum(aapl?.peTTM), aapl?.peTTM);
	check('price target', optNum(aapl?.targets?.mean), aapl?.targets);
	check('short interest', optNum(aapl?.shortInterest?.percentOfShares), aapl?.shortInterest);
	check('implied vol', optNum(aapl?.volatility?.iv30), aapl?.volatility);
	check('options positioning', optNum(aapl?.positioning?.putCallOI), aapl?.positioning);
	check('trailing returns', optNum(aapl?.returns?.d5), aapl?.returns);
	check('relative strength', optNum(aapl?.returns?.relative5d), aapl?.returns?.relative5d);
	check('partial is a list', Array.isArray(aapl?.partial), aapl?.partial);

	// An ETF has no fundamentals worth the name. It must still resolve rather
	// than throwing, and must report absence rather than zeros.
	const spy = await market.company('SPY');
	check('an ETF still resolves', str(spy?.name), spy?.name);

	/* ---- Reported earnings ----------------------------------------------- */

	section('Earnings history');
	const wmtEarnings = await market.earningsHistory('WMT');
	const prints = wmtEarnings.prints;
	check('prints returned', prints.length > 0, wmtEarnings.quarters);
	check('quarters counts what came back', wmtEarnings.quarters === prints.length, wmtEarnings);

	// Four is the ceiling this upstream carries and the panel labels itself from
	// it. A day when Nasdaq starts answering with more is a day the tab can say
	// eight — so this asserts the count is *reported*, not that it is four.
	check('at most four quarters, as documented', prints.length <= 4, prints.length);
	check(
		'newest first',
		prints.every((p, i) => i === 0 || prints[i - 1].reported >= p.reported),
		prints.map((p) => p.reported)
	);

	// The reported date is the field the whole panel turns on: without it there
	// is no anchor to measure a reaction from, and the server drops the row.
	check(
		'every print carries an ISO reported date',
		prints.every((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.reported)),
		prints.map((p) => p.reported)
	);
	check('eps estimate', prints.every((p) => optNum(p.epsEstimate)), prints[0]);
	check('eps actual', prints.every((p) => optNum(p.epsActual)), prints[0]);
	check(
		'revenue is whole units when present',
		prints.every((p) => p.revenueActual === undefined || p.revenueActual > 1e9),
		prints.map((p) => p.revenueActual)
	);

	// Two documented absences. If either ever starts arriving, the column that
	// draws it is already on screen and this is the check that says so.
	check(
		'no revenue consensus is published',
		prints.every((p) => p.revenueEstimate === undefined),
		prints.map((p) => p.revenueEstimate)
	);
	check(
		'no guidance is published',
		prints.every((p) => p.guidance === undefined),
		prints.map((p) => p.guidance)
	);

	// An ETF has never reported. That is a 200 with nothing in it, not a 404 —
	// the tab says so rather than raising the stale banner.
	const spyEarnings = await market.earningsHistory('SPY');
	check('an ETF has no reported quarters', spyEarnings.prints.length === 0, spyEarnings.quarters);

	/* ---- The option chain ------------------------------------------------ */

	section('Option chain');
	const ch = await chain.optionChain('AAPL');
	check('spot and expiries', num(ch?.spot) && ch?.expiries.length > 0, ch?.expiries?.length);
	check('rows around the money', (ch?.rows.length ?? 0) > 4, ch?.rows.length);
	check('at-the-money implied vol', optNum(ch?.atmIv), ch?.atmIv);
	check('max pain', optNum(ch?.maxPain), ch?.maxPain);
	const withIv = ch?.rows.find((r) => r.callIv !== undefined || r.putIv !== undefined);
	check('per-leg implied vol is carried', withIv !== undefined, ch?.rows?.[0]);
	check(
		'greeks are per leg, not shared',
		ch?.rows.every((r) => optNum(r.callGamma) && optNum(r.putGamma)),
		ch?.rows?.[0]
	);

	// Most listings have no options root. That must read as absence, not error.
	const none = await chain.optionChain('BRK.A');
	check('a name with no options returns null', none === null, none);

	/* ---- The tape -------------------------------------------------------- */

	section('The tape');
	const overview = await tape.overview();
	check('sectors', overview.sectors.length > 3, overview.sectors.length);
	check('breadth counted over the universe', overview.advancing + overview.declining > 100, {
		up: overview.advancing,
		down: overview.declining
	});
	check('session status', typeof overview.status === 'string', overview.status);
	check('fear & greed is market-wide', optNum(overview.fearGreed?.score), overview.fearGreed);
	check(
		'sector tiles carry a cap and a move',
		overview.sectors[0].names.every((n) => num(n.cap) && num(n.pct)),
		overview.sectors[0]?.names?.[0]
	);

	section('Universe');
	const rows = await tape.screenerUniverse(50);
	check('rows returned', rows.length === 50, rows.length);
	check(
		'each row has price, cap and sector',
		rows.every((r) => num(r.px) && num(r.marketCap) && str(r.sector)),
		rows[0]
	);

	/* ---- Screener columns ------------------------------------------------ */

	section('Screener columns');
	const detail = await screen.screenRows(['AAPL', 'MSFT']);
	check('two rows hydrated', detail.length === 2, detail.map((d) => d.symbol));
	check(
		'RSI is a percentage',
		detail.every((d) => d.rsi14 === undefined || (d.rsi14 >= 0 && d.rsi14 <= 100)),
		detail
	);
	check('consensus is a word or absent', detail.every((d) => d.consensus === undefined || str(d.consensus)), detail);

	/* ---- Lookup, the wire and the crowd --------------------------------- */

	section('Lookup and the wire');
	const matches = await tape.search('app', 5);
	check('lookup returns listings', matches.length > 0, matches[0]);
	const wire = await tape.news(undefined, 5);
	check('the wire has articles', wire.length > 0, wire[0]?.title);
	check('articles link out', wire.every((a) => str(a.url)), wire[0]);

	section('The crowd');
	const crowd = await stocktwits.crowd('AAPL');
	check('messages sampled', num(crowd?.messages) && crowd.messages > 0, crowd?.messages);
	check(
		'a split only when something is tagged',
		crowd?.tagged > 0 ? num(crowd.bullish) : crowd?.bullish === undefined,
		{ tagged: crowd?.tagged, bullish: crowd?.bullish }
	);
	check('buzz series', Array.isArray(crowd?.buzz) && crowd.buzz.length > 0, crowd?.buzz?.length);
	check('window is stated', optNum(crowd?.spanHours), crowd?.spanHours);

	/* ---- The state layer ------------------------------------------------- */

	section('State layer loads');
	// Not a network check. This is what catches a circular import between the
	// runes stores, or a module that throws while initialising — neither of
	// which a typecheck sees, and both of which break the app on first paint.
	for (const mod of [
		'live',
		'company',
		'feed',
		'bars',
		'chain',
		'crowd',
		'tape',
		'universe',
		'screener',
		'search',
		'lookup',
		'watchlist',
		'selection',
		'terminal',
		'earningsHistory'
	]) {
		try {
			const loaded = await server.ssrLoadModule(`/src/lib/state/${mod}.svelte.ts`);
			check(`state/${mod}`, Object.keys(loaded).length > 0);
		} catch (e) {
			check(`state/${mod}`, false, e.message);
		}
	}

	section('Domain modules load');
	for (const mod of [
		'quote',
		'sentiment',
		'options',
		'checks',
		'theRead',
		'chart',
		'heat',
		'screenerQuery',
		'search',
		'news',
		'indicators',
		'stats',
		'format',
		'earnings'
	]) {
		try {
			await server.ssrLoadModule(`/src/lib/domain/${mod}.ts`);
			check(`domain/${mod}`, true);
		} catch (e) {
			check(`domain/${mod}`, false, e.message);
		}
	}
} catch (e) {
	console.error(`\n\x1b[31mThrew:\x1b[0m ${e?.stack ?? e}`);
	failures += 1;
} finally {
	console.log(
		`\n${checks - failures}/${checks} checks passed · ${upstreamCalls} upstream requests spent`
	);
	await server.close();
	process.exit(failures ? 1 : 0);
}
