<script lang="ts">
	import { goto } from '$app/navigation';
	import ArrowUpRight from 'phosphor-svelte/lib/ArrowUpRight';
	import type { SymbolView } from '$lib/data/view';
	import { closeBefore, withLatest } from '$lib/domain/chart';
	import { NONE, monthDay, numOr, pctOr } from '$lib/domain/format';
	import {
		INDEX_FUNDS,
		MARKET,
		barExtent,
		daysUntil,
		relativeSentence,
		sectorOf,
		sparkline,
		yieldAt
	} from '$lib/domain/relative';
	import { isExtended, moveBasis, sessionDay, sessionTag } from '$lib/domain/session';
	import { bars } from '$lib/state/bars.svelte';
	import { live } from '$lib/state/live.svelte';
	import { macro } from '$lib/state/macro.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { tape } from '$lib/state/tape.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import Sparkline from './rail/Sparkline.svelte';

	/*
	 * The market around the open name — the one thing no drawer tab shows.
	 *
	 * This rail used to repeat two tabs: a sentiment summary that is the
	 * evidence on Signals, and the headlines that are News. It now answers what
	 * the rest of the terminal cannot: what the market did today, whether the
	 * open name moved with it, and where rates stand. Three sections, each
	 * settled from its own read, so one failing leaves the other two drawn:
	 *
	 * - the index funds, from the live price poll and `/api/bars?range=1D`;
	 * - the name against its sector fund and SPY, from the same poll and the
	 *   tape's S&P 500 membership;
	 * - rates, from `/api/macro` — the curve and the Board's schedule.
	 *
	 * Below 1600px the rail is not drawn and this has no other home; the owner
	 * chose that over a fourth copy of a tab. See design/README.md, Responsive.
	 */

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
	}

	let { symbol, view }: Props = $props();

	/** Whose symbols these are on the price poll — see `live.hold`. */
	const OWNER = 'right-rail';

	const overview = $derived(tape.overview);
	const session = $derived(overview?.session);

	/*
	 * The membership, when the tape has one. A tape whose State Street read
	 * failed answers with no sectors, and that is "we don't know", not "this
	 * name is in no sector" — so only a non-empty list can say a name is
	 * outside the S&P 500.
	 */
	const membership = $derived(overview?.sectors.length ? overview.sectors : undefined);
	const sector = $derived(membership && symbol ? sectorOf(symbol, membership) : undefined);
	const outside = $derived(membership !== undefined && sector === undefined);
	const isFund = $derived(sector !== undefined && sector.fund === symbol);

	const railSymbols = $derived([
		...INDEX_FUNDS.map((f) => f.symbol),
		...(sector && !isFund ? [sector.fund] : [])
	]);

	/*
	 * The rail's funds go on the price poll for as long as it is mounted, and
	 * come off when it is not — under 1600px, or on another route. `hold`
	 * rather than `track`, because `untrack` takes a symbol off whoever put it
	 * there: releasing SPY must not stop pricing SPY as the open name.
	 */
	$effect(() => {
		live.hold(OWNER, railSymbols);
	});
	$effect(() => () => live.release(OWNER));

	/*
	 * Kicking off fetches. Both loads are idempotent and TTL-gated.
	 *
	 * The sparklines wait for the tape. Each is two reads — the session and the
	 * daily closes its baseline comes from — so four funds are eight requests,
	 * and this effect runs before the page's own: on a cold load they took the
	 * browser's six connections ahead of the open name's quote and record.
	 * The tape is what dates the lines anyway. Reading its stamp also re-asks
	 * on each tape poll, so the lines follow the session the way the map does —
	 * once a minute per fund at most, which is the `1D` bars' own TTL.
	 */
	$effect(() => {
		macro.load();
		if (!tape.settled) return;
		void tape.overview?.at;
		for (const f of INDEX_FUNDS) bars.load(f.symbol, '1D');
	});

	/* ---- Index funds ---- */

	// Nasdaq's own market status, the gate the price chart folds the live price
	// in under — so a sparkline and the chart of the same fund agree.
	const marketOpen = $derived(overview?.status?.toLowerCase() === 'open');

	/*
	 * "Today" only while it is. Outside the session a quote's move runs from
	 * the last close, and the `1D` line is the regular session alone, as on the
	 * chart — so the caption says both, in the screener's words for the move.
	 */
	const tag = $derived(session === 'regular' ? 'Today' : sessionTag(session));
	const basis = $derived(
		session && session !== 'regular'
			? `Chg % is ${isExtended(session) ? 'the move since the last close' : moveBasis(session)}; the lines are the regular session only.`
			: undefined
	);

	const indexRows = $derived(
		INDEX_FUNDS.map((f) => {
			const snap = live.get(f.symbol);
			const intraday = withLatest(bars.get(f.symbol, '1D'), snap, '1D', marketOpen);
			return {
				...f,
				px: snap?.px,
				pct: snap?.pct,
				pending: live.pending(f.symbol),
				tick: live.tick(f.symbol),
				spark: sparkline(intraday, closeBefore(bars.daily(f.symbol), intraday)),
				sparkPending: !bars.settled(f.symbol, '1D')
			};
		})
	);

	// The section fails only when it has nothing at all to draw. A fund the
	// feed has no price for is a dash in its own row.
	const indexFailed = $derived(
		live.status === 'error' && INDEX_FUNDS.every((f) => live.get(f.symbol) === undefined)
	);

	function open(target: string) {
		selection.select(target);
		goto(`/terminal/${target}`, { replaceState: true, noScroll: true, keepFocus: true });
	}

	/* ---- Against its market ---- */

	interface MoveRow {
		key: string;
		label: string;
		sub?: string;
		pct?: number;
		pending: boolean;
		/** Said in place of a bar, for a row that has nothing to measure. */
		note?: string;
	}

	const subjectPending = $derived(!symbol || (view?.pending ?? true));
	const marketPct = $derived(live.get(MARKET)?.pct);
	const fundPct = $derived(sector ? live.get(sector.fund)?.pct : undefined);

	const moveRows = $derived.by((): MoveRow[] => {
		const rows: MoveRow[] = [
			{
				key: 'name',
				label: symbol || NONE,
				// No company name: the quote header gives it, and a long one would
				// have to be cut short in this column.
				sub: isFund ? `${sector?.sector} fund` : symbol === MARKET ? 'S&P 500 fund' : undefined,
				pct: view?.pct,
				pending: subjectPending
			}
		];
		if (symbol === MARKET) return rows;

		if (!tape.settled) {
			rows.push({ key: 'sector', label: 'Sector', pending: true });
		} else if (sector && !isFund) {
			rows.push({
				key: 'sector',
				label: sector.fund,
				sub: sector.sector,
				pct: fundPct,
				pending: live.pending(sector.fund)
			});
		} else if (outside) {
			rows.push({ key: 'sector', label: 'Sector', note: 'Not in the S&P 500', pending: false });
		} else if (!isFund) {
			rows.push({ key: 'sector', label: 'Sector', note: 'Membership unavailable', pending: false });
		}

		rows.push({
			key: 'market',
			label: MARKET,
			sub: 'S&P 500 fund',
			pct: marketPct,
			pending: live.pending(MARKET)
		});
		return rows;
	});

	const extent = $derived(barExtent(moveRows.map((r) => (r.pending ? undefined : r.pct))));

	const sentencePending = $derived(moveRows.some((r) => r.pending));
	const sentence = $derived(
		relativeSentence({
			symbol,
			pct: view?.pct,
			sector: sector ? { fund: sector.fund, pct: isFund ? view?.pct : fundPct } : undefined,
			outside,
			market: marketPct
		})
	);

	const againstFailed = $derived(
		!!symbol &&
			live.status === 'error' &&
			live.get(symbol) === undefined &&
			live.get(MARKET) === undefined
	);

	/** A bar's left edge and width, in percent of its track, from the centre line. */
	function barGeometry(pct: number) {
		const width = (Math.min(Math.abs(pct), extent) / extent) * 50;
		return { left: pct >= 0 ? 50 : 50 - width, width };
	}

	/* ---- Rates ---- */

	const m = $derived(macro.view);
	const curve = $derived(m?.curve?.latest);
	const tenYear = $derived(yieldAt(curve?.points, '10Y'));
	const twoYear = $derived(yieldAt(curve?.points, '2Y'));
	const curveDay = $derived(curve?.date ? sessionDay(curve.date) : undefined);
	const next = $derived(m?.next);
	const countdown = $derived(m && next ? daysUntil(m.today, next.end) : undefined);
	const ratesPending = $derived(!macro.settled);
	const ratesFailed = $derived(macro.settled && !m && macro.error !== null);

	const percent = (y: number | undefined) => (y === undefined ? NONE : `${numOr(y)}%`);
</script>

<aside class="rail">
	<!-- ---- The market today ---- -->
	<section class="block">
		<div class="head">
			<span class="section-label">Index funds{tag ? ` · ${tag}` : ''}</span>
		</div>

		{#if indexFailed}
			<ErrorPanel
				title="Index funds unavailable"
				detail={live.error ?? 'The price feed answered with nothing for these funds.'}
				onretry={() => void live.refresh()}
			/>
		{:else}
			{#each indexRows as row (row.symbol)}
				<button class="fund" onclick={() => open(row.symbol)}>
					<span class="ident">
						<span class="symbol">{row.symbol}</span>
						<span class="sub">{row.index} fund</span>
					</span>
					<span class="spark-cell">
						{#if row.sparkPending}
							<Skeleton width="100%" height="14px" />
						{:else if row.spark}
							<Sparkline spark={row.spark} />
						{:else}
							<span class="none">{NONE}</span>
						{/if}
					</span>
					{#if row.pending}
						<span class="last loading"><Skeleton width="44px" height="9px" /></span>
						<span class="pct loading"><Skeleton width="36px" height="9px" /></span>
					{:else}
						{#key row.tick?.seq}
							<span class="last tick-flash" data-tick={row.tick?.dir}>{numOr(row.px)}</span>
						{/key}
						<span class="pct" data-dir={row.pct === undefined ? undefined : row.pct >= 0 ? 'up' : 'down'}
							>{pctOr(row.pct)}</span
						>
					{/if}
				</button>
			{/each}
			{#if basis}<p class="caption">{basis}</p>{/if}
		{/if}
	</section>

	<!-- ---- The name against its market ---- -->
	<section class="block bordered">
		<div class="head">
			<span class="section-label"
				>{symbol ? `${symbol} against its market` : 'Against its market'}{tag ? ` · ${tag}` : ''}</span
			>
		</div>

		{#if againstFailed}
			<ErrorPanel
				title="No prices to compare"
				detail={live.error ?? 'The price feed answered with nothing.'}
				onretry={() => void live.refresh()}
			/>
		{:else}
			<div class="moves">
				{#each moveRows as row (row.key)}
					<div class="move">
						<span class="ident">
							<span class="symbol">{row.label}</span>
							{#if row.sub}<span class="sub">{row.sub}</span>{/if}
						</span>
						{#if row.pending}
							<span class="track loading"><Skeleton width="100%" height="6px" /></span>
							<span class="pct loading"><Skeleton width="36px" height="9px" /></span>
						{:else if row.note}
							<span class="note">{row.note}</span>
						{:else}
							<span class="track">
								{#if row.pct !== undefined}
									{@const g = barGeometry(row.pct)}
									<span
										class="bar"
										data-dir={row.pct >= 0 ? 'up' : 'down'}
										style:left="{g.left}%"
										style:width="{g.width}%"
									></span>
								{/if}
							</span>
							<span class="pct" data-dir={row.pct === undefined ? undefined : row.pct >= 0 ? 'up' : 'down'}
								>{pctOr(row.pct)}</span
							>
						{/if}
					</div>
				{/each}
			</div>

			{#if sentencePending}
				<p class="sentence loading">
					<Skeleton width="94%" height="13px" />
					<Skeleton width="62%" height="13px" />
				</p>
			{:else}
				<p class="sentence">{sentence}</p>
			{/if}
		{/if}
	</section>

	<!-- ---- Rates ---- -->
	<section class="block bordered">
		{#if ratesFailed}
			<div class="head">
				<span class="section-label">Rates</span>
			</div>
			<ErrorPanel
				title="Rates unavailable"
				detail={macro.error ?? ''}
				onretry={() => macro.load(true)}
			/>
		{:else}
			<!-- The whole block is the way to the macro view, which is where every
			     figure here is drawn in full. -->
			<a class="rates" href="/macro">
				<span class="head">
					<span class="section-label">Rates</span>
					<span class="open-view">Macro <ArrowUpRight size={10} /></span>
				</span>

				<span class="line">
					<span class="k">10-year Treasury</span>
					{#if ratesPending}
						<span class="v loading"><Skeleton width="40px" height="9px" /></span>
					{:else}
						<span class="v">{percent(tenYear)}</span>
					{/if}
				</span>
				<span class="line">
					<span class="k">2-year Treasury</span>
					{#if ratesPending}
						<span class="v loading"><Skeleton width="40px" height="9px" /></span>
					{:else}
						<span class="v">{percent(twoYear)}</span>
					{/if}
				</span>
				<span class="dated">
					{#if ratesPending}
						<Skeleton width="38%" height="8px" />
					{:else}
						{curveDay ? `Par yields, curve of ${curveDay}` : 'No curve published'}
					{/if}
				</span>

				<span class="line">
					<span class="k">Next Fed decision</span>
					{#if ratesPending}
						<span class="v loading"><Skeleton width="76px" height="9px" /></span>
					{:else}
						<span class="v">{next ? monthDay(next.end) : NONE}{countdown ? ` · ${countdown}` : ''}</span>
					{/if}
				</span>
			</a>
		{/if}
	</section>
</aside>

<style>
	.rail {
		width: var(--right-rail-w);
		flex: none;
		border-left: 1px solid var(--ink-rule);
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow-y: auto;
	}

	.block {
		flex: none;
		padding-bottom: 8px;
	}

	.bordered {
		border-top: 1px solid var(--ink-rule-soft);
	}

	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 8px 12px 6px;
	}

	/* ---- Index funds ---- */

	.fund {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 48px 56px 50px;
		gap: 0 6px;
		align-items: center;
		width: 100%;
		padding: 5px 12px;
		text-align: left;
		border-bottom: 1px solid var(--ink-rule-faint);
		transition: background var(--dur-hover) var(--ease);
	}

	.fund:hover {
		background: var(--accent-hover);
	}

	.ident {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}

	.symbol {
		font-size: var(--text-ui);
		font-weight: 600;
		letter-spacing: 0.01em;
	}

	.sub {
		font-size: var(--text-micro);
		color: var(--ink-caption-dim);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.spark-cell {
		height: 22px;
		display: flex;
		align-items: center;
	}

	.none {
		width: 100%;
		text-align: center;
		color: var(--ink-tertiary);
		font-size: var(--text-row);
	}

	.last {
		font-size: var(--text-figure);
		text-align: right;
		white-space: nowrap;
	}

	.pct {
		font-size: var(--text-row);
		text-align: right;
		white-space: nowrap;
	}

	.last.loading,
	.pct.loading {
		display: flex;
		justify-content: flex-end;
		align-items: center;
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
	}

	.caption {
		margin: 0;
		padding: 6px 12px 0;
		font-size: var(--text-caption);
		line-height: 1.4;
		color: var(--ink-caption-dim);
	}

	/* ---- Against its market ---- */

	.moves {
		padding: 0 12px;
	}

	.move {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 96px 50px;
		gap: 0 6px;
		align-items: center;
		padding: 5px 0;
		border-bottom: 1px solid var(--ink-rule-faint);
	}

	/* A sector's name may take a second line rather than be cut short. */
	.move .sub {
		white-space: normal;
	}

	.track {
		position: relative;
		height: 8px;
		border-radius: var(--r-pill);
		background: rgb(var(--ink) / 0.06);
	}

	/* The zero line every bar is drawn from. */
	.track:not(.loading)::after {
		content: '';
		position: absolute;
		left: 50%;
		top: -2px;
		bottom: -2px;
		width: 1px;
		background: var(--ink-border);
	}

	.track.loading {
		background: none;
		display: flex;
		align-items: center;
	}

	.bar {
		position: absolute;
		top: 0;
		bottom: 0;
		border-radius: var(--r-pill);
	}

	.bar[data-dir='up'] {
		background: var(--up);
	}

	.bar[data-dir='down'] {
		background: var(--down);
	}

	.note {
		grid-column: 2 / 4;
		text-align: right;
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}

	/* The product speaking — the one place in the rail that is set in
	   Newsreader, as The read is. */
	.sentence {
		margin: 0;
		padding: 9px 12px 2px;
		font-family: var(--font-display);
		font-size: var(--text-body);
		line-height: 1.3;
		text-wrap: pretty;
	}

	.sentence.loading {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	/* ---- Rates ---- */

	.rates {
		display: block;
		padding-bottom: 2px;
		color: inherit;
		text-decoration: none;
		transition: background var(--dur-hover) var(--ease);
	}

	.rates:hover {
		background: var(--accent-hover);
	}

	.open-view {
		display: flex;
		align-items: center;
		gap: 3px;
		font-size: var(--text-label);
		color: var(--accent);
	}

	.line {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		margin: 0 12px;
		padding: 5px 0;
		border-bottom: 1px solid var(--ink-rule-faint);
		font-size: var(--text-row);
	}

	.k {
		color: var(--ink-tertiary);
	}

	.v {
		color: var(--ink-body);
		white-space: nowrap;
	}

	.v.loading {
		display: flex;
		align-items: center;
	}

	.dated {
		display: block;
		margin: 0 12px;
		padding: 4px 0 6px;
		font-size: var(--text-caption);
		color: var(--ink-caption-dim);
		border-bottom: 1px solid var(--ink-rule-faint);
	}
</style>
