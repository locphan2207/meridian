<script lang="ts">
	import type { BarRange } from '$lib/data/api';
	import { theme } from '$lib/state/theme.svelte';
	import { viewport } from '$lib/state/viewport.svelte';

	interface Props {
		symbol: string;
		range: BarRange;
	}

	let { symbol, range }: Props = $props();

	let host = $state<HTMLDivElement | null>(null);

	/**
	 * Meridian's seven ranges mapped onto the widget's two timeframe params:
	 * `range` is the visible span, `interval` the bar size. This is what keeps
	 * the toolbar's segmented control authoritative — the design's invariant is
	 * that `symbol` and `terminal.range` derive the whole view, and an iframe
	 * with its own timeframe state would break it.
	 */
	const TIMEFRAME: Record<BarRange, { range: string; interval: string }> = {
		'1D': { range: '1D', interval: '5' },
		'5D': { range: '5D', interval: '30' },
		'1M': { range: '1M', interval: 'D' },
		'3M': { range: '3M', interval: 'D' },
		'6M': { range: '6M', interval: 'D' },
		'1Y': { range: '12M', interval: 'D' },
		'5Y': { range: '60M', interval: 'W' }
	};

	// Just the moving average, which overlays the price pane rather than adding
	// one of its own. Volume is a widget flag rather than a study.
	const STUDIES = ['MASimple@tv-basicstudies'];

	/**
	 * The widget has no reactive API — the only way to re-render it is to blank
	 * the container and append a fresh configured script. So symbol and range
	 * changes tear down and rebuild rather than update.
	 */
	$effect(() => {
		const el = host;
		if (!el) return;

		const tf = TIMEFRAME[range] ?? TIMEFRAME['3M'];

		el.innerHTML = '';
		const mount = document.createElement('div');
		mount.className = 'tradingview-widget-container__widget';
		// Created outside the template, so scoped CSS can't reach it — and
		// `autosize` measures this element. Left unsized it collapses to the
		// widget's own default and leaves dead space below the chart.
		mount.style.height = '100%';
		mount.style.width = '100%';
		el.appendChild(mount);

		const script = document.createElement('script');
		script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
		script.type = 'text/javascript';
		script.async = true;
		// The widget takes strings, not `var()`s, so read the tokens' computed
		// values now. The grid token is an `rgb(var(--ink) / a)`; a probe's
		// computed `color` resolves it to the `rgba(...)` form.
		const tokens = getComputedStyle(document.documentElement);
		const probe = document.createElement('i');
		probe.style.color = 'var(--chart-tv-grid)';
		document.documentElement.appendChild(probe);
		const gridColor = getComputedStyle(probe).color;
		probe.remove();
		const backgroundColor = tokens.getPropertyValue('--panel').trim();

		script.innerHTML = JSON.stringify({
			symbol,
			range: tf.range,
			interval: tf.interval,
			// Candles, with the volume pane on — what the design's own chart drew.
			style: '1',
			hide_volume: false,
			studies: STUDIES,
			// Meridian's toolbar owns the range, so the widget's top toolbar would
			// duplicate it — and an in-widget symbol change would desync
			// `selection.symbol` from every other panel on the page. The side
			// toolbar stays where there is room: it's the drawing tools, and
			// nothing above the chart offers them any more.
			hide_top_toolbar: true,
			// Below 768 it goes. It is a fixed ~56px rail of drawing tools, which
			// is a sixth of a 390px screen spent on pointer-precision work that a
			// phone is the worst place to do — and it was taking that sixth out of
			// the candles, the one thing the pane is for.
			hide_side_toolbar: viewport.compact,
			allow_symbol_change: false,
			hide_legend: false,
			details: false,
			calendar: false,
			hotlist: false,
			withdateranges: false,
			save_image: false,
			watchlist: [],
			compareSymbols: [],
			theme: theme.mode,
			// Panel and grid tokens, so the widget sits on the frame rather than
			// on top of it.
			backgroundColor,
			gridColor,
			timezone: 'exchange',
			locale: 'en',
			autosize: true
		});
		mount.appendChild(script);

		return () => {
			el.innerHTML = '';
		};
	});
</script>

<div class="chart">
	<div class="tradingview-widget-container" bind:this={host}></div>
</div>

<style>
	.chart {
		flex: none;
		/* The design's chart block, the same height as `PriceChart`'s at every
		   width so switching between the two moves nothing else on the page. */
		height: 220px;
		padding: 6px 14px 0;
	}

	@media (max-width: 767px) {
		.chart {
			height: 240px;
		}
	}

	.tradingview-widget-container {
		height: 100%;
		width: 100%;
	}

	.tradingview-widget-container :global(iframe) {
		display: block;
		border-radius: 6px;
	}
</style>
