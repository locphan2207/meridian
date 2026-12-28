<script lang="ts">
	import { untrack } from 'svelte';
	import ArrowRight from 'phosphor-svelte/lib/ArrowRight';
	import Check from 'phosphor-svelte/lib/Check';
	import Plus from 'phosphor-svelte/lib/Plus';
	import X from 'phosphor-svelte/lib/X';
	import { CHECK_NAMES, groupRuns } from '$lib/domain/checkNames';
	import { outcome } from '$lib/domain/failure';
	import { direction, NONE, numOr, pctOr, shares, yieldPct } from '$lib/domain/format';
	import { BAND_COMPACT, gapAfter } from '$lib/domain/meterCell';
	import { exchangeLabel } from '$lib/domain/quote';
	import { formatCap, type ScreenerName } from '$lib/domain/screenerQuery';
	import {
		formatWeek52Range,
		previewMeterCells,
		previewStance,
		sparklineAria,
		sparklineGeometry,
		verdictLabel
	} from '$lib/domain/screenerPreview';
	import { CHECK_COUNT } from '$lib/domain/signalRead';
	import { rangePosition, rangePositionLabel } from '$lib/domain/weekRange';
	import { bars } from '$lib/state/bars.svelte';
	import { company } from '$lib/state/company.svelte';
	import { live } from '$lib/state/live.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { watchlist } from '$lib/state/watchlist.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import { previewRead } from './previewRead.svelte';

	/*
	 * Desktop Quick-Preview Drawer for /screener (#492).
	 *
	 * Docked at `--inspector-w` (320px) on `--panel-chrome` separated from the
	 * screener table by a 1px `--seam` — matching Terminal's SignalInspector.
	 * Fetches Signal Read, 3M bars, and company metrics strictly on demand for
	 * the single selected symbol via Meridian's existing TTL-gated stores.
	 */

	interface Props {
		row: ScreenerName | null;
		onclose: () => void;
	}

	let { row, onclose }: Props = $props();

	const sym = $derived(row?.sym ?? '');

	/*
	 * Kick off single-symbol, TTL-gated loads whenever the previewed symbol
	 * changes. Cancels an older in-flight Signal Read if the reader steps rapidly
	 * down the table so stale responses never race behind the current pick.
	 */
	$effect(() => {
		const target = sym;
		if (!target) return;
		untrack(() => {
			previewRead.load(target);
			bars.load(target, '3M');
			company.load(target);
		});
		return () => {
			previewRead.cancel(target);
		};
	});

	/* ---- Identity & live price ------------------------------------------ */

	const liveQuote = $derived(sym ? live.get(sym) : undefined);
	const compRecord = $derived(sym ? company.get(sym) : undefined);
	const comp = $derived(compRecord?.company);
	const compPending = $derived(!!sym && !compRecord?.settled);

	const price = $derived(liveQuote?.px ?? row?.px);
	const movePct = $derived(liveQuote?.pct ?? row?.pct);
	const exchange = $derived(exchangeLabel(comp?.exchange ?? row?.exchange));
	const inList = $derived(sym ? watchlist.has(sym) : false);
	const listName = $derived(
		watchlist.active.name === 'Watchlist' ? 'the watchlist' : watchlist.active.name
	);

	/* ---- Signal Read ---------------------------------------------------- */

	const read = $derived(sym ? previewRead.get(sym) : undefined);
	const readFailure = $derived(sym ? previewRead.failure(sym) : undefined);
	const readPending = $derived(
		!!sym && (previewRead.pending(sym) || (!previewRead.settled(sym) && !read))
	);
	const readState = $derived(outcome(!!read, readPending, readFailure));
	const stance = $derived(previewStance(read));
	const meterCells = $derived(previewMeterCells(read?.meter, BAND_COMPACT));

	const SKELETON_RUNS = groupRuns(Object.keys(CHECK_NAMES).map((name) => ({ name })));
	const SKELETON_SLOTS = Array.from({ length: CHECK_COUNT }, (_, i) => ({
		index: i,
		gapBefore: i > 0 ? gapAfter(BAND_COMPACT, SKELETON_RUNS, i - 1) : 0
	}));

	/* ---- 3M Price Sparkline --------------------------------------------- */

	const SPARK_W = 280;
	const SPARK_H = 52;
	const bars3M = $derived(sym ? bars.get(sym, '3M') : undefined);
	const barsFailure = $derived(sym ? bars.failure(sym, '3M') : undefined);
	const barsPending = $derived(
		!!sym && (bars.pending(sym, '3M') || (!bars.settled(sym, '3M') && !bars3M))
	);
	const spark = $derived(sparklineGeometry(bars3M, SPARK_W, SPARK_H, 5));
	const barsState = $derived(outcome(!!spark, barsPending, barsFailure));
	const gradId = $derived(`screener-spark-${sym.replace(/[^A-Z0-9]/gi, '_')}`);

	/* ---- 52-week range & metrics ---------------------------------------- */

	const week52Text = $derived(formatWeek52Range(comp?.week52Low, comp?.week52High));
	const week52At = $derived(rangePosition(price, comp?.week52Low, comp?.week52High));
	const week52Aria = $derived(
		comp?.week52Low !== undefined && comp?.week52High !== undefined
			? rangePositionLabel(week52At, numOr(comp.week52Low), numOr(comp.week52High))
			: undefined
	);

	const capValue = $derived(formatCap(row?.cap ?? comp?.marketCap));
	const peValue = $derived(numOr(comp?.peTTM ?? row?.pe, 1));
	const avgVolValue = $derived(shares(comp?.avgVolume));
	const divYieldValue = $derived(yieldPct(comp?.dividendYield ?? row?.dy));
	const rsiValue = $derived(row?.rsi !== undefined ? row.rsi.toFixed(0) : NONE);
	const consValue = $derived(row?.cons ?? NONE);
	const sectorValue = $derived(row?.sector || comp?.sector || NONE);

	function openTerminal(event: MouseEvent) {
		if (!sym) return;
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
			return;
		}
		selection.select(sym);
	}
</script>

<aside class="preview" aria-label={row ? `Quick preview for ${row.sym}` : 'Quick preview'}>
	<header class="head">
		<span class="head-title">Quick preview</span>
		<button
			type="button"
			class="close-btn"
			aria-label="Close preview"
			title="Close preview"
			onclick={onclose}
		>
			<X size={14} aria-hidden="true" />
		</button>
	</header>

	{#if !row}
		<div class="empty">
			<svg class="emblem" viewBox="0 0 36 36" fill="none" aria-hidden="true">
				<circle cx="18" cy="18" r="14" />
				<path d="M2 18h32" />
			</svg>
			<p class="empty-title">Inspect any match</p>
			<p class="empty-copy">
				Click a row to preview its Signal Read, 3M trend, and key metrics without leaving your
				filters. Double-click a row to open it straight in Terminal.
			</p>
		</div>
	{:else}
		<div class="body">
			<section class="section identity" aria-label="Quote summary">
				<div class="id-top">
					<div class="sym-wrap">
						<span class="sym">{row.sym}</span>
						{#if exchange}
							<span class="exchange">{exchange}</span>
						{/if}
					</div>
					<button
						type="button"
						class="watch-btn"
						class:on={inList}
						aria-pressed={inList}
						aria-label={inList
							? `Remove ${row.sym} from ${listName}`
							: `Add ${row.sym} to ${listName}`}
						title={inList
							? `Remove ${row.sym} from ${listName}`
							: `Add ${row.sym} to ${listName}`}
						onclick={() => watchlist.toggle(row.sym)}
					>
						{#if inList}
							<Check size={14} aria-hidden="true" />
						{:else}
							<Plus size={14} aria-hidden="true" />
						{/if}
					</button>
				</div>

				<p class="company-name" title={row.name}>{row.name}</p>
				<p class="company-meta">{sectorValue}</p>

				<div class="price-row">
					<span class="price" data-absent={price === undefined || undefined}>
						{numOr(price)}
					</span>
					<span
						class="pct-pill"
						data-dir={movePct === undefined ? undefined : direction(movePct)}
						data-absent={movePct === undefined || undefined}
					>
						{pctOr(movePct)}
					</span>
				</div>
			</section>

			<section class="section read-section" aria-label="Signal Read">
				<div class="section-head">
					<span class="section-label">Signal Read</span>
					{#if readState === 'data' && read?.partial.length}
						<span
							class="section-note"
							title="Some upstream feeds did not answer: {read.partial.join(', ')}"
						>
							Partial
						</span>
					{/if}
				</div>

				{#if readState === 'pending'}
					<div class="sentence-loading" aria-hidden="true">
						<Skeleton width="94%" height="14px" />
						<Skeleton width="82%" height="14px" />
						<Skeleton width="58%" height="14px" />
					</div>

					<div
						class="meter"
						style:height="{BAND_COMPACT.height}px"
						aria-label="Loading Signal Read"
					>
						<span class="meter-line" style:top="{BAND_COMPACT.height / 2 - 0.5}px"></span>
						{#each SKELETON_SLOTS as slot (slot.index)}
							<span class="meter-slot" style:margin-left="{slot.gapBefore}px">
								<span
									class="meter-wait"
									style:top="{BAND_COMPACT.height / 2 - BAND_COMPACT.pill / 2}px"
									style:height="{BAND_COMPACT.pill}px"
								>
									<Skeleton
										width="100%"
										height="100%"
										radius="var(--r-bar)"
										variant="chop"
										step={slot.index}
									/>
								</span>
							</span>
						{/each}
					</div>

					<div class="tally-loading" aria-hidden="true">
						<Skeleton width="150px" height="11px" />
					</div>
				{:else if readState === 'failed' && readFailure}
					<div class="err-wrap">
						<ErrorPanel
							title="Signal Read is unavailable"
							detail={readFailure.message}
							onretry={() => previewRead.load(sym, true)}
						/>
					</div>
				{:else if readState === 'data' && read && stance}
					{#if read.parts?.length}
						<p class="sentence">
							{#each read.parts as part, i (i)}{#if part.kind === 'stance'}<em
										class="stance"
										data-tone={part.tone}>{part.text}</em
									>{:else if part.kind === 'basis'}<span class="basis">{part.text}</span
									>{:else}{part.text}{/if}{/each}
						</p>
					{:else if read.sentence}
						<p class="sentence">{read.sentence}</p>
					{:else}
						<p class="sentence">{row.sym}’s signals {read.stance}.</p>
					{/if}

					{#if stance.at !== undefined && stance.step !== undefined && stance.scaleAria}
						<div class="scale-row">
							<span class="scale-end">bearish</span>
							<span class="scale" role="img" aria-label={stance.scaleAria}>
								<span class="scale-track"></span>
								{#each [0, 1, 2, 3, 4, 5, 6] as k (k)}
									<span class="scale-tick" class:mid={k === 3} style:left="{(k / 6) * 100}%"></span>
								{/each}
								<span
									class="scale-mark"
									data-tone={stance.tone}
									style:left="{stance.at * 100}%"
								></span>
							</span>
							<span class="scale-end">bullish</span>
						</div>
					{/if}

					<div
						class="meter"
						role="img"
						aria-label={stance.meterAria}
						style:height="{BAND_COMPACT.height}px"
					>
						<span class="meter-line" style:top="{BAND_COMPACT.height / 2 - 0.5}px"></span>
						{#each meterCells as cell (cell.index)}
							<span
								class="meter-slot"
								title="{cell.name}: {verdictLabel(cell.verdict)}"
								style:margin-left="{cell.gapBefore}px"
							>
								<span
									class="meter-cell"
									data-place={cell.place}
									style:top="{cell.top}px"
									style:height="{cell.height}px"
								></span>
							</span>
						{/each}
					</div>

					<div class="tally">
						{#each stance.tally as seg, i (seg.text)}
							{#if i}<span class="dot" aria-hidden="true">·</span>{/if}
							<span class="seg" data-tone={seg.tone}>{seg.text}</span>
						{/each}
						{#if stance.basis}
							<span class="dot" aria-hidden="true">·</span>
							<span class="seg" data-tone="absent">{stance.basis}</span>
						{/if}
					</div>
				{:else}
					<p class="absent-note">No Signal Read available for {row.sym} {NONE}</p>
				{/if}
			</section>

			<section class="section spark-section" aria-label="3-month price trend">
				<div class="section-head">
					<span class="section-label">3M trend</span>
					{#if barsState === 'pending'}
						<Skeleton width="48px" height="11px" />
					{:else if barsState === 'data' && spark}
						<span
							class="spark-pct"
							data-dir={spark.changePct === undefined ? undefined : direction(spark.changePct)}
							data-absent={spark.changePct === undefined || undefined}
						>
							{pctOr(spark.changePct)}
						</span>
					{:else}
						<span class="spark-pct" data-absent="true">{NONE}</span>
					{/if}
				</div>

				{#if barsState === 'pending'}
					<Skeleton width="100%" height="52px" radius="var(--r-control)" />
				{:else if barsState === 'failed' && barsFailure}
					<div class="err-wrap">
						<ErrorPanel
							title="3M price history is unavailable"
							detail={barsFailure.message}
							onretry={() => bars.retry(sym, '3M')}
						/>
					</div>
				{:else if barsState === 'data' && spark}
					<div class="spark-box">
						<svg
							class="spark-svg"
							viewBox="0 0 {SPARK_W} {SPARK_H}"
							preserveAspectRatio="none"
							role="img"
							aria-label={sparklineAria(row.sym, spark)}
						>
							<defs>
								<linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
									<stop
										offset="0%"
										stop-color={spark.dir === 'up' ? 'var(--up)' : 'var(--down)'}
										stop-opacity="0.22"
									/>
									<stop
										offset="100%"
										stop-color={spark.dir === 'up' ? 'var(--up)' : 'var(--down)'}
										stop-opacity="0"
									/>
								</linearGradient>
							</defs>
							<line
								class="spark-base"
								x1="0"
								x2={SPARK_W}
								y1={spark.baseY}
								y2={spark.baseY}
							/>
							<path d={spark.areaPath} fill="url(#{gradId})" />
							<path class="spark-line" data-dir={spark.dir} d={spark.linePath} />
							<circle
								class="spark-dot"
								data-dir={spark.dir}
								cx={spark.lastX}
								cy={spark.lastY}
								r="2.5"
							/>
						</svg>
						<div class="spark-bounds">
							<span>Low {numOr(spark.low)}</span>
							<span>High {numOr(spark.high)}</span>
						</div>
					</div>
				{:else}
					<p class="absent-note">No 3M price history {NONE}</p>
				{/if}
			</section>

			<section class="section metrics-section" aria-label="Key metrics">
				<div class="section-head">
					<span class="section-label">Key metrics</span>
				</div>

				<dl class="metrics-grid">
					<div class="metric">
						<dt>Market cap</dt>
						<dd data-absent={capValue === NONE || undefined}>{capValue}</dd>
					</div>

					<div class="metric">
						<dt>P/E (TTM)</dt>
						<dd data-absent={peValue === NONE || undefined}>{peValue}</dd>
					</div>

					<div class="metric">
						<dt>Avg volume</dt>
						<dd data-absent={!compPending && avgVolValue === NONE ? true : undefined}>
							{#if compPending}
								<Skeleton width="54px" height="12px" />
							{:else}
								{avgVolValue}
							{/if}
						</dd>
					</div>

					<div class="metric">
						<dt>Div. yield</dt>
						<dd data-absent={divYieldValue === NONE || undefined}>{divYieldValue}</dd>
					</div>

					<div class="metric">
						<dt>RSI (14)</dt>
						<dd data-absent={rsiValue === NONE || undefined}>{rsiValue}</dd>
					</div>

					<div class="metric">
						<dt>Consensus</dt>
						<dd class="word" data-absent={consValue === NONE || undefined}>{consValue}</dd>
					</div>

					<div class="metric span-2">
						<div class="range-head">
							<dt>52-wk range</dt>
							<dd data-absent={!compPending && week52Text === NONE ? true : undefined}>
								{#if compPending}
									<Skeleton width="84px" height="12px" />
								{:else}
									{week52Text}
								{/if}
							</dd>
						</div>
						{#if !compPending && week52Aria}
							<span class="range-track" role="img" aria-label={week52Aria}>
								{#if week52At !== undefined}
									<span class="range-dot" style:left="{week52At * 100}%"></span>
								{/if}
							</span>
						{/if}
					</div>
				</dl>
			</section>
		</div>

		<footer class="foot">
			<a
				class="open-cta"
				href="/terminal/{encodeURIComponent(row.sym)}"
				onclick={openTerminal}
			>
				<span>Open {row.sym} in Terminal</span>
				<ArrowRight size={14} aria-hidden="true" />
			</a>
		</footer>
	{/if}
</aside>

<style>
	.preview {
		width: var(--inspector-w);
		flex: none;
		display: flex;
		flex-direction: column;
		min-height: 0;
		background: var(--panel-chrome);
	}

	.head {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		height: 34px;
		padding: 0 8px 0 14px;
		border-bottom: 1px solid var(--seam);
		background: var(--panel-chrome);
	}

	.head-title {
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-label);
		letter-spacing: 0.02em;
	}

	.close-btn,
	.watch-btn {
		flex: none;
		display: grid;
		place-items: center;
		width: max(28px, var(--target));
		height: max(28px, var(--target));
		border-radius: var(--r-control);
		color: var(--ink-secondary);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.close-btn:hover,
	.watch-btn:hover {
		background: var(--surface-hover);
		color: var(--ink-body);
	}

	.watch-btn.on {
		color: var(--accent-text);
		background: var(--surface-active);
	}

	/* ---- Empty state ---------------------------------------------------- */

	.empty {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		justify-content: center;
		gap: 10px;
		padding: 24px 20px;
	}

	.emblem {
		width: 32px;
		height: 32px;
		stroke: var(--ink-mark-faint);
		stroke-width: 1.25;
	}

	.empty-title {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-read-card);
		line-height: 1.2;
		color: var(--ink-body);
	}

	.empty-copy {
		margin: 0;
		font-size: var(--text-ui);
		line-height: 1.45;
		color: var(--ink-secondary);
	}

	/* ---- Populated body ------------------------------------------------- */

	.body {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
	}

	.section {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 9px 14px;
		border-bottom: 1px solid var(--seam);
	}

	.section:last-child {
		border-bottom: 0;
	}

	.section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.section-label {
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	.section-note {
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-secondary);
		padding: 1px 6px;
		border-radius: var(--r-tag);
		background: var(--raised);
	}

	/* ---- Identity & price ----------------------------------------------- */

	.identity {
		gap: 2px;
	}

	.id-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.sym-wrap {
		display: flex;
		align-items: baseline;
		gap: 8px;
		min-width: 0;
	}

	.sym {
		font-family: var(--font-display);
		font-size: var(--text-profile-name);
		line-height: 1.05;
		letter-spacing: -0.015em;
		color: var(--ink-body);
	}

	.exchange {
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-label);
		padding: 2px 6px;
		border-radius: var(--r-tag);
		background: var(--raised);
		white-space: nowrap;
	}

	.company-name {
		margin: 0;
		font-size: var(--text-ui);
		line-height: 1.25;
		color: var(--ink-secondary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.company-meta {
		margin: 0;
		font-size: var(--text-label);
		color: var(--ink-label);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.price-row {
		display: flex;
		align-items: baseline;
		gap: 8px;
		margin-top: 4px;
	}

	.price {
		font-family: var(--font-num);
		font-size: var(--text-tile-stat);
		font-weight: 500;
		line-height: 1.1;
		color: var(--ink-body);
	}

	.pct-pill {
		font-family: var(--font-num);
		font-size: var(--text-small);
		font-weight: 500;
		padding: 2px 7px;
		border-radius: var(--r-chip);
		background: var(--raised);
		color: var(--ink-secondary);
	}

	.pct-pill[data-dir='up'] {
		background: var(--up-pill);
		color: var(--up-text);
	}

	.pct-pill[data-dir='down'] {
		background: var(--down-pill);
		color: var(--down-text);
	}

	[data-absent] {
		color: var(--ink-label);
	}

	/* ---- Signal Read ---------------------------------------------------- */

	.sentence {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-read-card);
		line-height: 1.26;
		letter-spacing: -0.01em;
		text-wrap: pretty;
		color: var(--ink-body);
	}

	.sentence-loading {
		display: flex;
		flex-direction: column;
		gap: 7px;
		min-height: 54px;
		justify-content: center;
	}

	.stance {
		font-style: italic;
	}

	.stance[data-tone='bull'] {
		color: var(--verdict-bull-text);
	}

	.stance[data-tone='bear'] {
		color: var(--verdict-bear-text);
	}

	.basis {
		color: var(--ink-label);
	}

	.scale-row {
		display: flex;
		align-items: center;
		gap: 10px;
		height: 16px;
		font-size: var(--text-label);
		line-height: 1;
		color: var(--ink-label);
	}

	.scale-end {
		flex: none;
	}

	.scale {
		position: relative;
		flex: 1;
		min-width: 0;
		height: 16px;
	}

	.scale-track {
		position: absolute;
		left: 0;
		right: 0;
		top: 7.5px;
		height: 1px;
		background: var(--meter-line);
	}

	.scale-tick {
		position: absolute;
		top: 5px;
		width: 1px;
		height: 6px;
		margin-left: -0.5px;
		background: var(--ink-mark-faint);
	}

	.scale-tick.mid {
		top: 3px;
		height: 10px;
	}

	.scale-mark {
		position: absolute;
		top: 1px;
		width: 14px;
		height: 14px;
		translate: -50% 0;
		border: 1.5px solid currentColor;
		border-radius: 50%;
		background: var(--panel-chrome);
		color: var(--ink-body);
	}

	.scale-mark::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: 4.75px;
		height: 1.5px;
		background: currentColor;
	}

	.scale-mark[data-tone='bull'] {
		color: var(--verdict-bull-text);
	}

	.scale-mark[data-tone='bear'] {
		color: var(--verdict-bear-text);
	}

	.meter {
		position: relative;
		display: flex;
		--chop-peak: 2;
	}

	.meter-line {
		position: absolute;
		left: 0;
		right: 0;
		height: 1px;
		background: var(--meter-line);
	}

	.meter-slot {
		position: relative;
		flex: 1 1 0;
		min-width: 0;
	}

	.meter-wait {
		position: absolute;
		left: 0;
		right: 0;
	}

	.meter-cell {
		position: absolute;
		left: 0;
		right: 0;
		border-radius: var(--r-bar);
		background: var(--verdict-neutral);
	}

	.meter-cell[data-place='above'] {
		background: var(--verdict-bull-strong);
	}

	.meter-cell[data-place='below'] {
		background: var(--verdict-bear-strong);
	}

	.meter-cell[data-place='hollow'] {
		background: var(--panel-chrome);
		box-shadow: inset 0 0 0 1px var(--verdict-absent);
	}

	.tally {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 5px;
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	.tally-loading {
		display: flex;
		align-items: center;
		min-height: 16px;
	}

	.seg[data-tone='bull'] {
		color: var(--verdict-bull-text);
	}

	.seg[data-tone='bear'] {
		color: var(--verdict-bear-text);
	}

	.seg[data-tone='ink'] {
		color: var(--ink-secondary);
	}

	.seg[data-tone='absent'] {
		color: var(--ink-label);
	}

	.dot {
		color: var(--ink-label);
	}

	.absent-note {
		margin: 0;
		font-size: var(--text-small);
		color: var(--ink-label);
	}

	.err-wrap :global(.error.box) {
		margin: 0;
		padding: 14px 12px;
	}

	.err-wrap :global(.error.line) {
		margin: 0;
	}

	/* ---- 3M Sparkline --------------------------------------------------- */

	.spark-pct {
		font-family: var(--font-num);
		font-size: var(--text-small);
		font-weight: 500;
		color: var(--ink-secondary);
	}

	.spark-pct[data-dir='up'] {
		color: var(--up-text);
	}

	.spark-pct[data-dir='down'] {
		color: var(--down-text);
	}

	.spark-box {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.spark-svg {
		display: block;
		width: 100%;
		height: 52px;
		overflow: visible;
	}

	.spark-base {
		stroke: var(--ink-line);
		stroke-width: 1;
		stroke-dasharray: 2 3;
		vector-effect: non-scaling-stroke;
	}

	.spark-line {
		fill: none;
		stroke: var(--ink-mark);
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
	}

	.spark-line[data-dir='up'] {
		stroke: var(--up);
	}

	.spark-line[data-dir='down'] {
		stroke: var(--down);
	}

	.spark-dot {
		fill: var(--ink-mark);
	}

	.spark-dot[data-dir='up'] {
		fill: var(--up);
	}

	.spark-dot[data-dir='down'] {
		fill: var(--down);
	}

	.spark-bounds {
		display: flex;
		justify-content: space-between;
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	/* ---- Key metrics grid ----------------------------------------------- */

	.metrics-grid {
		margin: 0;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 5px;
	}

	.metric {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 6px 9px;
		border-radius: var(--r-chip);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--ink-line-faint);
		min-width: 0;
	}

	.metric.span-2,
	.metric:last-child:nth-child(odd) {
		grid-column: span 2;
		gap: 5px;
	}

	.metric dt {
		font-size: var(--text-label);
		color: var(--ink-label);
		white-space: nowrap;
	}

	.metric dd {
		margin: 0;
		font-family: var(--font-num);
		font-size: var(--text-figure);
		color: var(--ink-body);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		display: flex;
		align-items: center;
		min-height: 17px;
	}

	.metric dd.word {
		font-family: var(--font-ui);
		font-size: var(--text-small);
	}

	.metric dd[data-absent] {
		color: var(--ink-label);
	}

	.range-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
	}

	.range-track {
		position: relative;
		display: block;
		width: 100%;
		height: 4px;
		border-radius: var(--r-round);
		background: var(--ink-line);
	}

	.range-dot {
		position: absolute;
		top: 50%;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--ink-body);
		translate: -50% -50%;
	}

	/* ---- Footer CTA ----------------------------------------------------- */

	.foot {
		flex: none;
		padding: 10px 14px;
		border-top: 1px solid var(--seam);
		background: var(--panel-chrome);
	}

	/* Obsidian Seam primary CTA (#519): restrained `--raised` surface with an
	   `--accent` hairline border and crisp accent ink in both dark and light themes. */
	.open-cta {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		width: 100%;
		min-height: 36px;
		padding: 0 14px;
		border: 1px solid var(--accent);
		border-radius: var(--r-control);
		background: var(--raised);
		color: var(--accent-text);
		font-size: var(--text-ui);
		font-weight: 600;
		text-decoration: none;
		transition:
			background var(--dur-hover) var(--ease),
			border-color var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.open-cta:hover {
		background: var(--surface-hover);
		border-color: var(--accent-text);
		color: var(--ink-body);
	}

	.open-cta:focus-visible {
		outline: 2px solid var(--accent-text);
		outline-offset: 2px;
	}
</style>
