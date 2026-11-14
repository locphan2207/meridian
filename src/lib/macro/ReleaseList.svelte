<script lang="ts">
	import type { ApiRelease } from '$lib/data/api';
	import { NONE, monthDay } from '$lib/domain/format';
	import { groupReleases, isMarketMoving, releaseTime, sessionsUntil, tierOf } from '$lib/domain/macro';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/**
	 * The scheduled releases, grouped by day.
	 *
	 * ## Why this is filtered by default
	 *
	 * A day of the feed is fifty-odd US rows, of which a dozen are bill auctions
	 * and weekly stock reports. Drawing all of them is a calendar nobody reads,
	 * so the default view is the two tiers that move the tape — the Committee's
	 * own events and the headline prints — and the count of what is hidden is
	 * stated rather than the filtering being silent. `tierOf` is a named function
	 * in `domain/macro.ts` with a test, because which releases matter is an
	 * editorial decision and not a detail of a component.
	 *
	 * ## Three states, per figure and not per panel
	 *
	 * `consensus` is absent for most series — nobody surveys JOLTS — and that is
	 * a permanent em dash rather than a pending one. `actual` is absent until the
	 * release lands and then fills in. Both are the same dash and mean different
	 * things, which is why the column headers say what they are and the panel
	 * does not try to explain each cell. The heads are spelled out and sit above
	 * the list, outside its scroller, so they stay in view while it scrolls and a
	 * reader looking at a figure can see what it is. The middle head says
	 * "Forecast" for the consensus figure: "Consensus" does not fit the phone's
	 * 62px cell at a readable size.
	 *
	 * ## One name, one row
	 *
	 * The feed lists some series twice at one minute under one name — PPI's two
	 * periods, Retail Sales' two — and does not say which row is which. They are
	 * one row here (`groupReleases`), each figure cell holding the readings one
	 * above the other in the feed's order, so a line across the row is one
	 * reading; the footnote says the feed names no period. Nothing is labelled
	 * `m/m` or `y/y`, because nothing upstream says so.
	 */
	interface Props {
		releases: ApiRelease[];
		today: string;
		pending: boolean;
	}

	let { releases, today, pending }: Props = $props();

	let showAll = $state(false);

	/**
	 * The feed stamps New York's clock; the row shows the reader's (owner,
	 * 6 November 2026), with the reader's date under it on the rare row whose
	 * instant is already another day where they are. The row stays under the
	 * release's own date. See `releaseTime`.
	 */
	const tiered = $derived(
		groupReleases(releases).map((r) => ({
			...r,
			tier: tierOf(r.eventName),
			at: releaseTime(r.date, r.time)
		}))
	);
	const shown = $derived(showAll ? tiered : tiered.filter((r) => isMarketMoving(r.tier)));
	const hidden = $derived(tiered.length - tiered.filter((r) => isMarketMoving(r.tier)).length);
	/** Whether any row drawn holds more than one reading — what the footnote has to explain. */
	const repeated = $derived(shown.some((r) => r.readings.length > 1));

	/** Grouped by day, in the order the feed already sorted them. */
	const days = $derived.by(() => {
		const out: { date: string; rows: typeof shown }[] = [];
		for (const r of shown) {
			const last = out[out.length - 1];
			if (last?.date === r.date) last.rows.push(r);
			else out.push({ date: r.date, rows: [r] });
		}
		return out;
	});

	/**
	 * The list opens on today rather than at the top.
	 *
	 * The window reaches three sessions back so a reader can see how the last
	 * prints came in, but chronological order then puts history first and the
	 * next release below the fold — the panel would open on the one part of it
	 * nobody came for. So the scroll position is set on arrival, which is the
	 * same move the Earnings tab makes when it opens its bar strip at the right
	 * hand end.
	 *
	 * It depends on `days.length` and not on `days`: the array is rebuilt
	 * whenever the store answers, and tracking it would yank a reader who had
	 * scrolled back to the reported prints. The count is what changes when the
	 * *set* does.
	 */
	let list = $state<HTMLDivElement | null>(null);
	const dayCount = $derived(days.length);

	$effect(() => {
		void dayCount;
		if (!list) return;
		const first = list.querySelector<HTMLElement>('[data-upcoming="true"]');
		if (!first) return;
		// Measured against the container rather than `scrollIntoView`, which would
		// also scroll the whole workspace to bring this panel into view — and
		// rather than `offsetTop`, which is relative to the nearest *positioned*
		// ancestor and this container is not one.
		list.scrollTop += first.getBoundingClientRect().top - list.getBoundingClientRect().top;
	});

	function when(date: string): string {
		if (date === today) return 'today';
		if (date < today) return 'reported';
		const n = sessionsUntil(today, date);
		return n === 1 ? '1 session out' : `${n} sessions out`;
	}
</script>

<section class="panel island">
	<header>
		<span class="label">Releases</span>
		<div class="filters">
			<button class:active={!showAll} onclick={() => (showAll = false)}>Market-moving</button>
			<button class:active={showAll} onclick={() => (showAll = true)}>All</button>
		</div>
	</header>

	{#if days.length}
		<!-- Outside the scroller, so they stay put; only with rows to label. -->
		<div class="heads" aria-hidden="true">
			<span class="spacer"></span>
			<span class="figure head">Actual</span>
			<span class="figure head">Forecast</span>
			<span class="figure head prev">Previous</span>
		</div>
	{/if}

	<div class="rows" bind:this={list}>
		{#if pending && !releases.length}
			{#each { length: 8 } as _, i (i)}
				<div class="row"><Skeleton height="11px" /></div>
			{/each}
		{:else if !days.length}
			<p class="empty">
				No releases are scheduled in the window the calendar covers — roughly three sessions back
				and a fortnight forward.
			</p>
		{:else}
			{#each days as day (day.date)}
				<!--
					Each day is its own box, and that is what makes the sticky header
					work. As flat siblings every header sticks to `top: 0` and they pile
					up on each other, because a sticky element is only released when its
					*containing block* scrolls away — with no container, that is the whole
					list. Wrapping the day makes its own rows the container, so one header
					pushes the last one out as it arrives.
				-->
				<div class="group" data-upcoming={day.date >= today}>
					<div class="day">
						<span class="date">{monthDay(day.date)}</span>
						<span class="when">{when(day.date)}</span>
					</div>
					{#each day.rows as r, i (`${r.date}-${r.eventName}-${i}`)}
						<div class="row" class:fed={r.tier === 'fed'} class:multi={r.readings.length > 1}>
							<span class="time"
								>{r.at?.time ?? NONE}{#if r.at?.date}<span class="shift">{monthDay(r.at.date)}</span>{/if}</span
							>
							<span class="dot" class:filled={r.tier === 'headline'} class:fed={r.tier === 'fed'}
							></span>
							<span class="name">{r.eventName}</span>
							<span class="figure actual"
								>{#each r.readings as g, k (k)}<span class="reading">{g.actual ?? NONE}</span>{/each}</span
							>
							<span class="figure"
								>{#each r.readings as g, k (k)}<span class="reading">{g.consensus ?? NONE}</span>{/each}</span
							>
							<span class="figure prev"
								>{#each r.readings as g, k (k)}<span class="reading">{g.previous ?? NONE}</span>{/each}</span
							>
						</div>
					{/each}
				</div>
			{/each}
		{/if}
	</div>

	<div class="legend">
		<span class="note">
			{#if !showAll && hidden > 0}
				{hidden} secondary and routine rows hidden — auctions, weekly stock reports and
				regional surveys.
			{:else if !repeated}
				&nbsp;
			{/if}
			{#if repeated}
				<span class="repeated">
					Where a release shows two readings, the feed lists the series twice under one name
					without naming the period of either; they are drawn in the feed’s order.
				</span>
			{/if}
		</span>
	</div>
</section>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}

	header {
		flex: none;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 11px 16px 9px;
	}

	.label {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.filters {
		margin-left: auto;
		display: flex;
		gap: 2px;
	}

	/* The target's size at least (#189): 24 on a desk, 44 on touch. */
	.filters button {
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

	.filters button:hover {
		color: var(--ink-body);
	}

	.filters button.active {
		background: var(--accent-chip-active);
		color: var(--accent-text);
	}

	/*
	 * The column heads. Same padding, gap and 74px cells as a row so each head
	 * sits over its figures, and the same stable scrollbar gutter as `.rows` so a
	 * classic scrollbar cannot push the figures out from under them.
	 */
	.heads {
		flex: none;
		display: flex;
		align-items: baseline;
		gap: 10px;
		padding: 0 16px 6px;
		border-bottom: 1px solid var(--ink-rule-faint);
		overflow: hidden;
		scrollbar-gutter: stable;
	}

	.spacer {
		flex: 1;
	}

	/* The heads are words in sentence case ("Forecast"), not caps, so they keep
	   the UI face over figures set in the measure (#198). */
	.figure.head {
		font-family: var(--font-ui);
		font-size: var(--text-row);
		color: var(--ink-secondary);
	}

	.rows {
		flex: 1;
		scrollbar-gutter: stable;
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow-y: auto;
	}

	.day {
		display: flex;
		align-items: baseline;
		gap: 9px;
		padding: 6px 16px;
		border-top: 1px solid var(--ink-rule-faint);
		border-bottom: 1px solid var(--ink-rule-faint);
		/*
		 * Opaque, not a tint. While it is stuck, whatever is scrolling under it
		 * reads straight through a translucent background — two days' headings
		 * on one line.
		 */
		background: var(--raised);
		position: sticky;
		top: 0;
		z-index: 1;
	}

	.date {
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-secondary);
	}

	.when {
		font-size: var(--text-label);
		color: var(--ink-caption);
	}

	.row {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 16px;
		font-size: var(--text-row);
	}

	.time {
		font-family: var(--font-num);
		flex: none;
		width: 52px;
		color: var(--ink-label);
	}

	/* The reader's date, under a time whose instant is another day for them. */
	.shift {
		font-family: var(--font-num);
		display: block;
		font-size: var(--text-micro);
		color: var(--ink-caption);
	}

	/*
	 * Tier by mark, never by colour. `--up` and `--down` are reserved for price
	 * direction and a CPI beat is not a price move, so a headline print is a
	 * filled dot and a Committee event is a ring in the accent.
	 */
	.dot {
		flex: none;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		border: 1px solid var(--ink-border);
	}

	.dot.filled {
		border-color: var(--accent);
		background: var(--accent);
	}

	.dot.fed {
		border-color: var(--accent);
		border-width: 2px;
	}

	.name {
		flex: 1;
		min-width: 0;
		font-size: var(--text-ui);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.row.fed .name {
		color: var(--accent-text);
	}

	.figure {
		font-family: var(--font-num);
		flex: none;
		width: 74px;
		text-align: right;
		color: var(--ink-tertiary);
	}

	.figure.actual {
		color: var(--ink-body);
	}

	/* One reading a line, so a line across the row is one of the feed's rows. */
	.reading {
		display: block;
	}

	.reading + .reading {
		margin-top: 2px;
	}

	/* The name and time sit on the first reading's line, not between two. */
	.row.multi {
		align-items: baseline;
	}

	.figure.prev {
		color: var(--ink-tertiary);
	}

	.legend {
		flex: none;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 16px 8px;
		border-top: 1px solid var(--ink-rule-faint);
	}

	.note {
		flex: 1;
		font-size: var(--text-label);
		color: var(--ink-caption);
	}

	.repeated {
		display: block;
	}

	.empty {
		margin: 0;
		padding: 18px 16px;
		font-size: var(--text-ui);
		line-height: 1.5;
		color: var(--ink-tertiary);
		max-width: 60ch;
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
		}

		.rows {
			flex: none;
			min-height: 0;
			overflow-y: visible;
		}

		/* Nothing scrolls here, so there is no gutter for the heads to match. */
		.heads {
			scrollbar-gutter: auto;
		}
	}

	/*
	 * The phone: the release keeps its name, and Previous goes.
	 *
	 * `.name` is the only flexible cell in a row of fixed ones — 52px of time,
	 * a dot, and three 74px figures — so on a 390px screen it was what absorbed
	 * the shortfall, down to 28px of visible width. `Nonfarm Payrolls` and
	 * `CPI m/m` were both an ellipsis, and the calendar became six columns of
	 * numbers against nothing that said what they measured.
	 *
	 * Something had to leave, and Previous is it: the row's question is what
	 * printed against what was expected, and last month's figure is the one of
	 * the three a reader is not comparing right now. The heads row drops its head
	 * in the same breath, so no column on screen is unlabelled — the failure
	 * this whole panel exists to avoid.
	 *
	 * And the name takes a second line when it needs one. With the phone's
	 * lifted type the cell is ~160px at 390 and ~130 at 360, and "Fed Interest
	 * Rate Decision" — the one row anyone comes to this calendar for — was an
	 * ellipsis at both, with "FOMC Press Conference" and "Core Durable Goods
	 * Orders" beside it. Nothing else can leave: Actual and Consensus are the
	 * comparison and the time is when it lands. So the row is a record, not a
	 * strip, and grows a line. Baseline alignment keeps the time and the
	 * figures on the name's first line, and sits the dot on it too.
	 */
	@media (max-width: 767px) {
		header,
		.day,
		.row,
		.heads,
		.legend,
		.empty {
			padding-left: 12px;
			padding-right: 12px;
		}

		.row {
			gap: 8px;
			align-items: baseline;
		}

		.heads {
			gap: 8px;
		}

		.name {
			overflow: visible;
			white-space: normal;
		}

		.time {
			width: 42px;
		}

		.figure {
			width: 62px;
		}

		.figure.prev {
			display: none;
		}
	}
</style>
