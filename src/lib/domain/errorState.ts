/**
 * How a failed panel draws itself (#446, A1).
 *
 * A failure used to be a box with a red border on every panel that lost its
 * read. Red means a price went down here (`--up` / `--down`, design rule 5),
 * so a failure read as bad news about the stock — and one feed outage put six
 * of those boxes on the terminal, all louder than the stale banner, which is
 * the one message that matters when the feed is down.
 *
 * So the form depends on whether the failure is the panel's own:
 *
 * - **`line`** — the stale banner is up. The banner already says the feed is
 *   down, once; each panel answers with one muted line and "Try again", and
 *   adds nothing louder than the banner.
 * - **`box`** — the banner is not up, so this panel failed on its own (its
 *   own upstream, a malformed link). Nothing else on screen explains it, so it
 *   gets a bordered box in a neutral line token, with the upstream's words.
 *
 * Neither form is ever red, and neither uses the accent.
 */
export type ErrorForm = 'line' | 'box';

export function errorForm(feedStale: boolean): ErrorForm {
	return feedStale ? 'line' : 'box';
}

/**
 * The upstream's own words, or nothing. Callers pass `error ?? ''`, and an
 * empty or blank string is absent, never an empty paragraph or tooltip.
 */
export function errorWords(detail: string | undefined): string | undefined {
	const words = detail?.trim();
	return words ? words : undefined;
}
