<script lang="ts">
	import type { SymbolView } from '$lib/data/view';
	import { performance as performanceOf, statistics, type QuoteView, type Tile } from '$lib/domain/quote';
	import { easternDate } from '$lib/domain/extendedBasis';
	import { nextReportLine } from '$lib/domain/nextReport';
	import { company, type CompanyRecord } from '$lib/state/company.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import PerformanceCard from './PerformanceCard.svelte';
	import ProfileBlock from './ProfileBlock.svelte';
	import StatGrid from './StatGrid.svelte';

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
		record: CompanyRecord;
		quote: QuoteView;
	}

	let { symbol, view, record, quote }: Props = $props();

	/*
	 * Three cards (#197): the profile, wider, with performance beside it from
	 * 1024 and under it below; then the key statistics as tiles.
	 *
	 * The figures are built in `domain/quote.ts`, the bars' scale and the
	 * 52-week distances in `domain/overview.ts`. They were assembled here once,
	 * and the assembly is what made them wrong: the performance block scaled the
	 * day's move by four constants and called the results trailing returns.
	 *
	 * No figure appears twice on this tab. Nor does the tab repeat another one:
	 * put/call and short interest are Signals → Positioning's, the next
	 * report date is the Earnings tab's and the header strip's — save on a
	 * phone, where the strip is not drawn and the date is the line atop the
	 * session stats (#209), the strip's own cell restated. The Range block
	 * that sat beside Performance is the 52-week tiles' distances now.
	 */
	const stats = $derived(statistics(view));

	/* The next scheduled report, as one line atop the phone's session stats
	   (#209); no row when none is scheduled. The header strip carries its
	   date from 768 up, where this section is not drawn. */
	const report = $derived(nextReportLine(record.company?.earnings, easternDate(new Date())));
	const performance = $derived(performanceOf(view));

	/*
	 * `settled` rather than "is `company` undefined": it is set once the
	 * request comes back *whatever it returned*, which is exactly the moment
	 * an em dash stops being a lie and starts being the answer.
	 */
	const pending = $derived(!record.settled);

	/* The whole record failed: no figure in either card can be drawn, so each
	   says so in its own panel, with a retry. The profile has its own store
	   and its own error, and the Today row is the price snapshot's. */
	const failed = $derived(record.settled && !record.company && !!record.error);

	/*
	 * One read failed: the tiles and rows it answers for say "Unavailable",
	 * and this line names the read, as the profile's Sources line names a
	 * source that did not answer. Only the reads behind a figure this tab
	 * draws: the targets and the chain are Signals'.
	 */
	const READ: Record<string, string> = {
		quote: 'Nasdaq’s quote',
		summary: 'Nasdaq’s summary',
		screener: 'Nasdaq’s screener feed',
		valuation: 'Nasdaq’s valuation figures',
		history: 'the daily history',
		benchmark: 'the S&P 500’s history'
	};
	const unanswered = $derived(
		Object.keys(READ).filter((r) => record.company?.partial.includes(r))
	);
	const why = $derived(
		unanswered.length ? `${sentence(unanswered.map((r) => READ[r]))} did not answer` : undefined
	);
	const tiles = $derived(stats.map((t: Tile) => ({ ...t, why: t.failed ? why : undefined })));
	const anyFailed = $derived(
		stats.some((t) => t.failed) ||
			performance.horizons.some((r) => r.failed) ||
			performance.relative.failed
	);

	function sentence(parts: string[]): string {
		const s = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
		return s.charAt(0).toUpperCase() + s.slice(1);
	}
</script>

<div class="overview">
	<div class="top">
		<!-- What the company is, beside how it has traded. Its own store and its
		     own error: the profile's upstreams failing leaves the figures alone. -->
		<article class="card profile">
			<ProfileBlock {symbol} fallbackName={record.company?.name} />
		</article>

		<article class="card performance">
			{#if failed}
				<h2 class="title">Performance</h2>
				<ErrorPanel
					title="Performance is unavailable"
					detail={record.error ?? ''}
					onretry={() => company.load(symbol)}
				/>
			{:else}
				<PerformanceCard {performance} {pending} pricePending={quote.pricePending} {why} />
			{/if}
		</article>
	</div>

	<!-- Phone only. Below 768 the header hides its stat strip, and these are
	     the strip's own cells, so the day's range has a home at every width
	     without being formatted twice. They come from the price snapshot
	     rather than the company record, so they wait on that. -->
	<section class="session" aria-labelledby="overview-session">
		{#if report}
			<p class="report">{report}</p>
		{/if}
		<h2 class="title" id="overview-session">Session</h2>
		<StatGrid label="Session" cells={quote.session} pending={quote.pricePending} />
	</section>

	<section class="stats" aria-labelledby="overview-stats">
		<h2 class="title" id="overview-stats">Key statistics</h2>
		{#if failed}
			<div class="card">
				<ErrorPanel
					title="Key statistics are unavailable"
					detail={record.error ?? ''}
					onretry={() => company.load(symbol)}
				/>
			</div>
		{:else}
			<StatGrid label="Key statistics" cells={tiles} {pending} />
			{#if !pending && anyFailed && why}
				<p class="unanswered">
					{why}; the figures {unanswered.length > 1 ? 'they answer' : 'it answers'} for are marked unavailable.
				</p>
			{/if}
		{/if}
	</section>
</div>

<style>
	/* The tab's one scroller: the cards and the tiles scroll together. */
	.overview {
		flex: 1;
		min-height: 0;
		overflow: auto;
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 16px;
	}

	/* The profile beside performance from 1024, at the board's 3 : 2; one
	   column under 1024, the profile first. */
	.top {
		display: grid;
		grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
		align-items: start;
		gap: 12px;
	}

	/* A card inside the drawer's island (#193): raised, rounded, no outline. */
	.card {
		min-width: 0;
		border-radius: var(--r-tile);
		background: var(--raised);
	}

	.performance {
		padding: 18px 20px;
	}

	.title {
		margin: 0;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	.performance > .title {
		margin-bottom: 12px;
	}

	.session,
	.stats {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}

	.session > .title,
	.stats > .title {
		margin: 6px 4px 0;
	}

	.report {
		margin: 0;
		padding: 12px 14px;
		border-radius: var(--r-tile);
		background: var(--raised);
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	.unanswered {
		margin: 0 4px;
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	/* At 768 and up the header's strip shows these figures. */
	.session {
		display: none;
	}

	@media (max-width: 1023px) {
		.top {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	/* Edge to edge below 768, as the island is: the cards keep their surface
	   and radius, the tab keeps a phone's gutter. */
	@media (max-width: 767px) {
		.session {
			display: flex;
		}
	}
</style>
