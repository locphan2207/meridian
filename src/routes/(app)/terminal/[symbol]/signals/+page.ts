import { redirect } from '@sveltejs/kit';
import { terminal } from '$lib/state/terminal.svelte';

/**
 * `/terminal/AAPL/signals`: the terminal with its Signals tab open — the
 * address the Signals share card prints and Copy link copies (#294), as
 * `../earnings` is the Earnings card's.
 */
export function load({ params }) {
	terminal.selectTab('signals');
	redirect(307, `/terminal/${encodeURIComponent(params.symbol.toUpperCase())}`);
}
