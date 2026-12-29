/**
 * Live check — the real routes, the real upstreams, real payloads.
 *
 *   npm run check:api
 *
 * `npm run check` proves the code typechecks and `npm run build` proves it
 * ships. Neither says whether Nasdaq, CNN, Stocktwits and State Street
 * still answer the way the adapters believe they do, and that is the one thing
 * a stub can never tell you: an upstream renaming a field is invisible to a
 * test that supplies the field itself.
 *
 * So this loads the app's own modules through Vite — same aliases, same runes —
 * and puts them on the wire. It asserts *shapes* rather than values, because
 * every value here is a real market figure and will be different tomorrow.
 *
 * It also loads the whole state layer, which catches the class of failure a
 * typecheck cannot: a circular import between the runes stores, or a module
 * that throws while initialising.
 */

import { existsSync } from 'node:fs';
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
/** Every option-chain URL put on the wire, to count how many reads a chain costs. */
const chainUrls = [];
globalThis.fetch = (url, init) => {
	const host = String(url);
	if (!host.startsWith('/')) upstreamCalls += 1;
	if (/\/option-chain\?/.test(host)) chainUrls.push(host);
	return nativeFetch(url, init);
};

/**
 * Runs one section's reads and reports a throw as a failed check in the
 * upstream's own words, then lets the run go on to the next section. Used where
 * a section sits on the price store: when Nasdaq's batch quote is in an outage
 * (code 3004, "Error while calling vendor") the composition throws a 502, and
 * one section's outage must not end a run whose other sections are healthy.
 * It still counts as a failure — an outage is reported, never passed.
 */
async function guarded(name, fn) {
	try {
		await fn();
	} catch (e) {
		check(`${name}: answered`, false, e?.source ? `${e.source} ${e.status}: ${e.message}` : (e?.message ?? String(e)));
	}
}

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
	const ssga = await server.ssrLoadModule('/src/lib/server/sources/ssga.ts');
	const ownershipMod = await server.ssrLoadModule('/src/lib/server/ownership.ts');
	const macroMod = await server.ssrLoadModule('/src/lib/server/macro.ts');
	const incomeMod = await server.ssrLoadModule('/src/lib/server/income.ts');
	const flowMod = await server.ssrLoadModule('/src/lib/domain/incomeFlow.ts');
	const profileMod = await server.ssrLoadModule('/src/lib/server/profile.ts');
	const commons = await server.ssrLoadModule('/src/lib/server/sources/commons.ts');

	/*
	 * The price store, started the way the app starts it (`hooks.server.ts`
	 * `init`). Snapshots, the tape and the screener all `await prices.ready()`,
	 * which resolves only after the fast tier's first sweep — and this script
	 * never started the store, so that promise never settled and the first
	 * section hung. The same module instance, through the same Vite server, is
	 * the one those compositions read.
	 *
	 * The wait is bounded. A first sweep is ~1,000 names in batches behind the
	 * gate, about a minute; after that the store has answered however it
	 * answered (an outage leaves it empty), and the sections below report what
	 * they got. `ready()` is not awaited unbounded because a gate cool-down
	 * after a Nasdaq refusal can hold the sweep far longer than a check should.
	 */
	section('Price store');
	const priceStore = await server.ssrLoadModule('/src/lib/server/prices.ts');
	priceStore.start();
	const READY_BOUND_MS = 150_000;
	const warmed = await Promise.race([
		priceStore.ready().then(() => true),
		new Promise((r) => setTimeout(() => r(false), READY_BOUND_MS))
	]);
	const held = priceStore.status();
	check(
		'the first fast sweep finished',
		warmed,
		warmed ? undefined : `no first sweep within ${READY_BOUND_MS / 1000}s`
	);
	if (warmed && !held?.held) {
		// Finished with nothing to show: the feed answered nothing, which is the
		// vendor outage when `/api/read` and the quote reads say so below.
		console.log('  \x1b[33mnote\x1b[0m the price store holds nothing after its first sweep');
	}
	console.log(
		`  \x1b[33mnote\x1b[0m store: ${JSON.stringify({
			held: held?.held,
			fast: held?.tiers?.fast?.last,
			roster: held?.roster?.error,
			join: held?.join?.error,
			refusal: held?.refusal?.message
		})?.slice(0, 500)}`
	);

	/* ---- Price ---------------------------------------------------------- */

	section('Snapshots');
	await guarded('Snapshots', async () => {
		const snaps = await market.snapshots(['AAPL', 'NVDA', 'SPY']);
		check(
			'three symbols answered',
			snaps.length === 3,
			snaps.length === 3
				? undefined
				: // The composition drops a name it could not price; the store says why, in Nasdaq's words.
					{ answered: snaps.map((s) => s.symbol), store: priceStore.status()?.tiers?.fast?.last?.firstFailure }
		);
		for (const s of snaps) {
			check(
				`${s.symbol} has a price and a previous close`,
				num(s.px) && num(s.prevClose) && num(s.pct),
				s
			);
			check(`${s.symbol} names its source`, s.source === 'nasdaq', s.source);
		}
	});

	section('Extended hours');
	await guarded('Extended hours', async () => {
		const ext = await market.extendedHours('AAPL');
		check('answers with a session', ['pre', 'post', 'night', 'closed'].includes(ext?.session), ext);
		check('price is a number when present', optNum(ext?.px), ext);
	});

	/* ---- Bars ----------------------------------------------------------- */

	section('Bars');
	await guarded('Bars', async () => {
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
		check(
			'the 1D series is the regular session alone',
			intraday.every((b) => b.session === undefined),
			intraday.find((b) => b.session !== undefined)
		);
		// Empty is a real answer — a weekday mid-morning has no after hours yet —
		// so only the marks are asserted, never a count.
		const outside = await market.extendedBars('AAPL');
		check(
			'extended bars are each marked pre or post',
			outside.every((b) => b.session === 'pre' || b.session === 'post'),
			outside.find((b) => b.session !== 'pre' && b.session !== 'post')
		);
		check(
			'extended bars fall outside the session',
			outside.every((b) => !intraday.some((r) => r.date === b.date)),
			outside.length
		);

		// The read the scheduled 5D collection stores: one session, its stated close,
		// and 26 fifteen-minute closes (14 on an early close) once downsampled.
		const nasdaqSource = await server.ssrLoadModule('/src/lib/server/sources/nasdaq.ts');
		const intradayDomain = await server.ssrLoadModule('/src/lib/domain/intraday.ts');
		const rs = await nasdaqSource.intradaySession('AAPL');
		check('the rs read states a session close', rs.closeMinute === 960 || rs.closeMinute === 780, rs.closeMinute);
		const fifteen = intradayDomain.downsample(rs.bars, rs.closeMinute);
		check(
			'it downsamples to one session of fifteen-minute closes',
			fifteen && fifteen.closes.length === intradayDomain.bucketCount(rs.closeMinute),
			fifteen && [fifteen.date, fifteen.closes.length, fifteen.closes.filter((c) => c === null).length]
		);
	});

	/* ---- The company record --------------------------------------------- */

	section('Company record');
	await guarded('Company record', async () => {
		const aapl = await market.company('AAPL');
		check('identity', str(aapl?.name) && str(aapl?.symbol), aapl?.name);
		check('market cap in whole units', num(aapl?.marketCap) && aapl.marketCap > 1e11, aapl?.marketCap);
		check('trailing P/E', optNum(aapl?.peTTM), aapl?.peTTM);
		check('price target', optNum(aapl?.targets?.mean), aapl?.targets);
		check('short interest', optNum(aapl?.shortInterest?.percentOfFloat), aapl?.shortInterest);
		check('no implied vol on the record', aapl?.volatility === undefined, aapl?.volatility);
		check('options positioning', optNum(aapl?.positioning?.putCallOI), aapl?.positioning);
		check('trailing returns', optNum(aapl?.returns?.d5), aapl?.returns);
		check('relative strength', optNum(aapl?.returns?.relative5d), aapl?.returns?.relative5d);
		check('partial is a list', Array.isArray(aapl?.partial), aapl?.partial);

		// Three of the largest names, read cold. Their reports fall at different
		// points of the cycle, so at any date at least one has a next report on the
		// books — and on a first read, not just once a scan has warmed up. Before
		// the date was read per symbol, every record built while the calendar scan
		// was cold held "No date announced" for its hour, AAPL and WMT included.
		const big = [aapl, await market.company('MSFT'), await market.company('WMT')];
		const dated = big.filter((c) => c?.earnings);
		check(
			'a large name with a report coming reads its next date',
			dated.length > 0,
			big.map((c) => `${c?.symbol}: ${c?.earnings?.date ?? c?.partial}`)
		);
		check(
			'next dates are ISO, today or later, with a known hour',
			dated.every(
				(c) =>
					/^\d{4}-\d{2}-\d{2}$/.test(c.earnings.date) &&
					c.earnings.date >= new Date().toISOString().slice(0, 10) &&
					['', 'bmo', 'amc'].includes(c.earnings.hour)
			),
			dated.map((c) => c.earnings)
		);
		// The upstream question on its own, meant to stay red while the page fails:
		// the record then reports `earnings-date` in `partial` and the tab says the
		// date could not be read, which is not the same as having none.
		let datePageFault;
		try {
			await nasdaq.earningsDate('AAPL');
		} catch (e) {
			datePageFault = e;
		}
		check(
			"Nasdaq's earnings-date page answers for AAPL",
			!datePageFault,
			datePageFault && `${datePageFault.source}: ${datePageFault.message}`
		);

		// An ETF has no fundamentals worth the name. It must still resolve rather
		// than throwing, and must report absence rather than zeros.
		const spy = await market.company('SPY');
		check('an ETF still resolves', str(spy?.name), spy?.name);
		check(
			'an ETF has no next earnings date, and that is not a failure',
			spy?.earnings === undefined && !spy?.partial.includes('earnings-date'),
			[spy?.earnings, spy?.partial]
		);
	});

	/* ---- Reported earnings ----------------------------------------------- */

	section('Earnings history');
	await guarded('Earnings history', async () => {
		// Walmart has reported every quarter for decades, so an empty answer for it
		// is never the truth. Either the prints come back, or the read fails in the
		// upstream's own words — the tab then draws a scoped error rather than
		// telling the reader the company has never reported, which is what it did
		// when Nasdaq's surprise table went silent in October 2026.
		let wmtEarnings = { prints: [], quarters: 0 };
		let wmtFault;
		try {
			wmtEarnings = await market.earningsHistory('WMT');
		} catch (e) {
			wmtFault = e;
		}
		const prints = wmtEarnings.prints;
		check(
			'a company that has reported never reads as having none',
			prints.length > 0 ||
				(wmtFault?.status >= 500 && ['nasdaq/surprise', 'nasdaq/calendar'].includes(wmtFault?.source)),
			wmtFault ? `${wmtFault.source} ${wmtFault.status}: ${wmtFault.message}` : wmtEarnings.quarters
		);
		// The upstream question itself, and it is meant to fail while the table is
		// silent: a green suite over a table that answers nothing would be the check
		// that cannot fail. Asked of `origin`, because the history itself now has
		// another way to its quarters.
		check(
			'the surprise table answers for WMT',
			prints.length > 0 && wmtEarnings.origin === 'surprise',
			wmtFault ? `${wmtFault.source}: ${wmtFault.message}` : wmtEarnings.origin
		);
		// The product question: whichever read answered, Walmart's tab has its year
		// back. On a day the table is silent this is the calendar search, and it is
		// the check that failed on the code before it — a scoped 502 for every stock.
		check(
			"WMT's history has its four quarters, by the table or the calendar",
			prints.length === 4 && !wmtEarnings.missing,
			wmtFault
				? `${wmtFault.source}: ${wmtFault.message}`
				: { origin: wmtEarnings.origin, quarters: wmtEarnings.quarters, missing: wmtEarnings.missing }
		);
		check(
			'origin names the read the dates came from',
			wmtFault || ['surprise', 'calendar'].includes(wmtEarnings.origin),
			wmtEarnings.origin
		);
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
	});

	/* ---- The filed income statement (SEC) --------------------------------- */

	/*
	 * Twelve reads against the SEC: the ticker map once, and companyfacts for
	 * four filers — META (the full shape), AAPL (products for regions), JPM
	 * (a bank) and TSM (a 20-F filer, which must come back absent, not
	 * failed) — plus three for each of META's and AAPL's segments: the
	 * filing's index, its instance and its labels. SPY answers from the ticker
	 * map and a companyfacts 404. Shapes, not values: the latest quarter moves.
	 */
	section('Income statement (SEC)');
	await guarded('Income statement (SEC)', async () => {
		const iso = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
		const meta = await incomeMod.incomeStatement('META');
		const st = meta.statement;
		check('META has a filed statement', !!st && !meta.absent, meta.absent);
		check('dated: start, period, filed', iso(st?.start) && iso(st?.period) && iso(st?.filed), [st?.start, st?.period, st?.filed]);
		check('from a 10-Q or 10-K', /^10-[QK]/.test(st?.form ?? ''), st?.form);
		check('the period is within the last half-year', st && Date.now() - Date.parse(st.period) < 200 * 86400000, st?.period);
		check(
			'revenue, operating income and net income are numbers',
			num(st?.lines.revenue) && num(st?.lines.operatingIncome) && num(st?.lines.netIncome),
			st?.lines
		);
		check('every line is a number or absent', Object.values(st?.lines ?? {}).every(num), st?.lines);
		check('a year-ago quarter about a year back', st?.prev && Math.abs(Date.parse(st.period) - Date.parse(st.prev.period) - 365 * 86400000) < 15 * 86400000, st?.prev?.period);
		check('derived is a list', Array.isArray(st?.derived), st?.derived);
		const metaFlow = st && flowMod.buildGraph(st);
		check('META draws a flow', !!metaFlow?.graph, metaFlow?.refused);

		/*
		 * The segment read: the filing's index, its XBRL instance and its label
		 * linkbase, three more requests for META. The rule is pinned by the
		 * fixtures; this asks whether the documents are where the reader looks,
		 * and whether the filer's labels still arrive.
		 */
		const seg = meta.segments;
		check('META has segments, not a reason', !!seg && !meta.segmentsAbsent, meta.segmentsAbsent);
		check('META is drawn by segment', seg?.by === 'segment', seg?.by);
		check(
			'its segments sum to revenue within half a percent',
			seg && st && Math.abs(seg.revenue.reduce((a, s) => a + s.value, 0) - st.lines.revenue) <= 0.005 * st.lines.revenue,
			seg?.revenue.map((s) => s.value)
		);
		check('every segment has a year-ago figure', seg?.revenue.every((s) => num(s.prev)), seg?.revenue);
		check('Family of Apps nests its products', (seg?.revenue.find((s) => /FamilyOfApps/.test(s.member))?.parts?.length ?? 0) >= 2, seg?.revenue);
		check('labels are the filer’s own', seg?.revenue.some((s) => s.label === 'Family of Apps'), seg?.revenue.map((s) => s.label));
		check('operating income by segment', seg?.operating?.length === seg?.revenue.length, seg?.operating);
		check('META draws the segment column', !!flowMod.buildGraph(st, seg).graph?.nodes.some((n) => n.id.startsWith('seg:')));

		const aaplIncome = await incomeMod.incomeStatement('AAPL');
		check('AAPL is drawn by product, its segments being regions', aaplIncome.segments?.by === 'product', aaplIncome.segments ?? aaplIncome.segmentsAbsent);
		check('AAPL’s products are named as Apple names them', aaplIncome.segments?.revenue.some((s) => s.label === 'iPhone'), aaplIncome.segments?.revenue.map((s) => s.label));

		const jpm = await incomeMod.incomeStatement('JPM');
		check('a bank is not read for segments', !jpm.segments && !jpm.segmentsAbsent, jpm.segmentsAbsent);
		check('JPM draws the bank shape', jpm.statement && flowMod.buildGraph(jpm.statement).graph?.shape === 'bank', jpm.statement?.lines);

		const tsm = await incomeMod.incomeStatement('TSM');
		check('a 20-F filer is a stated absence, not a failure', tsm.absent === 'no-quarters' && !tsm.statement, tsm.absent);
		const spyIncome = await incomeMod.incomeStatement('SPY');
		check('a fund is a stated absence', spyIncome.absent === 'no-facts', spyIncome.absent);
	});

	/* ---- Company profile (Nasdaq, SEC, Wikidata, Wikipedia, Commons) ----- */

	/*
	 * Fifteen reads: per name Nasdaq's profile, the SEC's submissions record
	 * and two Wikidata queries (entity, statements) — INTC, AAPL and SPY, the
	 * ticker map already being cached above — Wikipedia's summary of the two
	 * companies' articles, and one logo from Commons.
	 * Shapes, and the Noyce trap: whatever Wikidata says about Intel's CEO
	 * on the day, it must never be its first one. The rule itself — that
	 * today's statements establish nobody — is pinned by the recorded
	 * fixtures in `domain/profile.test.ts`, which the live data cannot move.
	 */
	section('Company profile');
	await guarded('Company profile', async () => {
		const intc = await profileMod.profile('INTC');
		check('INTC answered every read', intc.partial.length === 0, intc.partial);
		check('summary is Wikipedia’s lead, from the entity’s own article', str(intc.summary) && intc.sources.summary === 'wikipedia' && /^Intel Corporation is /.test(intc.summary), intc.summary);
		check('the article is linked for the attribution', intc.article?.url === 'https://en.wikipedia.org/wiki/Intel' && intc.article?.title === 'Intel', intc.article);
		check('nothing of Nasdaq’s blurb is left', !/learn more|intel\.com/i.test(intc.summary ?? ''), intc.summary);
		check('headquarters from the filed address', intc.headquarters === 'Santa Clara, CA' && intc.sources.headquarters === 'sec', intc.headquarters);
		check('founded to the day, as Wikidata has it', intc.founded === '1968-07-18', intc.founded);
		check('founders named', intc.founders?.includes('Robert Noyce'), intc.founders);
		check('no past CEO shown as current (the Noyce trap)', intc.ceo === undefined || intc.ceo.name !== 'Robert Noyce', intc.ceo);
		check('headcount is dated', !intc.employees || (num(intc.employees.count) && /^\d{4}$/.test(intc.employees.asOf)), intc.employees);
		check('a logo file and its Commons page', str(intc.logo?.file) && /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(intc.logo?.page ?? ''), intc.logo);
		const intcLogo = intc.logo && (await commons.logoImage(intc.logo.file));
		check('the logo is an image of the type its name says', !!intcLogo && intcLogo.bytes.length > 0, intcLogo?.type);

		const aaplProfile = await profileMod.profile('AAPL');
		check('AAPL has a current CEO with a start year', str(aaplProfile.ceo?.name) && num(aaplProfile.ceo?.since), aaplProfile.ceo);
		check('every present fact names its source', Object.keys(aaplProfile.sources).every((k) => aaplProfile[k] !== undefined), aaplProfile.sources);
		check('AAPL answered every read', aaplProfile.partial.length === 0, aaplProfile.partial);
		check('AAPL’s summary is the lead of “Apple Inc.”', /^Apple Inc\. is /.test(aaplProfile.summary ?? '') && aaplProfile.sources.summary === 'wikipedia' && aaplProfile.article?.title === 'Apple Inc.', aaplProfile.summary);

		const spyProfile = await profileMod.profile('SPY');
		check('a fund answers, with no company facts', spyProfile.partial.length === 0 && !spyProfile.summary && !spyProfile.article && !spyProfile.ceo && !spyProfile.headquarters, spyProfile);
	});

	/* ---- Ownership -------------------------------------------------------- */

	section('Ownership');
	await guarded('Ownership', async () => {
		const own = await ownershipMod.ownership('NVDA');
		check('insider sentence', str(own?.insiderSentence), own?.insiderSentence);
		check('institutional sentence', str(own?.institutionalSentence), own?.institutionalSentence);
		check('trades returned', own.trades.length > 0, own.trades.length);
		check('holders returned', own.holders.length > 0, own.holders.length);
		check('partial is a list', Array.isArray(own?.partial), own?.partial);

		check(
			'every trade carries an ISO date and a classification',
			own.trades.every((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.date) && str(t.kind)),
			own.trades[0]
		);

		// The rule the whole tab rests on. Nasdaq reports `$0.00` for a grant, and
		// `positive()` in the source has to turn that into an absence — a real zero
		// here would render as a trade that happened at no price.
		check(
			'a price is either absent or a real price, never zero',
			own.trades.every((t) => t.price === undefined || t.price > 0),
			own.trades.filter((t) => t.price === 0)
		);
		check(
			'a non-market transaction carries no price',
			own.trades.filter((t) => t.kind === 'grant').every((t) => t.price === undefined),
			own.trades.find((t) => t.kind === 'grant')
		);

		// Whole units, not the thousands and millions the upstream reports in. A
		// register worth four trillion that arrives as four billion looks entirely
		// plausible on screen, which is why it is asserted rather than eyeballed.
		check(
			'holdings value is whole units',
			own.institutional.value === undefined || own.institutional.value > 1e11,
			own.institutional.value
		);
		check(
			'a holder value is whole units',
			own.holders.every((h) => h.value === undefined || h.value > 1e6),
			own.holders[0]
		);

		// 13Fs are filed per institution, so the dates genuinely differ. The panel
		// marks the laggards, and it can only do that if they survive the wire.
		check(
			'every holder carries its own filing date',
			own.holders.every((h) => /^\d{4}-\d{2}-\d{2}$/.test(h.filed)),
			own.holders.map((h) => h.filed)
		);
		check('a modal filing quarter is derived', str(own.modalFiling), own.modalFiling);

		// An ETF has no insiders and no register. That is a 200 with nothing in it,
		// not a failure — `partial` stays empty and the sentences still have a shape.
		const spyOwn = await ownershipMod.ownership('SPY');
		check('an ETF has no filings', spyOwn.trades.length === 0 && spyOwn.holders.length === 0, spyOwn);
		check('and that is not a failure', spyOwn.partial.length === 0, spyOwn.partial);
		check('and it still says something', str(spyOwn.insiderSentence), spyOwn.insiderSentence);
	});

	/* ---- Macro ------------------------------------------------------------ */

	section('Macro');
	await guarded('Macro', async () => {
		const mac = await macroMod.macro();
		check('a sentence', str(mac?.sentence), mac?.sentence);
		check('today is ISO', /^\d{4}-\d{2}-\d{2}$/.test(mac?.today ?? ''), mac?.today);
		check('partial is a list', Array.isArray(mac?.partial), mac?.partial);

		// The Board publishes the current year and the next, which is the whole
		// reason the schedule is scraped from it rather than taken from the release
		// feed's six-week window.
		check('the schedule reaches past this year', mac.meetings.length >= 8, mac.meetings.length);
		check(
			'every meeting is a pair of ISO dates',
			mac.meetings.every(
				(m) => /^\d{4}-\d{2}-\d{2}$/.test(m.start) && /^\d{4}-\d{2}-\d{2}$/.test(m.end)
			),
			mac.meetings[0]
		);
		check(
			'some meetings carry projections and some do not',
			mac.meetings.some((m) => m.projections) && mac.meetings.some((m) => !m.projections),
			mac.meetings.filter((m) => m.projections).length
		);
		check('a next meeting is identified', mac.next === undefined || str(mac.next.end), mac.next);
		check(
			'the next meeting has not already happened',
			mac.next === undefined || mac.next.end >= mac.today,
			{ next: mac.next?.end, today: mac.today }
		);
		check('sessions is a count', optNum(mac.sessions), mac.sessions);

		// The target range comes from the desk that operates it, not a constant.
		check('a target range', optNum(mac.rates?.targetLow) && optNum(mac.rates?.targetHigh), mac.rates);
		check(
			'the range is a range',
			mac.rates?.targetLow === undefined || mac.rates.targetLow < mac.rates.targetHigh,
			mac.rates
		);
		check('an effective rate', optNum(mac.rates?.effr), mac.rates?.effr);

		check('releases returned', mac.releases.length > 0, mac.releases.length);
		check(
			'a release carries no HTML escape',
			mac.releases.every((r) => !/&(nbsp|amp|lt|gt);/.test(`${r.eventName}${r.actual ?? ''}`)),
			mac.releases.find((r) => /&/.test(r.eventName))
		);
		// An unreported figure has to be absent rather than an empty string, or the
		// panel cannot tell "no survey is published" from "the survey was blank".
		check(
			'an absent figure is undefined, not empty',
			mac.releases.every(
				(r) => ![r.actual, r.consensus, r.previous].some((v) => v !== undefined && v.trim() === '')
			),
			mac.releases.find((r) => r.consensus === '')
		);

		// Between rounds the next meeting may carry no projections, and the window
		// none either — the medians in force were published at the last marked
		// meeting and are fetched from that day. Outside early January, when the
		// Board's page has no marked meeting behind today, there is always a path.
		check(
			'the medians in force are drawn',
			mac.projections.length > 0 || !mac.meetings.some((m) => m.projections && m.end < mac.today),
			{ projections: mac.projections, partial: mac.partial }
		);
		check(
			'each projection is a percent on a labelled horizon',
			mac.projections.every((p) => num(p.percent) && str(p.horizon)),
			mac.projections[0]
		);

		check('a curve', (mac.curve?.latest?.points.length ?? 0) > 5, mac.curve?.latest?.points?.length);
		check(
			'the curve is ordered by maturity',
			(mac.curve?.latest?.points ?? []).every((p, i, a) => i === 0 || a[i - 1].months < p.months),
			mac.curve?.latest?.points?.map((p) => p.tenor)
		);
		check(
			'a comparison curve a month back',
			mac.curve?.comparison === undefined || mac.curve.comparison.date < mac.curve.latest.date,
			{ latest: mac.curve?.latest?.date, comparison: mac.curve?.comparison?.date }
		);
	});

	/* ---- The option chain ------------------------------------------------ */

	section('Option chain');
	await guarded('Option chain', async () => {
		const chainReads = () => chainUrls.length;
		const before = chainReads();
		const ch = await chain.optionChain('AAPL');
		check('spot is the store\'s, expiries are listed', optNum(ch?.spot) && ch?.expiries.length > 0, {
			spot: ch?.spot,
			expiries: ch?.expiries?.length
		});
		// At most one: the company section above may already have read AAPL's
		// chain for its put/call, and the tab shares that cache entry.
		const firstReads = chainReads() - before;
		check('at most one whole-chain read, every expiry', firstReads <= 1 && ch?.expiries.length > 4, {
			reads: firstReads,
			expiries: ch?.expiries?.length
		});
		check('rows around the money, ascending', (ch?.rows.length ?? 0) > 4 &&
			ch.rows.every((r, i) => i === 0 || r.strike > ch.rows[i - 1].strike), ch?.rows?.map((r) => r.strike));
		const fields = ['callLast', 'callChange', 'callBid', 'callAsk', 'callVolume', 'callOI',
			'putLast', 'putChange', 'putBid', 'putAsk', 'putVolume', 'putOI'];
		check('every figure a number or absent, never a string', ch?.rows.every((r) => fields.every((f) => optNum(r[f]))), ch?.rows?.[0]);
		check('quotes are carried', ch?.rows.some((r) => num(r.callBid) && num(r.putAsk)), ch?.rows?.[0]);
		check('no implied vol and no greek', ch?.rows.every((r) => !('callIv' in r) && !('callDelta' in r)) && !('atmIv' in (ch ?? {})), ch?.rows?.[0]);
		check('straddle, max pain and put/call', optNum(ch?.straddle) && optNum(ch?.maxPain) && optNum(ch?.putCallOI), {
			straddle: ch?.straddle,
			at: ch?.straddleStrike,
			maxPain: ch?.maxPain,
			pcr: ch?.putCallOI
		});

		const later = ch?.expiries.at(-1)?.date;
		const again = await chain.optionChain('AAPL', later);
		check('another expiry reads nothing upstream', again?.expiry === later && chainReads() - before === firstReads, {
			expiry: again?.expiry,
			reads: chainReads() - before - firstReads
		});
		let unlisted;
		try {
			await chain.optionChain('AAPL', '2026-02-30');
		} catch (e) {
			unlisted = e;
		}
		check('an expiry the chain does not list is refused, never the nearest', unlisted?.name === 'UnlistedExpiry', unlisted?.message);

		const spy = await chain.optionChain('SPY');
		check('an ETF is asked as an ETF', spy?.expiries.length > 4 && chainUrls.some((u) => /\/SPY\/option-chain\?assetclass=etf/.test(u)), spy?.expiries?.length);

		// "Options are not available for this symbol" must read as absence, not error.
		const none = await chain.optionChain('SEB');
		check('a name with no options returns null', none === null, none);
		check('an unknown name returns null', (await chain.optionChain('ZZZZQX')) === null);

		// BRK.B answered 1000 on every read on 25 November 2026: a failure, never null.
		let brk;
		try {
			brk = await chain.optionChain('BRK.B');
		} catch (e) {
			brk = e;
		}
		check(
			"BRK.B is a chain or a 502 in Nasdaq's words, never null",
			brk !== null && (Array.isArray(brk?.expiries) || brk?.status === 502),
			brk?.expiries ? `chain, ${brk.expiries.length} expiries` : `${brk?.source} ${brk?.status}: ${brk?.message}`
		);
	});

	/* ---- The tape -------------------------------------------------------- */

	section('The tape');
	await guarded('The tape', async () => {
		const overview = await tape.overview();
		check('sectors', overview.sectors.length > 3, overview.sectors.length);
		check('breadth counted over the universe', overview.advancing + overview.declining > 100, {
			up: overview.advancing,
			down: overview.declining
		});
		check('session status', typeof overview.status === 'string', overview.status);
		check('fear & greed is market-wide', optNum(overview.fearGreed?.score), overview.fearGreed);
		check(
			'sector tiles carry a weight, and a move where one is known',
			overview.sectors[0].names.every((n) => num(n.weight) && optNum(n.pct) && optNum(n.marketCap)),
			overview.sectors[0]?.names?.[0]
		);
		check('the eleven GICS sectors', overview.sectors.length === 11, overview.sectors.map((s) => s.name));
		check(
			'each sector names its own Select Sector SPDR',
			new Set(overview.sectors.map((s) => s.fund)).size === overview.sectors.length &&
				overview.sectors.every((s) => /^XL[A-Z]{1,2}$/.test(s.fund)),
			overview.sectors.map((s) => `${s.fund} ${s.name}`)
		);
		check('almost every member has a move', overview.unpriced < 10, overview.unpriced);
		check(
			'outside the session, the session the colours are is dated',
			overview.session === 'regular' || /^\d{4}-\d{2}-\d{2}$/.test(overview.lastSession ?? ''),
			{ session: overview.session, lastSession: overview.lastSession }
		);

		// A stale move is still a number, so a shape check can't catch the bug this
		// map shipped with. A handful of tiles are held to Nasdaq's own quote page
		// for the same name: today's move during the session, and its statement of
		// the last session's close outside it. Five pages, not five hundred.
		const tiles = new Map(overview.sectors.flatMap((s) => s.names.map((n) => [n.symbol, n])));
		const regular = overview.session === 'regular';
		for (const symbol of ['NVDA', 'AAPL', 'GOOG', 'BRK.B', 'JPM']) {
			const tile = tiles.get(symbol);
			const page = await nasdaq.quote(symbol);
			const expected = regular ? page?.pct : page?.lastClose?.pct;
			check(
				`${symbol}'s tile is Nasdaq's own figure for the session`,
				num(tile?.pct) && num(expected) && Math.abs(tile.pct - expected) < (regular ? 0.5 : 0.01),
				{ map: tile?.pct, quotePage: expected, session: overview.session, closed: page?.lastClose?.date }
			);
		}
	});

	/* ---- The S&P 500 ------------------------------------------------------ */

	section('The S&P 500');
	await guarded('The S&P 500', async () => {
		const sp = await ssga.sp500();
		check('about five hundred members', sp.members.length >= 495 && sp.members.length <= 510, sp.members.length);
		check('holdings are dated', /^\d{4}-\d{2}-\d{2}$/.test(sp.asOf ?? ''), sp.asOf);
		const weight = sp.members.reduce((sum, m) => sum + m.weight, 0);
		check('the weights are the index, less its cash', weight > 98 && weight < 101, weight);
		const sectorOf = new Map(sp.members.map((m) => [m.symbol, m.sector]));
		check('Berkshire is a member, in Financials', sectorOf.get('BRK.B') === 'Financials', sectorOf.get('BRK.B'));
		check(
			'GICS, not Nasdaq: V in Financials, WMT in Staples, GOOGL in Communication Services',
			sectorOf.get('V') === 'Financials' &&
				sectorOf.get('WMT') === 'Consumer Staples' &&
				sectorOf.get('GOOGL') === 'Communication Services',
			['V', 'WMT', 'GOOGL'].map((s) => sectorOf.get(s))
		);
		const strangers = ['GOOGM', 'GOOGN', 'CCZ', 'TBB', 'TSM'];
		check(
			'no preferreds, notes or ADRs',
			!strangers.some((s) => sectorOf.has(s)),
			strangers.filter((s) => sectorOf.has(s))
		);
	});

	/* ---- Universe -------------------------------------------------------- */

	section('Universe');
	await guarded('Universe', async () => {
		const rows = await tape.screenerUniverse(50);
		check('rows returned', rows.length === 50, rows.length);
		check(
			'each row has price, cap and sector',
			rows.every((r) => num(r.px) && num(r.marketCap) && str(r.sector)),
			rows[0]
		);
		const screened = await tape.screenerUniverse(1000);
		const notEquity = ['GOOGM', 'GOOGN', 'CCZ', 'TBB', 'BRKRP'];
		check(
			'no preferreds, notes or ZONES among the listings',
			!screened.some((r) => notEquity.includes(r.symbol)),
			screened.filter((r) => notEquity.includes(r.symbol)).map((r) => r.symbol)
		);
	});

	/* ---- Screener columns ------------------------------------------------ */

	section('Screener columns');
	await guarded('Screener columns', async () => {
		const columns = await screen.readColumns('AAPL');
		check('a listing over $10B has its columns read', !!columns, columns);
		check('RSI is a percentage', columns?.rsi14 === undefined || (columns.rsi14 >= 0 && columns.rsi14 <= 100), columns);
		check('consensus is a word or absent', columns?.consensus === undefined || str(columns.consensus), columns);
	});

	section('Screener search');
	await guarded('Screener search', async () => {
		const exchanges = await nasdaq.exchanges();
		check('three exchange lists read', exchanges.size > 5000, exchanges.size);
		check('AAPL is Nasdaq, JPM is NYSE', exchanges.get('AAPL') === 'Nasdaq' && exchanges.get('JPM') === 'NYSE', [
			exchanges.get('AAPL'),
			exchanges.get('JPM')
		]);
		const marketScreen = await server.ssrLoadModule('/src/lib/domain/marketScreen.ts');
		const screener = await server.ssrLoadModule('/src/lib/server/screener.ts');
		const parsed = marketScreen.parseQuery(new URLSearchParams('f=cap:gt:10000000000&sort=pct&dir=desc'));
		const page = await screener.search(parsed.value);
		check('the whole market is searched', page.universe > 4000, page.universe);
		check('a page of fifty', page.rows.length === 50, page.rows.length);
		check('over $10B is a few hundred names, not all of them', page.total > 300 && page.total < 2000, page.total);
		check(
			'sorted by the move over every match',
			page.rows.every((r, i) => i === 0 || r.pct === undefined || page.rows[i - 1].pct >= r.pct),
			page.rows.slice(0, 3).map((r) => [r.symbol, r.pct])
		);
	});

	/* ---- Lookup, the wire and the crowd --------------------------------- */

	section('Lookup and the wire');
	await guarded('Lookup and the wire', async () => {
		const matches = await tape.search('app', 5);
		check('lookup returns listings', matches.length > 0, matches[0]);
		const wire = await tape.news(undefined, 5);
		check('the wire has articles', wire.length > 0, wire[0]?.title);
		check('articles link out', wire.every((a) => str(a.url)), wire[0]);
	});

	section('The crowd');
	await guarded('The crowd', async () => {
		const crowd = await stocktwits.crowd('AAPL');
		check('messages sampled', num(crowd?.messages) && crowd.messages > 0, crowd?.messages);
		check(
			'a split only when something is tagged',
			crowd?.tagged > 0 ? num(crowd.bullish) : crowd?.bullish === undefined,
			{ tagged: crowd?.tagged, bullish: crowd?.bullish }
		);
		check('buzz series', Array.isArray(crowd?.buzz) && crowd.buzz.length > 0, crowd?.buzz?.length);
		check('window is stated', optNum(crowd?.spanHours), crowd?.spanHours);

		/*
		 * The rail's read. Run on a name the sections above have already read, so
		 * every input is in `cache.ts` and this spends nothing — and then checked
		 * against `readFor` run by hand over the same five reads, which is the
		 * band's own assembly: the meter the rail draws must be the band's.
		 */
	});
	section("The rail's read");
	await guarded("The rail's read", async () => {
		const readMod = await server.ssrLoadModule('/src/lib/server/read.ts');
		const signalMod = await server.ssrLoadModule('/src/lib/domain/signalRead.ts');
		const viewMod = await server.ssrLoadModule('/src/lib/data/view.ts');
		const verdicts = ['BULLISH', 'BEARISH', 'NEUTRAL', 'ABSENT'];
		const rr = await readMod.signalRead('NVDA');
		check('eleven cells', rr?.meter?.length === 11, rr?.meter);
		check('every cell is a verdict', rr?.meter?.every((v) => verdicts.includes(v)), rr?.meter);
		check(
			'counts sum to the cells',
			rr && rr.bullish + rr.bearish + rr.neutral + rr.absent === rr.meter.length,
			rr
		);
		check('partial is a list', Array.isArray(rr?.partial), rr?.partial);
		const [rec, dailyNv, crowdNv, ownNv, earnNv] = await Promise.all([
			market.company('NVDA'),
			market.bars('NVDA', '1Y'),
			stocktwits.crowd('NVDA'),
			ownershipMod.ownership('NVDA'),
			market.earningsHistory('NVDA')
		]);
		const byHand = signalMod.readFor(viewMod.withCompany(viewMod.emptyView('NVDA'), rec), {
			daily: dailyNv,
			crowd: crowdNv ?? undefined,
			ownership: ownNv,
			earnings: earnNv
		});
		check('the meter is the band\'s', JSON.stringify(byHand.meter) === JSON.stringify(rr?.meter), {
			band: byHand.meter,
			rail: rr?.meter
		});
		check('an unknown symbol is null', (await readMod.signalRead('ZZZZQX')) === null);
	});

	/* ---- Price stream --------------------------------------------------- */

	section('Price stream');
	await guarded('Price stream', async () => {
		const meridianMod = await server.ssrLoadModule('/src/lib/data/meridian.ts');
		const streamDomain = await server.ssrLoadModule('/src/lib/domain/priceStream.ts');
		check('meridian.stream is defined', typeof meridianMod.meridian?.stream === 'function');
		const noopStop = meridianMod.meridian.stream(['NVDA'], () => {}, () => {}, { hot: ['NVDA'] });
		check('meridian.stream returns an unsubscribe function in Node without throwing', typeof noopStop === 'function');
		noopStop();

		check(
			'parseStreamQuery validates hot subset and rejects hot outside symbols',
			streamDomain.parseStreamQuery('NVDA,SPY', 'NVDA')?.hot?.length === 1 &&
				streamDomain.parseStreamQuery('NVDA', 'SPY') === null
		);

		const streamRoutePath = `${ROOT}src/routes/api/stream/+server.ts`;
		if (existsSync(streamRoutePath)) {
			const streamRoute = await server.ssrLoadModule('/src/routes/api/stream/+server.ts');
			const badUrl = new URL('http://localhost/api/stream?symbols=NVDA&hot=SPY');
			const badRes = await streamRoute.GET({
				url: badUrl,
				request: new Request(badUrl),
				getClientAddress: () => '127.0.0.1'
			});
			check('GET /api/stream rejects hot outside symbols with 404', badRes.status === 404, badRes.status);

			const ac = new AbortController();
			const okUrl = new URL('http://localhost/api/stream?symbols=AAPL,NVDA,SPY&hot=NVDA,SPY');
			const res = await streamRoute.GET({
				url: okUrl,
				request: new Request(okUrl, { signal: ac.signal }),
				getClientAddress: () => '127.0.0.1'
			});
			const ct = res.headers.get('content-type') ?? '';
			const cc = res.headers.get('cache-control') ?? '';
			const xab = res.headers.get('x-accel-buffering') ?? '';
			check('GET /api/stream answers 200 text/event-stream', res.status === 200 && ct.includes('text/event-stream'), {
				status: res.status,
				ct
			});
			check('GET /api/stream sets no-transform and X-Accel-Buffering: no', cc.includes('no-transform') && xab === 'no', {
				cc,
				xab
			});
			const reader = res.body?.getReader();
			if (reader) {
				const chunk = await Promise.race([
					reader.read(),
					new Promise((r) => setTimeout(() => r({ done: true, value: undefined }), 5000))
				]);
				const text = chunk?.value ? new TextDecoder().decode(chunk.value) : '';
				check('GET /api/stream emits an initial SSE frame', text.includes('event: tick') || text.includes(': ping'), text.slice(0, 160));
				ac.abort();
				await reader.cancel().catch(() => {});
			}
		}
	});

	/* ---- The state layer ------------------------------------------------- */

	section('State layer loads');
	// Not a network check. This is what catches a circular import between the
	// runes stores, or a module that throws while initialising — neither of
	// which a typecheck sees, and both of which break the app on first paint.
	for (const mod of [
		'live',
		'indexFunds',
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
		'earningsHistory',
		'income',
		'ownership',
		'profile',
		'macro',
		'signalReads'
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
		'earnings',
		'incomeStatement',
		'incomeSegments',
		'incomeFlow',
		'ownership',
		'profile',
		'macro',
		'signalRead',
		'priceStream'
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
