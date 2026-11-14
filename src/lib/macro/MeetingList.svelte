<script lang="ts">
	import type { ApiFomcMeeting } from '$lib/data/api';
	import { NONE, monthDay } from '$lib/domain/format';
	import { scheduleYears, statusOf } from '$lib/domain/macro';
	import Skeleton from '$lib/ui/Skeleton.svelte';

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
	 * projected path and one that cannot.
	 */
	interface Props {
		meetings: ApiFomcMeeting[];
		today: string;
		pending: boolean;
	}

	let { meetings, today, pending }: Props = $props();

	const years = $derived(scheduleYears(meetings));

	/**
	 * Which year is shown.
	 *
	 * `undefined` until a year is picked, so the derived below can fall back to
	 * the year the *next* meeting is in rather than to a constant — on the 2nd of
	 * January the interesting year is this one, and a chip that had defaulted to
	 * last year's schedule would be showing eight meetings that have all happened.
	 */
	let picked = $state<number | undefined>(undefined);

	const year = $derived(
		picked ?? years.find((y) => y >= Number(today.slice(0, 4))) ?? years[years.length - 1]
	);

	const shown = $derived(meetings.filter((m) => Number(m.start.slice(0, 4)) === year));

	/** Only the years worth offering: this one and anything the Board has published ahead. */
	const chips = $derived(years.filter((y) => y >= Number(today.slice(0, 4))));
</script>

<section class="panel">
	<header>
		<span class="label">FOMC meetings</span>
		<div class="years">
			{#each chips as y (y)}
				<button class:active={y === year} onclick={() => (picked = y)}>{y}</button>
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
				<div class="row" class:past={status === 'past'} class:next={status === 'next'}>
					<span class="month">
						{#if status === 'next'}Next{:else}{monthDay(m.start).slice(0, 3)}{/if}
					</span>
					<span class="days">
						{m.start.slice(8)}{m.end === m.start ? '' : `–${m.end.slice(8)}`}
						{#if m.projections}<span class="star">*</span>{/if}
					</span>
					<span class="detail">
						{#if m.note}
							{m.note}
						{:else if status === 'next'}
							Decision {monthDay(m.end)} · {m.projections
								? 'projections and press conference'
								: 'decision only'}
						{:else if m.projections}
							Projections
						{:else}
							&nbsp;
						{/if}
					</span>
					<span class="minutes">
						{#if m.minutes}
							Minutes {monthDay(m.minutes)}
						{:else if status === 'past'}
							{NONE}
						{:else}
							&nbsp;
						{/if}
					</span>
				</div>
			{/each}
		{/if}
	</div>

	<p class="footnote">
		<span class="star">*</span> carries a Summary of Economic Projections and a press conference.
		Dates are the Federal Reserve's own calendar; the release feed is read for figures only. A meeting
		with no minutes has either not happened or is still inside the three-week embargo.
	</p>
</section>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		min-height: 0;
		border-right: 1px solid var(--ink-rule-faint);
	}

	header {
		flex: none;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 11px 16px 9px;
	}

	.label {
		font-size: var(--text-micro);
		letter-spacing: 0.18em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.years {
		margin-left: auto;
		display: flex;
		gap: 2px;
	}

	/* The target's size at least (#189): 24 on a desk, 44 on touch. */
	.years button {
		min-width: var(--target);
		min-height: var(--target);
		padding: 3px 8px;
		border-radius: var(--r-chip);
		font-size: var(--text-label);
		color: var(--ink-label);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.years button:hover {
		color: var(--ink-body);
	}

	.years button.active {
		background: var(--accent-chip-active);
		color: var(--accent-text);
	}

	.rows {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow-y: auto;
	}

	.row {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 7px 16px;
		border-top: 1px solid var(--ink-rule-faint);
		font-size: var(--text-row);
	}

	/* A meeting that has happened is context, not news: its figures step down
	   to the caption ink, the floor, rather than fading the whole row under
	   it (#187 — at 45% opacity the row measured 2.2–4.0:1). */
	.row.past .month,
	.row.past .days,
	.row.past .detail,
	.row.past .minutes {
		color: var(--ink-caption);
	}

	.row.next {
		padding: 10px 16px;
		border-top: 1px solid rgb(var(--accent-rgb) / 0.3);
		border-bottom: 1px solid rgb(var(--accent-rgb) / 0.3);
		background: var(--accent-hover);
		box-shadow: inset 2px 0 0 var(--accent);
	}

	.month {
		flex: none;
		width: 74px;
		color: var(--ink-tertiary);
	}

	.row.next .month {
		color: var(--accent-text);
		letter-spacing: 0.1em;
		text-transform: uppercase;
	}

	.days {
		flex: none;
		width: 60px;
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	.star {
		color: var(--accent);
	}

	.detail {
		flex: 1;
		min-width: 0;
		color: var(--ink-tertiary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.row.next .detail {
		color: var(--ink-value);
	}

	.minutes {
		flex: none;
		font-size: var(--text-label);
		color: var(--ink-caption);
	}

	.empty {
		margin: 0;
		padding: 18px 16px;
		font-size: var(--text-ui);
		color: var(--ink-tertiary);
	}

	.footnote {
		flex: none;
		margin: 0;
		padding: 9px 16px 11px;
		border-top: 1px solid var(--ink-rule-faint);
		font-size: var(--text-label);
		line-height: 1.5;
		color: var(--ink-caption);
	}

	/*
	 * Stacked, the panel grows and the workspace scrolls.
	 *
	 * `.rows` takes `flex: 1` of a grid row that has a height to give at desk
	 * widths. Below the breakpoint the row is auto-height, so `flex: 1` of
	 * nothing collapses the list to zero and the header sits on the footnote.
	 * Nested scroll areas are the wrong answer on a narrow screen anyway.
	 */
	@media (max-width: 1179px) {
		.panel {
			/* `0 1 auto` lets a flex child shrink below its content; stacked, that
			 * is what put the header on top of the footnote. */
			flex: none;
			border-right: none;
			border-bottom: 1px solid var(--ink-rule-faint);
		}

		.rows {
			flex: none;
			min-height: 0;
			overflow-y: visible;
		}
	}

	/*
	 * The phone: the detail wraps instead of ellipsing, and Minutes goes.
	 *
	 * `.detail` is the row's only flexible cell against 74px of month, 60px of
	 * days and a Minutes date, which left it around 110px — and the row it
	 * mattered on was the next meeting, whose detail is the longest of the lot
	 * and the one line anyone opened the view for. It read `Decision Sep 16 ·`
	 * and stopped.
	 *
	 * Minutes is what leaves. A past meeting's minutes date is the most
	 * reference-like figure on the panel, the footnote already explains why a
	 * meeting may not have one, and it is the only cell here whose absence
	 * costs the reader nothing they came for.
	 *
	 * Wrapping rather than ellipsing is then safe: `.rows` is auto-height at
	 * this width, so a two-line detail grows the row instead of colliding with
	 * anything.
	 */
	@media (max-width: 767px) {
		header,
		.row,
		.footnote,
		.empty {
			padding-left: 12px;
			padding-right: 12px;
		}

		.row {
			align-items: baseline;
		}

		.month {
			width: 62px;
		}

		.days {
			width: 56px;
		}

		.detail {
			overflow: visible;
			white-space: normal;
			text-wrap: pretty;
		}

		.minutes {
			display: none;
		}
	}
</style>
