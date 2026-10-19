import { env } from '$env/dynamic/public';

/**
 * Which chart the terminal draws: Meridian's own, or the TradingView widget.
 *
 * Meridian's is the default — `PriceChart.svelte`, drawn from the same bars as
 * the readout and the checks. `PUBLIC_TRADINGVIEW_CHART=on` brings back the
 * TradingView embed, which draws from its own (delayed) feed into an iframe.
 *
 * Read at runtime, not inlined at build: SvelteKit serves `PUBLIC_*` variables
 * to the page from the server's environment, so switching is an environment
 * change on the server and a page reload, with no rebuild.
 *
 * An unrecognised value is refused out loud rather than read as either answer,
 * the same rule the API applies to a mistyped range — and it falls back to our
 * own chart, which is the one that needs no third party to be reachable.
 */

const ON = new Set(['on', 'true', '1', 'yes']);
const OFF = new Set(['', 'off', 'false', '0', 'no']);

function read(raw: string | undefined): boolean {
	const value = (raw ?? '').trim().toLowerCase();
	if (ON.has(value)) return true;
	if (!OFF.has(value)) {
		console.warn(
			`PUBLIC_TRADINGVIEW_CHART=${JSON.stringify(raw)} is not on or off; drawing Meridian's own chart.`
		);
	}
	return false;
}

export const tradingViewChart: boolean = read(env.PUBLIC_TRADINGVIEW_CHART);
