import { redirect } from '@sveltejs/kit';
import { terminal } from '$lib/state/terminal.svelte';

/**
 * `/terminal/AAPL/signals`: the terminal with its Signals tab open — the
 * address the Signals share card prints and Copy link copies (#294), as
 * `../earnings` is the Earnings card's.
 *
 * The query rides along, so Stripe's cancel_url (`…/earnings?checkout=closed`,
 * #364) still reaches the terminal with its marker.
 */
export function load({ params, url }) {
	terminal.selectTab('signals', { track: false });
	redirect(307, `/terminal/${encodeURIComponent(params.symbol.toUpperCase())}${url.search}`);
}
