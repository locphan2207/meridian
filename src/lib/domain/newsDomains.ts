/**
 * Which publishers' headlines the News tab will draw from GDELT.
 *
 * GDELT reads everything — 120,123 articles from 6,472 domains on 28 October
 * 2026 — and most of it is not company coverage, or is company coverage nobody
 * wrote. An allow-list rather than a block-list because the failure modes are
 * not symmetric: a missing outlet costs a few headlines, a junk one puts a
 * machine-written page under a real company's name, and the junk domains are
 * the ones that multiply (one syndication network alone is hundreds of them).
 * It starts strict on purpose. Adding an outlet is a one-line change with a
 * reason; finding out a domain was junk happens in front of a reader.
 *
 * ## What is in
 *
 * Outlets that write their own copy about companies, in five classes:
 *
 * - **Business and markets press** — CNBC, Business Insider, Forbes, Fortune,
 *   Investor's Business Daily, the Motley Fool, Seeking Alpha's news desk,
 *   Morningstar, RTTNews, The Globe and Mail, the AFR, Nikkei. These are where
 *   "Why Celestica stock jumped today" headlines come from, which is the tab's
 *   whole subject.
 * - **Wire services** — Reuters, AP, Bloomberg, UPI. GDELT does not currently
 *   reach any of them (none appeared in a day of files) and they are listed
 *   anyway, so the day it does they are drawn without a code change.
 * - **Technology and industry trade press** — The Verge, TechCrunch, Ars
 *   Technica, SiliconANGLE, DIGITIMES, The Register, aviation, energy, retail
 *   and banking trades. They report a company's product, supply-chain and
 *   contract news before the general press does, and a headline there is
 *   almost always about the company it names.
 * - **General papers of record** with a business desk — the BBC, the
 *   Guardian, the New York Times, NPR, CBS, NBC and ABC News, the LA Times. A
 *   company in one of their headlines is news about that company.
 * - **Nothing else.**
 *
 * ## What is out, and the measured reason for each
 *
 * - **Syndication networks.** Big News Network publishes one wire story under
 *   hundreds of place-name domains — `japanherald.com`, `texasguardian.com`,
 *   `northkoreatimes.com` — and "Microsoft moves to shed quarter of workforce"
 *   arrived 60 times in one day. iHeart's local stations (9,725 articles, the
 *   largest domain in the file) do the same with "FTC Sues Dollar General |
 *   KISS 98.3". AOL reposts other outlets' articles. Copies, not coverage.
 * - **Machine-written ticker pages.** `themarketsdaily.com`,
 *   `dailypolitical.com`, `tickerreport.com` and their siblings generate
 *   "VeriSign (NASDAQ:VRSN) Stock: Insider Sells 3,256 Shares" from filings by
 *   the hundred. Nobody wrote them, and the drawer already has the filings.
 * - **Press-release wires.** PR Newswire, Business Wire, GlobeNewswire,
 *   PR-Inside. A release is the company's own words, not coverage of it, and
 *   the wires carry law-firm solicitations in volume, such as "Kaplan Fox
 *   Encourages Investors of Honeywell Aerospace Inc." (PR-Inside).
 * - **Entertainment and consumer reviews.** Screen Rant, Collider, MovieWeb,
 *   TechRadar, Tom's Guide. "Netflix's New Sci-Fi Movie Brings An Alien Back"
 *   is about a film, and "I've tested the Asus ProArt … its powerful Nvidia
 *   chip" is about a laptop.
 * - **Other markets' national press.** The Indian business press is large in
 *   GDELT (Moneycontrol, Mint, Business Standard) and writes about Reliance
 *   Industries, which shares a name with Reliance, Inc., a US steel
 *   distributor; the tagger cannot tell them apart from a headline. They stay
 *   out until it can.
 * - **Court records, aggregators and blogs** — `indiankanoon.org`, `wn.com`,
 *   ZeroHedge, Daily Kos.
 */

export type OutletClass = 'business' | 'wire' | 'trade' | 'general';

/**
 * The list, by registrable domain as GDELT writes it (`bbc.co.uk`, and
 * `nikkei.com` for `asia.nikkei.com`).
 */
export const NEWS_OUTLETS: Readonly<Record<string, OutletClass>> = {
	// Business and markets
	'cnbc.com': 'business',
	'foxbusiness.com': 'business',
	'businessinsider.com': 'business',
	'forbes.com': 'business',
	'fortune.com': 'business',
	'investors.com': 'business',
	'kiplinger.com': 'business',
	'marketwatch.com': 'business',
	'barrons.com': 'business',
	'wsj.com': 'business',
	'ft.com': 'business',
	'economist.com': 'business',
	'fool.com': 'business',
	'seekingalpha.com': 'business',
	'morningstar.com': 'business',
	'rttnews.com': 'business',
	'proactiveinvestors.com': 'business',
	'247wallst.com': 'business',
	'investinglive.com': 'business',
	'pymnts.com': 'business',
	'cityam.com': 'business',
	'theglobeandmail.com': 'business',
	'financialpost.com': 'business',
	'bnnbloomberg.ca': 'business',
	'afr.com': 'business',
	'nikkei.com': 'business',
	'businesstimes.com.sg': 'business',

	// Wire services
	'reuters.com': 'wire',
	'apnews.com': 'wire',
	'bloomberg.com': 'wire',
	'upi.com': 'wire',

	// Technology and industry trade
	'theverge.com': 'trade',
	'techcrunch.com': 'trade',
	'arstechnica.com': 'trade',
	'wired.com': 'trade',
	'engadget.com': 'trade',
	'zdnet.com': 'trade',
	'siliconangle.com': 'trade',
	'theregister.com': 'trade',
	'digitimes.com': 'trade',
	'nextplatform.com': 'trade',
	'tomshardware.com': 'trade',
	'9to5mac.com': 'trade',
	'insideevs.com': 'trade',
	'telecompaper.com': 'trade',
	'oilprice.com': 'trade',
	'rigzone.com': 'trade',
	'upstreamonline.com': 'trade',
	'aviationweek.com': 'trade',
	'flightglobal.com': 'trade',
	'retaildive.com': 'trade',
	'americanbanker.com': 'trade',
	'investmentnews.com': 'trade',

	// General papers of record
	'bbc.co.uk': 'general',
	'bbc.com': 'general',
	'theguardian.com': 'general',
	'nytimes.com': 'general',
	'npr.org': 'general',
	'cbsnews.com': 'general',
	'nbcnews.com': 'general',
	'abcnews.com': 'general',
	'latimes.com': 'general'
};

/** The outlet class a domain belongs to, or `undefined` when it is not listed. */
export function outletOf(domain: string): OutletClass | undefined {
	let d = domain.trim().toLowerCase().replace(/^www\./, '');
	// A subdomain of a listed outlet is that outlet: `asia.nikkei.com`.
	for (;;) {
		const hit = NEWS_OUTLETS[d];
		if (hit) return hit;
		const dot = d.indexOf('.');
		if (dot < 0 || d.indexOf('.', dot + 1) < 0) return undefined;
		d = d.slice(dot + 1);
	}
}

/**
 * Pages on listed outlets that are not articles.
 *
 * Some outlets title their quote and research pages like headlines, and
 * GDELT indexes them: "Revolution Medicines (RVMD) Stock Price, News &
 * Analysis" is 24/7 Wall St's page for a ticker, "PCAR - PACCAR Inc Analysis"
 * Morningstar's, "Alphabet CDR (Cad Hedged) (GOOG-T) Stock Price and News" The
 * Globe and Mail's, "ADT - ADT - Stock Price & News" the Motley Fool's. They
 * are told apart by path, which is how the sites themselves file them.
 */
const NOT_ARTICLES: readonly RegExp[] = [
	/^https?:\/\/(www\.)?247wallst\.com\/companies\//i,
	/^https?:\/\/(www\.)?theglobeandmail\.com\/investing\/markets\/stocks\//i,
	/^https?:\/\/(www\.)?fool\.com\/quote\//i,
	/^https?:\/\/(www\.)?morningstar\.com\/stocks\/[^/]+\/[^/]+\/(analysis|quote|valuation|financials)\/?$/i
];

/** Whether a URL on a listed outlet is an article rather than a quote page. */
export function isArticle(url: string): boolean {
	return !NOT_ARTICLES.some((pattern) => pattern.test(url));
}
