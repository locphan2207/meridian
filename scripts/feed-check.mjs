/**
 * Live feed check — the real endpoints, the real adapter, real payloads.
 *
 *   npm run check:feed
 *
 * `npm run check` proves the code typechecks and `npm run build` proves it
 * ships. Neither says whether Finnhub answers the way `finnhub.ts` believes it
 * does, and that is the one thing a stub can never tell you: a vendor renaming
 * a field is invisible to a test that supplies the field itself.
 *
 * So this loads the actual modules through Vite — the same $lib aliases, the
 * same `.svelte.ts` runes, the same `.env` — and puts them on the wire. It
 * spends about a dozen of the free tier's 60 calls a minute.
 */

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createServer } = require('vite');

const ROOT = new URL('..', import.meta.url).pathname;

/* ---- Reporting --------------------------------------------------------- */

let failures = 0;
let checks = 0;

function check(label, cond, detail) {
	checks += 1;
	if (cond) {
		console.log(`  \x1b[32mok\x1b[0m   ${label}`);
	} else {
		failures += 1;
		const extra = detail === undefined ? '' : ` — ${JSON.stringify(detail)}`;
		console.log(`  \x1b[31mFAIL\x1b[0m ${label}${extra}`);
	}
}

const section = (name) => console.log(`\n\x1b[1m${name}\x1b[0m`);

/* ---- Count what we spend ----------------------------------------------- */

let restCalls = 0;
const nativeFetch = globalThis.fetch;
globalThis.fetch = (url, init) => {
	if (String(url).includes('finnhub.io')) restCalls += 1;
	return nativeFetch(url, init);
};

// No `root`: SvelteKit sets its own from the working directory, and passing one
// only earns a warning. Run this from the project root — `npm run` does.
const server = await createServer({
	configFile: `${ROOT}vite.config.ts`,
	server: { middlewareMode: true },
	logLevel: 'error'
});

try {
	const { configured, MODE } = await server.ssrLoadModule('/src/lib/data/transport.ts');

	if (!configured) {
		console.log(
			'\nNo API key, so there is nothing to check against.\n\n' +
				'  1. Get one free (no card) at https://finnhub.io/register\n' +
				'  2. cp .env.example .env\n' +
				'  3. Put the key in VITE_FINNHUB_KEY\n' +
				'  4. npm run check:feed\n\n' +
				'Until then the app runs fully simulated, which is a supported state:\n' +
				'prices come from mock/db.ts and search matches the 60 local names.\n'
		);
		process.exit(2);
	}

	console.log(`\nMode: ${MODE}. Spending from the free tier's 60 calls/minute.`);

	const { finnhub } = await server.ssrLoadModule('/src/lib/data/finnhub.ts');
	const { live } = await server.ssrLoadModule('/src/lib/state/live.svelte.ts');
	const { lookup } = await server.ssrLoadModule('/src/lib/state/lookup.svelte.ts');
	const { searchModel } = await server.ssrLoadModule('/src/lib/domain/search.ts');

	/* ---- Snapshots ------------------------------------------------------ */

	section('snapshot — /quote');
	const snaps = await finnhub.snapshot(['AAPL', 'NVDA', 'MSFT']);
	check('answers for every symbol asked', snaps.length === 3, snaps.map((s) => s.symbol));

	const aapl = snaps.find((s) => s.symbol === 'AAPL');
	check('carries a last price', aapl?.px > 0, aapl?.px);
	check('carries a previous close', aapl?.prevClose > 0, aapl?.prevClose);
	check('carries the session open/high/low', aapl?.open > 0 && aapl?.high >= aapl?.low, aapl);
	check('high is not below last', aapl?.high >= aapl?.px, { high: aapl?.high, px: aapl?.px });
	check('stamped in ms, not seconds', aapl?.at > 1e12, aapl?.at);
	check('stamp is not in the future', aapl?.at <= Date.now() + 60_000, new Date(aapl?.at).toISOString());

	const move = ((aapl.px - aapl.prevClose) / aapl.prevClose) * 100;
	check('day move is a plausible figure', Math.abs(move) < 30, `${move.toFixed(2)}%`);
	console.log(`       AAPL ${aapl.px} (${move >= 0 ? '+' : ''}${move.toFixed(2)}%)`);

	section('snapshot — an unlisted symbol');
	const junk = await finnhub.snapshot(['ZZZZZZ']);
	check('is omitted rather than returned as zeros', junk.length === 0, junk);

	/* ---- Listing lookup ------------------------------------------------- */

	section('lookup — /search');
	const apple = await finnhub.lookup('apple');
	const appleSyms = apple.map((h) => h.symbol);
	check('returns results', apple.length > 0, appleSyms);
	check('finds AAPL for a company name', appleSyms.includes('AAPL'), appleSyms);
	check('every symbol is US-shaped', apple.every((h) => /^[A-Z]{1,5}(\.[A-Z])?$/.test(h.symbol)), appleSyms);
	check('no duplicate symbols', new Set(appleSyms).size === appleSyms.length, appleSyms);
	check('every row carries a name', apple.every((h) => h.name.length > 0), apple);
	check('respects the row cap', apple.length <= 8, apple.length);
	console.log(`       ${apple.map((h) => `${h.symbol} (${h.type || 'untyped'})`).join(', ')}`);

	const nvda = await finnhub.lookup('nvda');
	check('an exact ticker ranks first', nvda[0]?.symbol === 'NVDA', nvda.map((h) => h.symbol));

	/* ---- The wire ------------------------------------------------------- */

	section('headlines — /news');
	const wire = await finnhub.headlines();
	check('returns headlines', wire.length > 0, wire.length);
	check('every item has a title', wire.every((h) => h.title.length > 0));
	check('every item has a link', wire.every((h) => h.url.startsWith('http')));
	check('every item has a source', wire.every((h) => h.source.length > 0));
	check('timestamps are ms', wire.every((h) => h.at > 1e12), wire[0]?.at);
	check('newest item is recent', Date.now() - wire[0].at < 7 * 864e5, new Date(wire[0].at).toISOString());
	check('related is an array', wire.every((h) => Array.isArray(h.related)));
	const tagged = wire.filter((h) => h.related.length);
	check('some items carry tickers', tagged.length > 0, `${tagged.length}/${wire.length}`);
	console.log(`       "${wire[0].title.slice(0, 68)}…" — ${wire[0].source}`);

	/* ---- The company record --------------------------------------------- */

	section('profile — /stock/profile2');
	const profile = await finnhub.profile('AAPL');
	check('returns a record', profile !== null, profile);
	check('carries the company name', profile?.name?.length > 0, profile?.name);
	check('carries an industry', profile?.industry?.length > 0, profile?.industry);
	check('market cap is in millions, not units', profile?.marketCap > 1e5, profile?.marketCap);
	console.log(`       ${profile?.name} — ${profile?.industry}, ${profile?.exchange}`);

	section('profile — an unlisted symbol');
	check('is null rather than an empty record', (await finnhub.profile('ZZZZZZ')) === null);

	section('fundamentals — /stock/metric');
	const f = await finnhub.fundamentals('AAPL');
	check('returns a record', f !== null);
	// Every field is optional by design, so the assertion is that the *alias
	// lists* found something — a vendor rename shows up here as a blank field,
	// which is exactly the failure a stubbed test cannot see.
	check('resolved a trailing P/E', typeof f?.peTTM === 'number', f?.peTTM);
	check('resolved trailing EPS', typeof f?.epsTTM === 'number', f?.epsTTM);
	check('resolved a beta', typeof f?.beta === 'number', f?.beta);
	check('resolved the 52-week high', f?.week52High > 0, f?.week52High);
	check('resolved the 52-week low', f?.week52Low > 0, f?.week52Low);
	check('52-week high is above the low', f?.week52High > f?.week52Low, [f?.week52Low, f?.week52High]);
	check('resolved an average volume', f?.avgVolume > 0, f?.avgVolume);
	check('average volume is in millions', f?.avgVolume < 1e4, f?.avgVolume);
	check('resolved a 52-week return', typeof f?.return52W === 'number', f?.return52W);
	const missing = Object.entries(f ?? {}).filter(([, v]) => v === undefined).map(([k]) => k);
	console.log(`       P/E ${f?.peTTM?.toFixed(1)} · EPS ${f?.epsTTM} · beta ${f?.beta?.toFixed(2)}`);
	console.log(`       52w ${f?.week52Low}–${f?.week52High} · vol ${f?.avgVolume?.toFixed(1)}M`);
	if (missing.length) console.log(`       absent: ${missing.join(', ')}`);

	section('ratings — /stock/recommendation');
	const r = await finnhub.ratings('AAPL');
	check('returns a record', r !== null);
	check('carries a period', /^\d{4}-\d{2}-\d{2}$/.test(r?.period ?? ''), r?.period);
	const firms = (r?.strongBuy ?? 0) + (r?.buy ?? 0) + (r?.hold ?? 0) + (r?.sell ?? 0) + (r?.strongSell ?? 0);
	check('some firms are covering', firms > 0, firms);
	console.log(`       ${r?.period}: ${r?.strongBuy}/${r?.buy}/${r?.hold}/${r?.sell}/${r?.strongSell} (sb/b/h/s/ss)`);

	section('company news — /company-news');
	const cn = await finnhub.companyNews('AAPL');
	check('returns articles', cn.length > 0, cn.length);
	check('every item has a title', cn.every((h) => h.title.length > 0));
	check('every item has a link', cn.every((h) => h.url.startsWith('http')));
	check('timestamps are ms', cn.every((h) => h.at > 1e12), cn[0]?.at);
	check('newest first', cn.every((h, i) => i === 0 || cn[i - 1].at >= h.at));
	check('respects the row cap', cn.length <= 40, cn.length);
	if (cn.length) console.log(`       "${cn[0].title.slice(0, 68)}…" — ${cn[0].source}`);

	section('earnings — /calendar/earnings');
	const cal = await finnhub.earnings('AAPL');
	check('returns an array', Array.isArray(cal), cal);
	check('every row is dated YYYY-MM-DD', cal.every((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date)), cal[0]);
	check('soonest first', cal.every((e, i) => i === 0 || cal[i - 1].date <= e.date));
	console.log(
		cal.length ? `       next: ${cal[0].date} Q${cal[0].quarter} ${cal[0].year}` : '       none scheduled in the window — valid between announcements'
	);

	/* ---- The drawer, end to end ----------------------------------------- */

	section('company state — what the drawer renders');
	const { company, nextEarnings } = await server.ssrLoadModule('/src/lib/state/company.svelte.ts');
	const { statistics } = await server.ssrLoadModule('/src/lib/domain/quote.ts');
	const { sentiment } = await server.ssrLoadModule('/src/lib/domain/sentiment.ts');
	const { newsFeed } = await server.ssrLoadModule('/src/lib/domain/news.ts');

	check('a provider is available to ask', company.available === true);
	company.load('AAPL');
	await new Promise((res) => setTimeout(res, 6000));

	const record = company.get('AAPL');
	check('the record settled', record.settled === true);
	check('no error', record.error === undefined, record.error);
	check('it holds fundamentals', record.fundamentals !== undefined);
	check('it holds ratings', record.ratings !== undefined);
	check('it holds news', (record.news?.length ?? 0) > 0, record.news?.length);

	// The point of the whole exercise: rows that used to be simulated aren't.
	const grid = statistics('AAPL');
	const real = grid.filter((s) => !s.sim);
	check('most of the key-statistics grid is real', real.length >= 8, `${real.length}/${grid.length}`);
	check('short interest is still marked simulated', grid.find((s) => s.k === 'Short interest')?.sim === true);
	check('implied vol is still marked simulated', grid.find((s) => s.k === 'Implied vol')?.sim === true);
	for (const s of grid) console.log(`       ${s.k.padEnd(16)} ${String(s.v).padStart(10)}${s.sim ? '  sim' : ''}`);

	const sent = sentiment('AAPL');
	check('analyst coverage is real', sent.coverageReal === true);
	check('the consensus reads from real counts', sent.ratingCount > 0, sent.ratingCount);
	console.log(`       ${sent.consensus} — ${sent.ratingCount} firms, score ${sent.score.toFixed(2)}`);

	const tab = newsFeed('AAPL', record.news);
	check('the news tab shows real articles', tab.real === true);
	check('real rows carry a link', tab.items.every((i) => i.url?.startsWith('http')));
	check('real rows carry no fabricated move', tab.items.every((i) => i.move === undefined));

	/* ---- The whole search path ------------------------------------------ */

	section('search — end to end');
	lookup.warm();
	lookup.query('roku');
	await new Promise((r) => setTimeout(r, 2500));

	check('listings settled', lookup.symbols.length > 0, lookup.symbols.map((s) => s.symbol));
	check('resolved matches what was asked', lookup.resolved === 'roku', lookup.resolved);
	check('no error', lookup.error === undefined, lookup.error);
	check('not stuck loading', lookup.loading === false);
	check('the wire loaded', lookup.headlines.length > 0, lookup.headlines.length);

	const model = searchModel('roku', ['NVDA'], {
		symbols: lookup.symbols,
		query: lookup.resolved,
		headlines: lookup.headlines,
		loading: lookup.loading,
		available: lookup.available
	});

	const listings = model.groups.find((g) => g.label === 'Listings');
	check('a listing group rendered', Boolean(listings?.items.length), model.groups.map((g) => g.label));
	check('listings are not runnable', listings?.items.every((i) => i.action === undefined) ?? false);

	const priced = listings?.items.filter((i) => i.value !== undefined) ?? [];
	check('live.prime quoted the rows', priced.length > 0, listings?.items.map((i) => [i.lead, i.value]));

	for (const group of model.groups) {
		console.log(`       ${group.label} — ${group.hint}`);
		for (const item of group.items) {
			const right = item.value ? `${item.value} ${item.change?.toFixed(2)}%` : (item.meta ?? '');
			console.log(`         ${item.lead.slice(0, 52).padEnd(54)} ${right}`);
		}
	}

	section('search — a name the terminal covers');
	lookup.query('nvidia');
	await new Promise((r) => setTimeout(r, 2000));
	const nv = searchModel('nvda', [], {
		symbols: lookup.symbols,
		query: lookup.resolved,
		headlines: lookup.headlines,
		loading: false,
		available: true
	});
	const symbols = nv.groups.find((g) => g.label === 'Symbols');
	check('NVDA is runnable', symbols?.items[0]?.action?.to === 'symbol', symbols?.items[0]);
	check('and quotes a live price', symbols?.items[0]?.value !== undefined, symbols?.items[0]?.value);
	const shown = parseFloat((symbols?.items[0]?.value ?? '0').replace(/,/g, ''));
	const fresh = live.get('NVDA')?.px;
	check('the price on the row is the live one', fresh === undefined || shown === fresh, { shown, fresh });
	console.log(`       NVDA ${symbols?.items[0]?.value} (${symbols?.items[0]?.change?.toFixed(2)}%)`);

	/* ---- The stream ----------------------------------------------------- */

	section('stream — websocket');
	const streamed = await new Promise((resolve) => {
		const seen = { status: [], trades: 0, symbols: new Set() };
		const stop = finnhub.stream(
			['AAPL', 'NVDA', 'TSLA', 'SPY'],
			(trades) => {
				seen.trades += trades.length;
				for (const t of trades) seen.symbols.add(t.symbol);
			},
			(s) => seen.status.push(s)
		);
		setTimeout(() => {
			stop();
			resolve(seen);
		}, 12_000);
	});

	check('the socket opened', streamed.status.includes('open'), streamed.status);
	if (streamed.trades > 0) {
		check('prints arrived', streamed.trades > 0, `${streamed.trades} prints`);
		check('prints name their symbol', streamed.symbols.size > 0, [...streamed.symbols]);
		console.log(`       ${streamed.trades} prints across ${streamed.symbols.size} symbols in 12s`);
	} else {
		console.log('       no prints in 12s — expected outside 09:30–16:00 ET; the app polls instead');
	}
} finally {
	await server.close();
}

console.log(`\n${restCalls} REST calls spent.`);
console.log(
	failures
		? `\x1b[31m${failures} of ${checks} checks failed.\x1b[0m`
		: `\x1b[32mAll ${checks} checks passed against the live feed.\x1b[0m`
);
process.exit(failures ? 1 : 0);
