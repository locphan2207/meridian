<script lang="ts">
	import { PANES, type ChartGeometry } from '$lib/domain/chart';

	let { geometry }: { geometry: ChartGeometry } = $props();

	const { W, PRICE_H, VOL_H, RSI_H, MACD_H } = PANES;
</script>

<!--
	Four stacked panes sharing one x-scale. Each has its own viewBox and is
	stretched with preserveAspectRatio="none", so the domain layer works in
	pane units and never needs to know the rendered pixel size.
-->
<div class="chart">
	<div class="panes">
		<div class="pane price">
			<svg viewBox="0 0 {W} {PRICE_H}" preserveAspectRatio="none">
				<path d={geometry.gridPath} fill="none" stroke="rgb(var(--ink) / 0.11)" stroke-width="1" />
				<polyline
					points={geometry.ma}
					fill="none"
					stroke="var(--accent)"
					stroke-width="2.4"
					stroke-opacity="0.85"
				/>
				<path d={geometry.upWicks} fill="none" stroke="var(--up)" stroke-width="1.6" />
				<path d={geometry.downWicks} fill="none" stroke="var(--down)" stroke-width="1.6" />
				<path d={geometry.upBodies} fill="var(--up)" />
				<path d={geometry.downBodies} fill="var(--down)" />
				<line
					x1="0"
					x2={W}
					y1={geometry.lastY}
					y2={geometry.lastY}
					stroke="var(--ink-body)"
					stroke-width="1"
					stroke-dasharray="4 4"
					stroke-opacity="0.5"
				/>
			</svg>

			<div class="axis" aria-hidden="true">
				{#each geometry.grid as line (line.pct)}
					<span class="axis-label" style:top="{line.pct}%">{line.label}</span>
				{/each}
			</div>
		</div>

		<div class="pane volume">
			<svg viewBox="0 0 {W} {VOL_H}" preserveAspectRatio="none">
				<path d={geometry.volUp} fill="var(--up)" fill-opacity="0.45" />
				<path d={geometry.volDown} fill="var(--down)" fill-opacity="0.45" />
			</svg>
			<span class="pane-label">Volume · {geometry.volLabel}</span>
		</div>

		<div class="pane bordered">
			<svg viewBox="0 0 {W} {RSI_H}" preserveAspectRatio="none">
				<line
					x1="0"
					x2={W}
					y1="18"
					y2="18"
					stroke="rgb(var(--ink) / 0.14)"
					stroke-width="1"
					stroke-dasharray="3 3"
				/>
				<line
					x1="0"
					x2={W}
					y1="42"
					y2="42"
					stroke="rgb(var(--ink) / 0.14)"
					stroke-width="1"
					stroke-dasharray="3 3"
				/>
				<polyline points={geometry.rsiLine} fill="none" stroke="#8ae6f2" stroke-width="1.8" />
			</svg>
			<span class="pane-label">RSI 14 · {geometry.rsiNow?.toFixed(1) ?? '—'}</span>
		</div>

		<div class="pane bordered">
			<svg viewBox="0 0 {W} {MACD_H}" preserveAspectRatio="none">
				<line x1="0" x2={W} y1={MACD_H / 2} y2={MACD_H / 2} stroke="rgb(var(--ink) / 0.16)" />
				<path d={geometry.macdUp} fill="var(--up)" fill-opacity="0.5" />
				<path d={geometry.macdDown} fill="var(--down)" fill-opacity="0.5" />
				<polyline points={geometry.macdLine} fill="none" stroke="var(--accent)" stroke-width="1.6" />
				<polyline
					points={geometry.signalLine}
					fill="none"
					stroke="#8ae6f2"
					stroke-width="1.4"
					stroke-opacity="0.7"
				/>
			</svg>
			<span class="pane-label">MACD 12 26 9 · {geometry.macdNow.toFixed(2)}</span>
		</div>

	</div>
</div>

<!-- Outside the fixed-height chart block, so the x labels don't steal
     height from the price pane. -->
<div class="x-axis" aria-hidden="true">
	{#each geometry.axisLabels as label, i (i)}
		<span
			class="x-label"
			style:left="{i * 25}%"
			style:transform="translateX({i === 0 ? '0' : i === 4 ? '-100%' : '-50%'})"
		>
			{label}
		</span>
	{/each}
</div>

<style>
	.chart {
		flex: none;
		height: 326px;
		display: flex;
		padding: 6px 0 0 14px;
	}

	.panes {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
		gap: 3px;
		/* Room for the right-hand price axis labels. */
		padding-right: 56px;
		position: relative;
	}

	svg {
		width: 100%;
		height: 100%;
		display: block;
	}

	.pane {
		position: relative;
	}

	.price {
		flex: 1;
		min-height: 0;
	}

	.price svg {
		overflow: visible;
	}

	.volume {
		flex: none;
		height: 62px;
	}

	.bordered {
		flex: none;
		height: 60px;
		border-top: 1px solid var(--ink-rule-soft);
	}

	.pane-label {
		position: absolute;
		left: 4px;
		top: 1px;
		font-size: var(--text-micro);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: rgb(var(--ink) / 0.4);
	}

	.axis {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.axis-label {
		position: absolute;
		right: -52px;
		transform: translateY(-50%);
		font-size: var(--text-micro);
		color: var(--ink-caption-dim);
	}

	.x-axis {
		position: relative;
		height: 14px;
		flex: none;
		margin: 0 56px 0 14px;
	}

	.x-label {
		position: absolute;
		top: 1px;
		font-size: var(--text-micro);
		color: rgb(var(--ink) / 0.38);
		white-space: nowrap;
	}
</style>
