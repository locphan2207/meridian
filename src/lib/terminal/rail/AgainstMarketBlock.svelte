<script module lang="ts">
	/** Each mount holds its funds under an owner of its own — see `live.hold`. */
	let mounts = 0;
</script>

<script lang="ts">
	import type { SymbolView } from '$lib/data/view';
	import { NONE, pctOr } from '$lib/domain/format';
	import { MARKET, barExtent, contextTag, relativeSentence, sectorOf } from '$lib/domain/relative';
	import { live } from '$lib/state/live.svelte';
	import { tape } from '$lib/state/tape.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/*
	 * The open name against its Select Sector SPDR and SPY, as bars about a
	 * zero line, and the sentence `relativeSentence` makes of the three. One
	 * implementation for the right rail from 1600 and the watchlist rail below
	 * it (#204). Settled from the price poll and the tape's S&P 500
	 * membership; it reads nothing of its own.
	 */

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
	}

	let { symbol, view }: Props = $props();

	const owner = `against-market-${++mounts}`;

	const overview = $derived(tape.overview);
	const tag = $derived(contextTag(overview?.session));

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

	const held = $derived([MARKET, ...(sector && !isFund ? [sector.fund] : [])]);

	/*
	 * The sector fund and SPY on the price poll while the block is mounted —
	 * under 1600 in the watchlist rail, from 1600 in the right rail — and off
	 * when it is not. Rerun when the sector changes; the cleanup lets go of the
	 * old set before the new one is held.
	 */
	$effect(() => {
		live.hold(owner, held);
	});
	$effect(() => () => live.release(owner));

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

	const failed = $derived(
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
</script>

<section class="block island against-market" aria-label="Against its market">
	<div class="head">
		<!-- The block is about the open name, whose symbol heads its first row, so the
		     label does not repeat it; the tag is one unbreakable run, so a narrow rail
		     wraps before "Pre-market", never inside it. -->
		<span class="section-label"
			>Against its market{#if tag}{' '}·{' '}<span class="tag">{tag}</span>{/if}</span
		>
	</div>

	{#if failed}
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

<style>
	.block {
		flex: none;
		padding-bottom: 8px;
		overflow: clip;
	}

	.head {
		display: flex;
		align-items: center;
		padding: 8px 12px 6px;
	}

	.tag {
		white-space: nowrap;
	}

	.moves {
		padding: 0 12px;
	}

	/* The figure's column is wide enough for "−10.71%" at every width, the
	   watchlist rail's 248 as well as the right rail's 300. The name's column
	   is never narrower than its longest word ("Information" under XLK, on
	   the touch type below 1024): the bar's track gives way instead, from
	   96px down to 40. */
	.move {
		display: grid;
		grid-template-columns: minmax(min-content, 1fr) minmax(40px, 96px) 7.5ch;
		gap: 0 6px;
		align-items: center;
		padding: 5px 0;
		border-bottom: 1px solid var(--ink-rule-faint);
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

	/* A sector's name may take a second line rather than be cut short. */
	.sub {
		font-size: var(--text-micro);
		color: var(--ink-caption-dim);
	}

	.pct {
		font-family: var(--font-num);
		font-size: var(--text-row);
		text-align: right;
		white-space: nowrap;
	}

	.pct.loading {
		display: flex;
		justify-content: flex-end;
		align-items: center;
	}

	[data-dir='up'] {
		color: var(--up-text);
	}

	[data-dir='down'] {
		color: var(--down-text);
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
	   Newsreader, as Signal Read is. */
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
</style>
