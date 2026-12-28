<script lang="ts">
	import type { ApiFomcMeeting } from '$lib/data/api';
	import { NONE, monthDay } from '$lib/domain/format';
	import { macroDayNumbers, macroMonthShort, meetingDetail } from '$lib/domain/macro';
	import { nextMeeting, offeredYears, openingYear, statusOf } from '$lib/domain/macro';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import Diamond from './Diamond.svelte';

	/**
	 * The FOMC calendar, a year at a time.
	 *
	 * **These dates are the Federal Reserve's own and never the release feed's.**
	 * Nasdaq's economic calendar carries its own `Fed Interest Rate Decision` row,
	 * and the feed's `date=` answers for the day before — it read as September
	 * 2026's decision on the 17th against the Board's 15th–16th until the source
	 * corrected it. The Board is the Federal Reserve saying when it meets, so the
	 * two upstreams keep their jobs: the Board says when, the feed says what.
	 *
	 * The asterisk the Board marks some meetings with is parsed rather than
	 * stripped, because it is the difference between a meeting that can move the
	 * projected path and one that cannot. It is drawn as a diamond and the word
	 * "Projections" (#241), and the footnote's first paragraph is the legend.
	 *
	 * **Every row of the year is visible.** The island grows with its rows
	 * rather than scrolling inside a fixed height; at 1440×900 the October row
	 * was half cut and the next meeting below the cut, the one row the view is
	 * opened for. The workspace scrolls instead.
	 */
	interface Props {
		meetings: ApiFomcMeeting[];
		today: string;
		pending: boolean;
		/** A Plus screenshot's example meetings, which are no publisher's: the source line is left out. */
		sample?: boolean;
	}

	let { meetings, today, pending, sample = false }: Props = $props();

	/**
	 * Which year is shown.
	 *
	 * `undefined` until a year is picked, so the list opens on the year the
	 * *next* meeting is in (`openingYear`) rather than on a constant or on
	 * today's year — on the 10th of December, after the year's last decision,
	 * today's year is eight meetings that have all happened and January's is
	 * the row a reader came for.
	 */
	let picked = $state<number | undefined>(undefined);

	const year = $derived(picked ?? openingYear(meetings, today));

	const shown = $derived(meetings.filter((m) => Number(m.start.slice(0, 4)) === year));

	/** Only the years worth offering: this one and anything the Board has published ahead. */
	const chips = $derived(offeredYears(meetings, today));

	/** No meeting ahead on a calendar that did load: said, never left to an unmarked list. */
	const runOut = $derived(meetings.length > 0 && !nextMeeting(meetings, today));
</script>

<section class="panel island" aria-labelledby="macro-meetings">
	<header>
		<h2 class="heading" id="macro-meetings">FOMC meetings</h2>
		<div class="years" role="group" aria-label="Year">
			{#each chips as y (y)}
				<button class:active={y === year} aria-pressed={y === year} onclick={() => (picked = y)}
					>{y}</button
				>
			{/each}
		</div>
	</header>

	<div class="rows">
		{#if pending && !meetings.length}
			{#each { length: 8 } as _, i (i)}
				<div class="row"><Skeleton height="11px" /></div>
			{/each}
		{:else if !shown.length}
			<p class="empty">The published calendar is unavailable.</p>
		{:else}
			{#each shown as m (m.end)}
				{@const status = statusOf(m, today, meetings)}
				{@const detail = meetingDetail(m, status)}
				<div class="row" class:past={status === 'past'} class:next={status === 'next'}>
					<span class="month">{macroMonthShort(m.start)}</span>
					<span class="days">{macroDayNumbers(m.start, m.end)}</span>
					<span class="detail">
						{#if status === 'next'}
							<span class="next-tag">Next</span>
						{/if}
						{#if !m.note && m.projections}
							<Diamond tone={status === 'next' ? 'ink' : 'muted'} />
						{/if}
						{#if detail}
							<span>{detail}</span>
						{/if}
					</span>
					<span class="minutes">
						{#if m.minutes}
							Minutes {monthDay(m.minutes)}
						{:else if status === 'past'}
							{NONE}
						{/if}
					</span>
				</div>
			{/each}
			{#if runOut}
				<p class="empty">No further meeting is on the Board's published calendar.</p>
			{/if}
		{/if}
	</div>

	<!-- The same three points, one paragraph each (#241); the first is the
	     diamond's legend, so the mark stands where the asterisk did. -->
	<div class="footnote">
		<p class="legend">
			<Diamond label="A meeting marked with a diamond" />
			<span>carries a Summary of Economic Projections and a press conference.</span>
		</p>
		{#if !sample}
			<p>Dates are the Federal Reserve's own calendar; the release feed is read for figures only.</p>
		{/if}
		<p>A meeting with no minutes has either not happened or is still inside the three-week embargo.</p>
	</div>
</section>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		min-width: 0;
		padding: 14px 10px 16px;
	}

	header {
		flex: none;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 0 10px 8px;
	}

	.heading {
		margin: 0;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	/* A segmented control, as the board draws it (#241): a raised track, the
	   chosen year an ink wash. The target's size at least (#189): 24 on a
	   desk, 44 on touch. */
	.years {
		margin-left: auto;
		display: flex;
		gap: 2px;
		padding: 2px;
		border-radius: var(--r-field);
		background: var(--raised);
		box-shadow: var(--island-ring);
	}

	.years button {
		min-width: var(--target);
		min-height: max(var(--target), 28px);
		padding: 0 12px;
		border-radius: var(--r-control);
		font-size: var(--text-caption);
		color: var(--ink-secondary);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.years button:hover {
		color: var(--ink-body);
	}

	.years button.active {
		background: var(--ink-hover);
		color: var(--ink-body);
		font-weight: 500;
	}

	.rows {
		display: flex;
		flex-direction: column;
	}

	.row {
		display: grid;
		grid-template-columns: 44px 64px minmax(0, 1fr) auto;
		align-items: center;
		gap: 0 12px;
		min-height: 40px;
		padding: 0 12px;
		border-radius: var(--r-field);
		font-size: var(--text-row);
	}

	/* A meeting that has happened is context, not news: its figures step down
	   to the caption ink, the floor (#187). */
	.row.past .month,
	.row.past .days,
	.row.past .detail,
	.row.past .minutes {
		color: var(--ink-label);
	}

	/* The next meeting stands out by ink, not cyan: a neutral wash and the
	   body ink at weight 500, as Ownership's open-market rows do. Cyan marks
	   what can be pressed and this row cannot (#241, 25 November 2026). */
	.row.next {
		padding: 8px 12px;
		background: var(--ink-hover);
		font-weight: 500;
	}

	.month {
		color: var(--ink-secondary);
	}

	.row.next .month {
		font-weight: 600;
		color: var(--ink-body);
	}

	.days {
		font-family: var(--font-num);
		color: var(--ink-body);
	}

	.detail {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		color: var(--ink-secondary);
	}

	.row.next .detail {
		color: var(--ink-body);
	}

	.next-tag {
		flex: none;
		padding: 1px 6px;
		border-radius: var(--r-tag);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--ink-line);
		font-family: var(--font-num);
		font-size: var(--text-label);
		font-weight: 500;
		color: var(--ink-body);
		line-height: 1.4;
	}

	.minutes {
		font-size: var(--text-caption);
		color: var(--ink-label);
		white-space: nowrap;
	}

	.empty {
		margin: 0;
		padding: 18px 12px;
		font-size: var(--text-ui);
		color: var(--ink-secondary);
	}

	.footnote {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin: 12px 12px 0;
		padding-top: 12px;
		border-top: 1px solid var(--ink-line-faint);
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	.footnote p {
		margin: 0;
		max-width: 64ch;
		text-wrap: pretty;
	}

	.legend {
		display: flex;
		gap: 8px;
	}

	.legend :global(.diamond) {
		margin-top: 0.45em;
	}

	/*
	 * The phone: 48px rows (#241), and the detail wraps rather than ellipsing —
	 * the next meeting's detail is the longest on the panel and the one line
	 * anyone opened the view for. Minutes stays: at 390 the row has room for
	 * "Projections" and a minutes date side by side.
	 */
	@media (max-width: 767px) {
		.panel {
			padding: 14px 8px 16px;
		}

		header {
			padding: 0 8px 8px;
		}

		.years button {
			padding: 0 14px;
		}

		.row {
			grid-template-columns: 40px 58px minmax(0, 1fr) auto;
			gap: 0 10px;
			min-height: 48px;
			padding: 0 8px;
		}

		.row.next {
			padding: 8px;
		}

		/* The mark keeps to the first line of a detail that wraps. */
		.detail {
			align-items: flex-start;
			text-wrap: pretty;
		}

		.detail :global(.diamond) {
			margin-top: 0.4em;
		}

		.footnote {
			margin: 12px 8px 0;
		}
	}
</style>
