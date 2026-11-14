<script lang="ts">
	import MeetingList from '$lib/macro/MeetingList.svelte';
	import MedianPath from '$lib/macro/MedianPath.svelte';
	import PolicyPanel from '$lib/macro/PolicyPanel.svelte';
	import ReleaseList from '$lib/macro/ReleaseList.svelte';
	import YieldCurve from '$lib/macro/YieldCurve.svelte';
	import { macro } from '$lib/state/macro.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import ViewHeader from '$lib/ui/ViewHeader.svelte';
	import ViewScroll from '$lib/ui/ViewScroll.svelte';

	/**
	 * The policy view — a fourth workspace, after the market map.
	 *
	 * The page composes and derives; the five components render. Same division
	 * the map page keeps, and for the same reason: everything below is `$derived`
	 * from one store, so a resize and a fresh read take the same path.
	 *
	 * ## Why this is a view and not a panel in the drawer
	 *
	 * Nothing here is about a symbol. It is the set of facts every symbol in the
	 * terminal is priced off, and hanging it under one ticker would be the mistake
	 * the simulated dataset made when it gave every name its own fear & greed
	 * score. The watchlist rail stays beside it, as it does on the map and the
	 * screener.
	 *
	 * ## Four upstreams, four independent failures
	 *
	 * `partial` names the reads that failed. A dead release feed leaves the
	 * schedule, the target range and the curve current, so the error is scoped to
	 * the block that lost its source — `ErrorPanel` is a component here rather
	 * than a route-level `+error.svelte` precisely so one bad upstream cannot
	 * take the view down.
	 */

	const view = $derived(macro.view);
	const pending = $derived(macro.pending);

	// The page starts the load; no `$derived` below ever triggers a request.
	// `load()` is idempotent and TTL-gated, so this is safe to rerun.
	$effect(() => {
		macro.load();
	});

	const sentence = $derived(
		view?.sentence ?? (pending ? 'Reading the policy calendar…' : 'The policy view is unavailable.')
	);

	/** Midpoint of the target range — what the median path is drawn against. */
	const midpoint = $derived(
		view?.rates?.targetLow !== undefined && view?.rates?.targetHigh !== undefined
			? (view.rates.targetLow + view.rates.targetHigh) / 2
			: undefined
	);

	const failedAll = $derived(!view && macro.settled);

	/** Which sources answered, for the header's provenance note. */
	const sources = $derived([
		{ label: 'Schedule', name: 'federalreserve.gov', ok: !view?.partial.includes('fed/fomc-calendar') },
		{ label: 'Rates', name: 'NY Fed', ok: !view?.partial.includes('nyfed/rates') },
		{ label: 'Releases', name: 'Nasdaq', ok: !view?.partial.includes('nasdaq/economic') },
		{ label: 'Curve', name: 'Treasury', ok: !view?.partial.includes('treasury/yield-curve') }
	]);
</script>

<!-- One scroller on a phone, header included — see `ViewScroll`. -->
<ViewScroll>
	<div class="island head">
	<ViewHeader eyebrow="Macro" {sentence}>
		{#snippet action()}
			<ul class="sources">
				{#each sources as s (s.label)}
					<li class:down={!s.ok}>
						<span class="label">{`${s.label} · `}</span>{s.ok ? s.name : 'unavailable'}
					</li>
				{/each}
			</ul>
		{/snippet}
	</ViewHeader>
	</div>

	{#if failedAll}
		<ErrorPanel
			title="The policy view is unavailable"
			detail={macro.error ?? 'No upstream answered.'}
			onretry={() => macro.load(true)}
		/>
	{:else}
		<div class="workspace">
			<div class="top">
				<PolicyPanel rates={view?.rates} next={view?.next} sessions={view?.sessions} {pending} />
				<MedianPath projections={view?.projections ?? []} {midpoint} />
			</div>

			<div class="middle">
				<MeetingList
					meetings={view?.meetings ?? []}
					today={view?.today ?? ''}
					{pending}
				/>
				<ReleaseList
					releases={view?.releases ?? []}
					today={view?.today ?? ''}
					{pending}
				/>
			</div>

			<YieldCurve latest={view?.curve?.latest} comparison={view?.curve?.comparison} />
		</div>
	{/if}
</ViewScroll>

<style>
	.head {
		flex: none;
	}

	/* Five islands on the desk (#193), the gap between them where the rules
	   between cells were; 0 below 768, where they stack edge to edge. */
	.workspace {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: var(--island-gap);
		min-height: 0;
		overflow-y: auto;
	}

	.top {
		flex: none;
		display: grid;
		grid-template-columns: minmax(0, 536px) minmax(0, 1fr);
		gap: var(--island-gap);
	}

	.middle {
		flex: 1;
		display: grid;
		grid-template-columns: minmax(0, 452px) minmax(0, 1fr);
		gap: var(--island-gap);
		/* Enough that the two lists are worth scrolling inside rather than being
		 * three rows tall on a short window. */
		min-height: 340px;
	}

	.sources {
		flex: none;
		margin: 0;
		padding: 0;
		list-style: none;
		text-align: right;
	}

	.sources li {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		line-height: 1.6;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-caption);
	}

	/*
	 * A source that failed is named rather than hidden. `--down` is not used —
	 * it is reserved for price direction and a dead upstream is not a price
	 * move — so the mark is the word "unavailable" and a brighter ink.
	 */
	.sources li.down {
		color: var(--ink-secondary);
	}

	/*
	 * Below 1180 the two-column rows stack. The meeting list and the release
	 * calendar are both full-width readable, and side by side at that width they
	 * are two columns of ellipsis.
	 */
	/*
	 * The phone: the provenance note stops being a right-hand column.
	 *
	 * `ViewHeader` stacks its action under the sentence below 768, and four
	 * right-aligned `Label · source` lines under a four-line serif sentence put
	 * the whole header at 227px — a quarter of the screen, permanently, above a
	 * view that has a rate decision to show. It is a footnote about where the
	 * figures came from, so it reads as one: one wrapped row, left-aligned with
	 * everything above it, separated by the middle dots the list already uses.
	 *
	 * Still named rather than hidden. Which of the four upstreams answered is
	 * the difference between a figure that is stale and a figure that is
	 * missing, and that is not a desk-width luxury.
	 */
	@media (max-width: 767px) {
		.sources {
			/*
			 * `flex: none` above is what makes it an unshrinkable right-hand
			 * column at desk width, and it has to go here or the row lays itself
			 * out at its content width — 527px of sources against a 390px
			 * screen — and wraps nothing, because there is nothing to wrap
			 * against. `100%` puts it on its own line under the sentence, which
			 * is where `ViewHeader` already sends the action at this width.
			 */
			flex: 1 1 100%;
			min-width: 0;
			display: flex;
			flex-wrap: wrap;
			column-gap: 10px;
			text-align: left;
		}

		.sources li:not(:last-child)::after {
			content: ' ·';
			color: var(--ink-rule);
		}

		/*
		 * And one line rather than two (owner, 6 November 2026): the
		 * smallest step, and a source that answered is named by its source
		 * alone — "federalreserve.gov · NY Fed · Nasdaq · Treasury" says which
		 * upstream is which without the four labels. A source that failed
		 * keeps its label, because "unavailable" alone would not say what is
		 * missing.
		 */
		.sources li {
			font-size: var(--text-tag);
			line-height: 1.4;
		}

		.sources li:not(.down) .label {
			display: none;
		}

		/* The view scrolls as one (`ViewScroll`); this is its content. */
		.workspace {
			flex: 1 0 auto;
			overflow: visible;
		}
	}

	@media (max-width: 1179px) {
		.top {
			grid-template-columns: minmax(0, 1fr);
		}

		/*
		 * A flex column, not a one-column grid.
		 *
		 * As a grid it kept `flex: 1` and `min-height: 340px`, so its two rows
		 * were sized from the *container* and the panels' content overflowed and
		 * drew on top of each other. Stacked, each panel should be exactly as
		 * tall as it needs and the workspace should be what scrolls.
		 */
		.middle {
			display: flex;
			flex-direction: column;
			flex: none;
			min-height: 0;
		}
	}
</style>
