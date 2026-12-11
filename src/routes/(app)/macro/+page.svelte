<script lang="ts">
	import MeetingList from '$lib/macro/MeetingList.svelte';
	import MedianPath from '$lib/macro/MedianPath.svelte';
	import PolicyPanel from '$lib/macro/PolicyPanel.svelte';
	import ReleaseList from '$lib/macro/ReleaseList.svelte';
	import YieldCurve from '$lib/macro/YieldCurve.svelte';
	import { isLocked } from '$lib/data/api';
	import { macroSources } from '$lib/domain/macro';
	import { SAMPLE_MACRO } from '$lib/data/samples';
	import PlusLock from '$lib/plus/PlusLock.svelte';
	import SamplePreview from '$lib/plus/SamplePreview.svelte';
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
	 *
	 * ## Plus
	 *
	 * A reader without `macro` is answered a locked view (`ApiMacroLocked`),
	 * which carries only what the free rail's Rates block reads, and the page
	 * is the lock card with a sample under it (owner, 10 December 2026): the
	 * view below drawn from `data/samples.ts` — a sample year's meetings,
	 * rates, releases and curve, none of them real — inert and labelled.
	 * Nothing here decides who is entitled — the page draws whichever answer
	 * came.
	 */

	const locked = $derived(!!macro.answer && isLocked(macro.answer));
	const view = $derived(locked ? SAMPLE_MACRO : macro.view);
	const pending = $derived(!locked && macro.pending);

	// The page starts the load; no `$derived` below ever triggers a request.
	// `load()` is idempotent and TTL-gated, so this is safe to rerun.
	$effect(() => {
		macro.load();
	});

	const sentence = $derived(
		view?.sentence ?? (pending ? 'Reading the policy calendar…' : 'The policy view is unavailable.')
	);

	const failedAll = $derived(!view && !locked && macro.settled);

	/**
	 * The four sources as one quiet line under the sentence (#241), replacing
	 * the right-aligned uppercase stack. A source that failed is named, in a
	 * brighter ink, rather than hidden.
	 */
	const sources = $derived(macroSources(view?.partial ?? []));
</script>

<!-- One scroller on a phone, header included — see `ViewScroll`. -->
<ViewScroll>
	{#if locked}
		<!-- Locked: the lock card, and the view under it from the sample. -->
		<div class="island lock">
			<PlusLock
				feature="macro"
				question="What is the Fed scheduled to do, and what’s out this week?"
				line="The target range with EFFR and SOFR, every meeting this year and next, the Committee’s own median path, the release calendar with its figures as they land, and the curve the market trades."
			/>
		</div>
		<SamplePreview what="the Macro view" note="illustrative rates and dates" fill>{@render policy()}</SamplePreview>
	{:else}
		{@render policy()}
	{/if}
</ViewScroll>

{#snippet policy()}
	<div class="island head">
		<ViewHeader eyebrow="Macro" {sentence} />
		<!-- The sample names no publisher: its figures are nobody's. -->
		{#if !locked}
			<p class="sources">
				{#each sources as s, i (s.key)}{#if i > 0}{' · '}{/if}<span class:down={!s.ok}>{s.words}</span
					>{/each}
			</p>
		{/if}
	</div>

	{#if failedAll}
		<ErrorPanel
			title="The policy view is unavailable"
			detail={macro.error ?? 'No upstream answered.'}
			onretry={() => macro.load(true)}
		/>
	{:else}
		<div class="workspace">
			<!-- Three islands in a row that wraps (#241); two-up on a phone. -->
			<div class="top">
				<PolicyPanel rates={view?.rates} next={view?.next} sessions={view?.sessions} {pending} />
				<MedianPath
					projections={view?.projections ?? []}
					low={view?.rates?.targetLow}
					high={view?.rates?.targetHigh}
				/>
			</div>

			<div class="middle">
				<MeetingList
					meetings={view?.meetings ?? []}
					today={view?.today ?? ''}
					{pending}
				/>
				<div class="releases">
					<ReleaseList
						releases={view?.releases ?? []}
						today={view?.today ?? ''}
						{pending}
					/>
				</div>
			</div>

			<YieldCurve latest={view?.curve?.latest} comparison={view?.curve?.comparison} />
		</div>
	{/if}
{/snippet}

<style>
	.head {
		flex: none;
	}

	.sources {
		margin: 0;
		padding: 0 16px 14px;
		max-width: 96ch;
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-label);
	}

	/*
	 * A source that failed is named rather than hidden. `--down` is not used —
	 * it is reserved for price direction and a dead upstream is not a price
	 * move — so the mark is the word "unavailable" and a brighter ink.
	 */
	.sources .down {
		color: var(--ink-body);
	}

	/* The islands on the desk (#193), the gap between them where the rules
	   between cells were; 0 below 768, where they stack edge to edge. */
	.workspace {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: var(--island-gap);
		min-height: 0;
		overflow-y: auto;
	}

	/* Target range, Next decision and the median path, each an island and
	   each its own flex basis (in its component); the row wraps. */
	.top {
		flex: none;
		display: flex;
		flex-wrap: wrap;
		gap: var(--island-gap);
	}

	/*
	 * The meetings and the releases side by side from 1180.
	 *
	 * The meeting list sets the row's height — every meeting of the year is
	 * drawn, never clipped (#241) — and the release list takes that height and
	 * scrolls inside it: `contain: size` keeps its long list out of the row's
	 * sizing, and the cell stretches it to the row. The floor keeps it worth
	 * scrolling when a year has few meetings.
	 */
	.middle {
		flex: none;
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr);
		gap: var(--island-gap);
	}

	.releases {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 420px;
		contain: size;
	}

	.releases > :global(.panel) {
		flex: 1;
	}

	/* Locked: the lock card is the view. */
	.lock {
		flex: none;
		padding: 16px;
	}

	@media (max-width: 1179px) {
		/*
		 * Stacked, each panel is exactly as tall as it needs and the workspace
		 * is what scrolls.
		 */
		.middle {
			display: flex;
			flex-direction: column;
		}

		.releases {
			contain: none;
			min-height: 0;
		}
	}

	@media (max-width: 767px) {
		.sources {
			padding: 0 16px 12px;
		}

		/* Target range and Next decision two-up, the median path under them. */
		.top {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		/* The view scrolls as one (`ViewScroll`); this is its content. */
		.workspace {
			flex: 1 0 auto;
			overflow: visible;
		}
	}
</style>
