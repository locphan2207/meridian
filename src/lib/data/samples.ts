/**
 * The example data behind the Plus screenshots (owner, 10 December 2026: "I
 * still want the fake screenshot to be shown … that should just be fake
 * screenshots rather than real data"; 11 December: "the pictures that is like
 * a product advertisement screenshots").
 *
 * A reader without a Plus feature sees its showcase: what the feature is
 * for, and pictures of it in a browser window and a phone
 * (`plus/PlusShowcase`). A picture is the feature's own
 * components drawn from this module on the dev-only page `/dev/plus-shots`
 * and photographed by `npm run plus:shots` into `static/plus/`. That page is
 * the only importer, so no app page carries this data, and the server is
 * unchanged: nothing real of a locked feature reaches that reader.
 *
 * ## The rules this file keeps
 *
 * - **Fictional, every name.** One company, Example Corp (`EXMPL`); holders,
 *   insiders and members of Congress who do not exist. No real ticker, fund,
 *   member or person — and so never fake figures beside the name the reader
 *   has open. Assets other than Example Corp carry no ticker.
 * - **A sample year.** Every date is in 2029–2031, so nothing reads as this
 *   week's calendar, a real meeting or a real release. Rates, yields and
 *   releases are illustrative, and the pictures credit no publisher.
 * - **Fixed.** No randomness and no clock: the sample is the same on every
 *   load. The daily bars are computed, from fixed numbers, by a pure function.
 * - **The wire's own types.** Each sample is the `Api*` shape its components
 *   take, so a change to a component's input that the sample no longer fits
 *   fails `npm run check`, and `samples.test.ts` checks the sample still
 *   draws (four measured prints, a flow that balances). After a design
 *   change, `npm run plus:shots` retakes the pictures.
 *
 * Presentation, not domain: it holds values, not decisions, which is why it
 * sits in `lib/data/` beside the wire contract it is typed by.
 */
import type {
	ApiBar,
	ApiCongressMember,
	ApiCongressTrade,
	ApiEarningsDate,
	ApiEarningsHistory,
	ApiIncome,
	ApiMacro,
	ApiNote,
	ApiOwnership,
	ApiPolitician,
	ApiPoliticians
} from './api';

/** The one company every per-name sample is about. */
export const SAMPLE_SYMBOL = 'EXMPL';
export const SAMPLE_NAME = 'Example Corp';

/* ---- Earnings ------------------------------------------------------------ */

/** The next print, after the close: the slot every reaction below is aligned to. */
export const SAMPLE_NEXT_EARNINGS: ApiEarningsDate = {
	date: '2031-01-28',
	hour: 'amc',
	epsEstimate: 1.08,
	period: 'Dec 2030'
};

export const SAMPLE_EARNINGS: ApiEarningsHistory = {
	symbol: SAMPLE_SYMBOL,
	prints: [
		{ period: 'Sep 2030', reported: '2030-10-29', epsEstimate: 1.02, epsActual: 1.12, revenueEstimate: 4.1e9, revenueActual: 4.2e9 },
		{ period: 'Jun 2030', reported: '2030-07-30', epsEstimate: 0.95, epsActual: 0.97, revenueEstimate: 3.98e9, revenueActual: 3.95e9 },
		{ period: 'Mar 2030', reported: '2030-04-30', epsEstimate: 0.9, epsActual: 0.86, revenueEstimate: 3.85e9, revenueActual: 3.81e9 },
		{ period: 'Dec 2029', reported: '2030-01-29', epsEstimate: 0.88, epsActual: 0.94, revenueEstimate: 3.84e9, revenueActual: 3.9e9 }
	],
	quarters: 4,
	origin: 'surprise',
	at: 0
};

/**
 * The session after each print: how far it opened from the print's close,
 * and where it closed. Fixed, so the bar cards draw the same four stories.
 */
const PRINT_SESSIONS: Record<string, { gap: number; close: number }> = {
	'2030-01-30': { gap: 0.041, close: 0.058 },
	'2030-05-01': { gap: -0.052, close: -0.064 },
	'2030-07-31': { gap: 0.012, close: 0.021 },
	'2030-10-30': { gap: 0.072, close: 0.087 }
};

const DAY = 86_400_000;

/**
 * Example Corp's daily bars, December 2029 to mid-November 2030: weekdays,
 * a small fixed wave, and the four print sessions above. Pure — the same
 * bars on every call.
 */
export function sampleBars(): ApiBar[] {
	const out: ApiBar[] = [];
	let close = 72;
	let i = 0;
	for (let t = Date.UTC(2029, 11, 3); t <= Date.UTC(2030, 10, 15); t += DAY) {
		const date = new Date(t).toISOString().slice(0, 10);
		const weekday = new Date(t).getUTCDay();
		if (weekday === 0 || weekday === 6) continue;
		const print = PRINT_SESSIONS[date];
		const prev = close;
		const open = print ? prev * (1 + print.gap) : prev * (1 + 0.002 * Math.sin(i * 2.3));
		close = print ? prev * (1 + print.close) : prev * (1 + 0.0011 + 0.008 * Math.sin(i * 1.7));
		const round = (n: number) => Math.round(n * 100) / 100;
		out.push({
			date,
			open: round(open),
			high: round(Math.max(open, close) * 1.006),
			low: round(Math.min(open, close) * 0.994),
			close: round(close),
			volume: print ? 9_400_000 : 3_100_000 + ((i * 7919) % 900_000)
		});
		i++;
	}
	return out;
}

/** The filed quarter behind the Flow section: three segments, a profit at every step. */
export const SAMPLE_INCOME: ApiIncome = {
	symbol: SAMPLE_SYMBOL,
	filer: SAMPLE_NAME,
	statement: {
		start: '2030-07-01',
		period: '2030-09-30',
		fiscalYear: 2030,
		fiscalQuarter: 3,
		form: '10-Q',
		filed: '2030-10-30',
		accession: 'sample',
		lines: {
			revenue: 4.2e9,
			costOfRevenue: 1.68e9,
			grossProfit: 2.52e9,
			researchAndDevelopment: 0.63e9,
			sellingAndMarketing: 0.42e9,
			generalAndAdministrative: 0.21e9,
			operatingExpenses: 1.26e9,
			operatingIncome: 1.26e9,
			nonOperating: 0.04e9,
			pretaxIncome: 1.3e9,
			incomeTax: 0.234e9,
			netIncome: 1.066e9
		},
		derived: [],
		prev: {
			start: '2029-07-01',
			period: '2029-09-30',
			lines: {
				revenue: 3.8e9,
				costOfRevenue: 1.596e9,
				grossProfit: 2.204e9,
				researchAndDevelopment: 0.57e9,
				sellingAndMarketing: 0.4e9,
				generalAndAdministrative: 0.2e9,
				operatingExpenses: 1.17e9,
				operatingIncome: 1.034e9,
				nonOperating: 0.03e9,
				pretaxIncome: 1.064e9,
				incomeTax: 0.19e9,
				netIncome: 0.874e9
			},
			derived: []
		}
	},
	segments: {
		by: 'segment',
		revenue: [
			{ member: 'sample-widgets', label: 'Widgets', value: 2.52e9, prev: 2.28e9 },
			{ member: 'sample-services', label: 'Services', value: 1.26e9, prev: 1.14e9 },
			{ member: 'sample-licensing', label: 'Licensing', value: 0.42e9, prev: 0.38e9 }
		],
		derived: false
	},
	at: 0
};

/* ---- Ownership ----------------------------------------------------------- */

export const SAMPLE_OWNERSHIP: ApiOwnership = {
	symbol: SAMPLE_SYMBOL,
	insiderSentence:
		'Insiders at Example Corp sold more than they bought over three months — five sales, three of them under scheduled plans, against two open-market buys.',
	insiderSummary: {
		buys3m: 2,
		sells3m: 5,
		trades12m: 14,
		sharesBought3m: 12_400,
		sharesSold3m: 86_000,
		sharesBought12m: 31_000,
		sharesSold12m: 214_000,
		sharesTraded12m: 245_000
	},
	trades: [
		{ insider: 'Alex Example', relation: 'Chief Executive Officer', date: '2030-11-04', type: 'Buy', kind: 'market-buy', shares: 8_000, price: 81.4, heldAfter: 412_000, direct: true },
		{ insider: 'Sam Sample', relation: 'Chief Financial Officer', date: '2030-10-31', type: 'Sell', kind: 'scheduled-sell', shares: 24_000, price: 84.1, heldAfter: 190_500, direct: true },
		{ insider: 'Riley Specimen', relation: 'Director', date: '2030-10-22', type: 'Sell', kind: 'market-sell', shares: 15_000, price: 77.9, heldAfter: 61_200, direct: true },
		{ insider: 'Casey Demo', relation: 'General Counsel', date: '2030-09-15', type: 'Sell', kind: 'scheduled-sell', shares: 18_000, price: 75.3, heldAfter: 88_000, direct: true },
		{ insider: 'Jordan Placeholder', relation: 'Director', date: '2030-09-03', type: 'Buy', kind: 'market-buy', shares: 4_400, price: 74.6, heldAfter: 30_400, direct: false },
		{ insider: 'Sam Sample', relation: 'Chief Financial Officer', date: '2030-08-29', type: 'Award', kind: 'grant', shares: 12_000, heldAfter: 214_500, direct: true }
	],
	institutionalSentence:
		'Funds held 71% of Example Corp at the last 13F, and more of them added shares than trimmed them.',
	institutional: {
		institutionalPct: 71.2,
		holders: 846,
		sharesHeld: 512_000_000,
		value: 41.6e9,
		increasedHolders: 312,
		increasedShares: 18_400_000,
		decreasedHolders: 241,
		decreasedShares: 11_200_000,
		newHolders: 48,
		newShares: 2_100_000,
		soldOutHolders: 31,
		soldOutShares: 1_400_000
	},
	holders: [
		{ name: 'Northwind Capital', filed: '2030-09-30', sharesHeld: 48_200_000, sharesChange: 1_300_000, changePct: 2.8, value: 3.92e9 },
		{ name: 'Contoso Asset Management', filed: '2030-09-30', sharesHeld: 39_700_000, sharesChange: -600_000, changePct: -1.5, value: 3.23e9 },
		{ name: 'Fabrikam Advisors', filed: '2030-09-30', sharesHeld: 22_100_000, sharesChange: 2_400_000, changePct: 12.2, value: 1.8e9 },
		{ name: 'Woodgrove Investments', filed: '2030-09-30', sharesHeld: 15_800_000, sharesChange: 0, changePct: 0, value: 1.28e9 },
		{ name: 'Tailspin Partners', filed: '2030-09-30', sharesHeld: 11_300_000, sharesChange: -900_000, changePct: -7.4, value: 0.92e9 },
		{ name: 'Litware Capital', filed: '2030-06-30', sharesHeld: 8_600_000, sharesChange: 350_000, changePct: 4.2, value: 0.7e9 }
	],
	modalFiling: '2030-09-30',
	net: 7_200_000,
	partial: [],
	at: 0
};

/* ---- Notes --------------------------------------------------------------- */

/** The header line a note saves with, in the sample. */
export const SAMPLE_HEADLINE = { price: 84.12, basis: 'close' as const, closeDate: '2030-11-15' };

export const SAMPLE_NOTES: ApiNote[] = [
	{
		id: 'sample-3',
		text: 'Widgets beat again and the guide went up. Holding through the Dec print; a miss on Services would change my mind. #bullish',
		writtenAt: Date.UTC(2030, 9, 30, 21, 12),
		about: '2030-10-30',
		price: 83.9,
		basis: 'post',
		meridian: 'bullish'
	},
	{
		id: 'sample-2',
		text: 'Insider selling is mostly plan sales — not reading much into it. Waiting for the 13F. #neutral',
		writtenAt: Date.UTC(2030, 8, 16, 15, 40),
		about: '2030-09-16',
		price: 75.1,
		basis: 'live',
		meridian: 'neutral'
	},
	{
		id: 'sample-1',
		text: 'Gap down on the March quarter. Margins slipped; I want two clean quarters before adding. #bearish',
		writtenAt: Date.UTC(2030, 4, 1, 14, 5),
		about: '2030-05-01',
		price: 70.2,
		basis: 'live',
		meridian: 'bearish',
		editedAt: Date.UTC(2030, 4, 2, 13, 0)
	}
];

/* ---- Macro --------------------------------------------------------------- */

/**
 * A policy view in the sample year. The rates, meetings, releases and curve
 * are illustrative — none is the Federal Reserve's, the Treasury's or a real
 * release's — which the preview's label says.
 */
export const SAMPLE_MACRO: ApiMacro = {
	today: '2030-06-12',
	sentence:
		'The next decision is June 18–19, four sessions away, with the target range at 3.00–3.25% and the Committee’s median path a quarter point higher by year-end.',
	rates: { targetLow: 3, targetHigh: 3.25, effr: 3.08, sofr: 3.06, effectiveDate: '2030-06-11' },
	meetings: [
		{ start: '2030-01-29', end: '2030-01-30', projections: false, minutes: '2030-02-19' },
		{ start: '2030-03-19', end: '2030-03-20', projections: true, minutes: '2030-04-09' },
		{ start: '2030-04-30', end: '2030-05-01', projections: false, minutes: '2030-05-22' },
		{ start: '2030-06-18', end: '2030-06-19', projections: true },
		{ start: '2030-07-30', end: '2030-07-31', projections: false },
		{ start: '2030-09-17', end: '2030-09-18', projections: true },
		{ start: '2030-11-05', end: '2030-11-06', projections: false },
		{ start: '2030-12-17', end: '2030-12-18', projections: true }
	],
	next: { start: '2030-06-18', end: '2030-06-19', projections: true },
	sessions: 4,
	releases: [
		{ date: '2030-06-11', time: '08:30', eventName: 'CPI (MoM)', actual: '0.2%', consensus: '0.2%', previous: '0.3%' },
		{ date: '2030-06-11', time: '08:30', eventName: 'Core CPI (YoY)', actual: '2.6%', consensus: '2.7%', previous: '2.7%' },
		{ date: '2030-06-13', time: '08:30', eventName: 'PPI (MoM)', consensus: '0.1%', previous: '0.2%' },
		{ date: '2030-06-14', time: '10:00', eventName: 'Consumer Sentiment', consensus: '71.0', previous: '70.4' },
		{ date: '2030-06-17', time: '08:30', eventName: 'Retail Sales (MoM)', consensus: '0.3%', previous: '0.1%' },
		{ date: '2030-06-19', time: '14:00', eventName: 'Fed Interest Rate Decision', consensus: '3.25%', previous: '3.25%' }
	],
	projections: [
		{ horizon: '2030', percent: 3.375, reported: true },
		{ horizon: '2031', percent: 3.625, reported: true },
		{ horizon: '2032', percent: 3.625, reported: true },
		{ horizon: 'Longer run', percent: 3.375, reported: true }
	],
	curve: {
		latest: {
			date: '2030-06-11',
			points: [
				{ tenor: '1M', months: 1, yield: 3.18 },
				{ tenor: '3M', months: 3, yield: 3.14 },
				{ tenor: '6M', months: 6, yield: 3.05 },
				{ tenor: '1Y', months: 12, yield: 2.94 },
				{ tenor: '2Y', months: 24, yield: 2.86 },
				{ tenor: '5Y', months: 60, yield: 3.02 },
				{ tenor: '10Y', months: 120, yield: 3.41 },
				{ tenor: '30Y', months: 360, yield: 3.82 }
			]
		},
		comparison: {
			date: '2030-05-10',
			points: [
				{ tenor: '1M', months: 1, yield: 3.21 },
				{ tenor: '3M', months: 3, yield: 3.19 },
				{ tenor: '6M', months: 6, yield: 3.12 },
				{ tenor: '1Y', months: 12, yield: 3.03 },
				{ tenor: '2Y', months: 24, yield: 2.97 },
				{ tenor: '5Y', months: 60, yield: 3.1 },
				{ tenor: '10Y', months: 120, yield: 3.46 },
				{ tenor: '30Y', months: 360, yield: 3.85 }
			]
		}
	},
	partial: [],
	at: 0
};

/* ---- Congress ------------------------------------------------------------ */

/**
 * Members who do not exist. The IDs are bioguide-shaped so the components
 * take them, and start with `X`, which no bioguide ID has; their seats are
 * real states with made-up names, so a seat is never a real member's.
 */
const MEMBERS: Record<string, ApiCongressMember> = {
	X000001: { id: 'X000001', name: 'Avery Example', party: 'D', chamber: 'house', state: 'OH', district: 31 },
	X000002: { id: 'X000002', name: 'Morgan Sample', party: 'R', chamber: 'house', state: 'TX', district: 41 },
	X000003: { id: 'X000003', name: 'Quinn Placeholder', party: 'D', chamber: 'house', state: 'NY', district: 29 },
	X000004: { id: 'X000004', name: 'Drew Specimen', party: 'R', chamber: 'house', state: 'FL', district: 31 }
};

/** One trade, with the fields every sample row shares. */
function trade(
	id: string,
	member: string,
	t: Pick<ApiCongressTrade, 'traded' | 'filed' | 'kind' | 'band' | 'amount' | 'asset'> &
		Partial<Pick<ApiCongressTrade, 'symbol' | 'owner' | 'assetType'>>
): ApiCongressTrade {
	const m = MEMBERS[member];
	return {
		id,
		chamber: 'house',
		filing: `sample-${id}`,
		url: '',
		member,
		filer: m.name,
		seat: `${m.state}${String(m.district ?? 0).padStart(2, '0')}`,
		...t
	};
}

const STOCK = 'Example Corp - Common Stock';

const SAMPLE_TRADES: ApiCongressTrade[] = [
	trade('s1', 'X000001', { traded: '2030-05-28', filed: '2030-06-10', kind: 'purchase', band: 2, amount: '$50,001 - $100,000', asset: STOCK, symbol: SAMPLE_SYMBOL, assetType: 'ST' }),
	trade('s2', 'X000002', { traded: '2030-05-20', filed: '2030-06-07', kind: 'sale', band: 1, amount: '$15,001 - $50,000', asset: STOCK, symbol: SAMPLE_SYMBOL, assetType: 'ST', owner: 'spouse' }),
	trade('s3', 'X000003', { traded: '2030-05-15', filed: '2030-06-05', kind: 'purchase', band: 0, amount: '$1,001 - $15,000', asset: 'Placeholder Municipal Bond 4% 2040', assetType: 'GS' }),
	trade('s4', 'X000001', { traded: '2030-05-09', filed: '2030-06-03', kind: 'partial-sale', band: 3, amount: '$100,001 - $250,000', asset: 'Demo Industries - Common Stock', assetType: 'ST' }),
	trade('s5', 'X000004', { traded: '2030-05-02', filed: '2030-05-29', kind: 'purchase', band: 1, amount: '$15,001 - $50,000', asset: STOCK, symbol: SAMPLE_SYMBOL, assetType: 'ST', owner: 'joint' }),
	trade('s6', 'X000002', { traded: '2030-04-24', filed: '2030-05-22', kind: 'sale', band: 0, amount: '$1,001 - $15,000', asset: 'Sample Treasury Fund', assetType: 'MF' }),
	trade('s7', 'X000003', { traded: '2030-04-30', filed: '2030-05-20', kind: 'purchase', band: 2, amount: '$50,001 - $100,000', asset: STOCK, symbol: SAMPLE_SYMBOL, assetType: 'ST' }),
	trade('s8', 'X000001', { traded: '2030-04-18', filed: '2030-05-15', kind: 'purchase', band: 0, amount: '$1,001 - $15,000', asset: 'Demo Industries - Common Stock', assetType: 'ST' })
];

export const SAMPLE_POLITICIANS: ApiPoliticians = {
	window: '30D',
	today: '2030-06-12',
	since: '2030-05-13',
	trades: SAMPLE_TRADES,
	members: MEMBERS,
	chambers: { house: { state: 'ok', through: '2030-06-10' }, senate: { state: 'absent' } },
	durable: true,
	at: 0
};

const MEMBER = MEMBERS.X000001;

export const SAMPLE_POLITICIAN: ApiPolitician = {
	member: MEMBER,
	today: '2030-06-12',
	since: '2029-12-12',
	trades: [
		...SAMPLE_TRADES.filter((t) => t.member === MEMBER.id),
		trade('s9', MEMBER.id, { traded: '2030-03-04', filed: '2030-03-26', kind: 'sale', band: 1, amount: '$15,001 - $50,000', asset: STOCK, symbol: SAMPLE_SYMBOL, assetType: 'ST' }),
		trade('s10', MEMBER.id, { traded: '2030-02-11', filed: '2030-03-05', kind: 'purchase', band: 0, amount: '$1,001 - $15,000', asset: 'Placeholder Municipal Bond 4% 2040', assetType: 'GS' }),
		trade('s11', MEMBER.id, { traded: '2030-01-14', filed: '2030-02-06', kind: 'purchase', band: 2, amount: '$50,001 - $100,000', asset: STOCK, symbol: SAMPLE_SYMBOL, assetType: 'ST', owner: 'spouse' })
	],
	transactions: { state: 'ok' },
	filings: [
		{ id: 'sample-f4', filed: '2030-06-10', url: '', state: 'read', pages: 2, rows: { expected: 1, read: 1 } },
		{ id: 'sample-f3', filed: '2030-06-03', url: '', state: 'read', pages: 2, rows: { expected: 1, read: 1 } },
		{ id: 'sample-f2', filed: '2030-05-15', url: '', state: 'read', pages: 2, rows: { expected: 1, read: 1 } },
		{ id: 'sample-f1', filed: '2030-03-26', url: '', state: 'read', pages: 3, rows: { expected: 3, read: 3 } }
	],
	holdings: {
		id: 'sample-annual',
		year: 2029,
		filed: '2030-05-14',
		url: '',
		kind: 'annual',
		state: 'read',
		scheduleA: 'table',
		rows: { expected: 4, read: 4 },
		assets: [
			{ asset: STOCK, symbol: SAMPLE_SYMBOL, assetType: 'ST', band: 3, value: '$100,001 - $250,000' },
			{ asset: 'Demo Industries - Common Stock', assetType: 'ST', band: 2, value: '$50,001 - $100,000', owner: 'spouse' },
			{ asset: 'Placeholder Municipal Bond 4% 2040', assetType: 'GS', band: 1, value: '$15,001 - $50,000' },
			{ asset: 'Sample Treasury Fund', assetType: 'MF', band: 0, value: '$1,001 - $15,000', owner: 'joint' }
		]
	},
	record: { state: 'ok' },
	house: { state: 'ok', through: '2030-06-10' },
	durable: true,
	at: 0
};
