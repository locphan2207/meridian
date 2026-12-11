/**
 * What each locked Plus surface says about its feature (owner, 11 December
 * 2026: "Think of this similarly to product marketing page, when the feature
 * is locked, we show case them what the feature can be for").
 *
 * A locked surface is a small landing-page section for its feature
 * (`plus/PlusShowcase.svelte`): an eyebrow, a headline about what the reader
 * gets, a lede, two or three points, the lock's buttons and a product shot.
 * Every word of it is here, one entry a surface, so the seven read as one
 * voice and no page carries copy of its own.
 *
 * The copy is about the feature, never the open name: it holds no symbol,
 * figure, date or count, and the pictures it names are of the fictional
 * example data in `data/samples.ts` (`npm run plus:shots`). A headline says
 * what Plus shows, not that something is locked; the eyebrow and the buttons
 * say that.
 *
 * `desktop` and `phone` name the two pictures in `static/plus/` the
 * composition draws: a browser window and a phone in front of it. They may be
 * different views of one feature — the Insider register on the desk, the 13F
 * register on the phone — so the pair shows more than one picture would.
 */
import type { PlusFeature } from './api';
import type sizes from './plusShots.json';

/** A surface that can be locked: the drawer's three tabs, the Flow inside Earnings, three views. */
export type ShowcaseKey = 'earnings' | 'flow' | 'ownership' | 'notes' | 'macro' | 'politicians' | 'member';

/** A picture `npm run plus:shots` writes, `static/plus/{shot}-{desktop|phone}.webp`. */
export type ShotKey = keyof typeof sizes;

/** A point's icon, by name; `PlusShowcase` maps it to a phosphor glyph. */
export type ShowcaseIcon =
	| 'bars'
	| 'flow'
	| 'scales'
	| 'buildings'
	| 'insider'
	| 'stamp'
	| 'notebook'
	| 'tag'
	| 'bank'
	| 'calendar'
	| 'curve'
	| 'table'
	| 'members'
	| 'member'
	| 'timeline'
	| 'briefcase';

export interface ShowcasePoint {
	icon: ShowcaseIcon;
	text: string;
}

export interface Showcase {
	/** The route's gate: what the upgrade sheet opens on. */
	feature: PlusFeature;
	/** What the reader gets, in the display face. */
	headline: string;
	/** One or two sentences under it. */
	lede: string;
	/** Two or three, each a line on a phone and a short one in a drawer. */
	points: readonly ShowcasePoint[];
	/** The browser window's picture and the phone's. */
	desktop: ShotKey;
	phone: ShotKey;
	/** What each picture shows, for a screen reader. */
	alt: { desktop: string; phone: string };
}

export const SHOWCASES: Record<ShowcaseKey, Showcase> = {
	earnings: {
		feature: 'earnings',
		headline: 'See how the tape took every print',
		lede: 'The last four reports, each measured from the close before it, and the filed income statement drawn as a flow.',
		points: [
			{ icon: 'bars', text: 'The surprise, the gap and the week after, for each print' },
			{ icon: 'scales', text: 'Beats and gaps tallied across the four, in one sentence' },
			{ icon: 'flow', text: 'Revenue by segment through to net profit, as filed' }
		],
		desktop: 'earnings',
		phone: 'flow',
		alt: {
			desktop: 'The Earnings tab for an example company: the read, the beat tallies, and four quarters of reactions as bar cards.',
			phone: 'The same company’s income statement on a phone, drawn as a flow from revenue to net profit.'
		}
	},
	flow: {
		feature: 'earnings',
		headline: 'Follow every dollar from revenue to net profit',
		lede: 'The latest filed quarter’s income statement, drawn as a flow from the company’s own 10-Q.',
		points: [
			{ icon: 'flow', text: 'Revenue split by the segments the filing reports' },
			{ icon: 'table', text: 'Every cost and margin, with the change from a year ago' },
			{ icon: 'stamp', text: 'Filed figures, not adjusted ones' }
		],
		desktop: 'flow',
		phone: 'flow',
		alt: {
			desktop: 'The income statement as a flow for an example company, from revenue by segment through gross and operating profit to net profit.',
			phone: 'The same flow on a phone, with each line of the statement listed under it.'
		}
	},
	ownership: {
		feature: 'ownership',
		headline: 'Know who owns it, and who has been selling',
		lede: 'The whole 13F register and every insider’s Form 4, with scheduled plan sales told apart from decisions.',
		points: [
			{ icon: 'buildings', text: 'Every institutional holder, and how each moved this quarter' },
			{ icon: 'insider', text: 'Insider buys and sells, row by row, as filed' },
			{ icon: 'stamp', text: 'Plan sales marked apart from open-market decisions' }
		],
		desktop: 'ownership',
		phone: 'holders',
		alt: {
			desktop: 'The Ownership tab for an example company: insider buy and sell counters and the Form 4 rows, scheduled plan sales marked apart.',
			phone: 'The same company’s 13F register on a phone: its largest holders and how each changed its stake.'
		}
	},
	notes: {
		feature: 'notes',
		headline: 'Keep a notebook on every name you follow',
		lede: 'Why you bought, what would change your mind. A private timeline for each name, stamped with the price when you wrote it.',
		points: [
			{ icon: 'notebook', text: 'Up to 100 notes a name, seen by no one but you' },
			{ icon: 'stamp', text: 'Each one stamped with the price and the day' },
			{ icon: 'tag', text: 'Tag a note bullish, neutral or bearish and see the count' }
		],
		desktop: 'notes',
		phone: 'notes',
		alt: {
			desktop: 'The Notes tab for an example company: a private timeline of notes, each stamped with the price when written, and the tag counts beside it.',
			phone: 'The same notes on a phone, newest first.'
		}
	},
	macro: {
		feature: 'macro',
		headline: 'See what the Fed is scheduled to do, and what is out this week',
		lede: 'The policy rate, every meeting this year and next, and the release calendar with its figures as they land.',
		points: [
			{ icon: 'bank', text: 'The target range beside EFFR and SOFR' },
			{ icon: 'calendar', text: 'Every meeting, and each release’s figure as it lands' },
			{ icon: 'curve', text: 'The Committee’s median path and the yield curve' }
		],
		desktop: 'macro',
		phone: 'macro',
		alt: {
			desktop: 'The Macro view with example figures: the target range with EFFR and SOFR, the next decision, the Committee’s median path, the meeting list, the release calendar and the yield curve.',
			phone: 'The same view on a phone: the target range, the next decision and the median path.'
		}
	},
	politicians: {
		feature: 'congress',
		headline: 'See what the House has been trading',
		lede: 'Every periodic transaction report from the last 14, 30 or 90 days, read from the filings into one table.',
		points: [
			{ icon: 'table', text: 'Each trade with its amount as filed, by party and side' },
			{ icon: 'members', text: 'The most active members, and how late they filed' },
			{ icon: 'member', text: 'A page for each sitting member, with their holdings' }
		],
		desktop: 'politicians',
		phone: 'member',
		alt: {
			desktop: 'The Congress feed with made-up members: their trades with amounts as filed, the most active members and the filing delay.',
			phone: 'A made-up member’s page on a phone: six months of trades as a timeline.'
		}
	},
	member: {
		feature: 'congress',
		headline: 'Follow one member’s trades over six months',
		lede: 'A page for each sitting member of the House: their trades as a timeline and a table, and the filings behind them.',
		points: [
			{ icon: 'timeline', text: 'Six months of trades, placed on the day each was made' },
			{ icon: 'table', text: 'The issuers they trade most, and every filing' },
			{ icon: 'briefcase', text: 'The holdings on their latest annual report' }
		],
		desktop: 'member',
		phone: 'politicians',
		alt: {
			desktop: 'A member page for a made-up member of the House: six months of trades as a timeline and a table, the most traded issuers and the filings.',
			phone: 'The Congress feed on a phone, with made-up members and their trades.'
		}
	}
};

/** The chip on every product shot. */
export const SHOWCASE_CHIP = 'Preview · example data';

/** The address in the browser window's bar: the product's own, never a page of it. */
export const SHOWCASE_ADDRESS = 'meridianstock.app';
