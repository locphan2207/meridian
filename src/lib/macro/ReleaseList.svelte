<script lang="ts">
	import type { ApiRelease } from '$lib/data/api';
	import { NONE, monthDay } from '$lib/domain/format';
	import {
		groupReleases,
		isMarketMoving,
		releaseMark,
		releaseSurprise,
		releaseTime,
		sessionsUntil,
		tierOf
	} from '$lib/domain/macro';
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
	 *
	 * ## Marks, and the phone's two lines (#241)
	 *
	 * A release that prints a figure has a filled ink dot; a speech — the
	 * Committee talking, with no figure on the row — a hollow grey dot and the
	 * secondary ink (`releaseMark`). The speech rows used to be set in the
	 * accent text colour, and they are not links. At 390 the row is two lines:
	 * the name and the actual on the first, the time, forecast and previous on
	 * the second, each labelled in place of the heads, so nothing scrolls
	 * sideways and no column leaves.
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
		groupReleases(releases).map((r) => {
			const readings = r.readings.map((g) => ({
				...g,
				surprise: releaseSurprise(g.actual, g.consensus)
			}));
			return {
				...r,
				readings,
				hasSurprise: readings.some((g) => g.surprise !== undefined),
				tier: tierOf(r.eventName),
				mark: releaseMark(r.eventName),
				at: releaseTime(r.date, r.time)
			};
		})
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

<section class="panel island" aria-labelledby="macro-releases">
	<header>
		<h2 class="heading" id="macro-releases">Releases</h2>
		<div class="filters" role="group" aria-label="Which releases">
			<button class:active={!showAll} aria-pressed={!showAll} onclick={() => (showAll = false)}
				>Market-moving</button
			>
			<button class:active={showAll} aria-pressed={showAll} onclick={() => (showAll = true)}>All</button>
		</div>
	</header>

	{#if days.length}
		<!-- Outside the scroller, so they stay put; only with rows to label. -->
		<div class="heads" aria-hidden="true">
			<span class="head actual">Actual</span>
			<span class="head forecast">Forecast</span>
			<span class="head prev">Previous</span>
			<span class="head surprise">Surprise</span>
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
						<h3 class="date">{monthDay(day.date)}</h3>
						<span class="when">{when(day.date)}</span>
					</div>
					{#each day.rows as r, i (`${r.date}-${r.eventName}-${i}`)}
						<div class="row" class:speech={r.mark === 'speech'} class:multi={r.readings.length > 1}>
							<span class="time"
								>{r.at?.time ?? NONE}{#if r.at?.date}<span class="shift">{monthDay(r.at.date)}</span>{/if}</span
							>
							<span class="name">
								<span class="dot {r.mark}"></span>
								<span class="text">{r.eventName}</span>
							</span>
							<span class="figure actual"
								>{#each r.readings as g, k (k)}<span class="reading" class:none={g.actual === undefined}
										>{g.actual ?? NONE}</span
									>{/each}</span
							>
							<span class="figure forecast"
								><span class="tag">forecast</span>{#each r.readings as g, k (k)}<span class="reading"
										>{g.consensus ?? NONE}</span
									>{/each}</span
							>
							<span class="figure prev"
								><span class="tag">previous</span>{#each r.readings as g, k (k)}<span class="reading"
										>{g.previous ?? NONE}</span
									>{/each}</span
							>
							<span class="figure surprise" class:absent={!r.hasSurprise}
								><span class="tag">surprise</span>{#each r.readings as g, k (k)}<span
									class="reading"
									class:none={!g.surprise}
									>{#if g.surprise}<span
											class="delta"
											class:delta-badge={g.surprise.kind !== 'inline'}
											class:delta-inline={g.surprise.kind === 'inline'}
											data-surprise={g.surprise.kind}>{g.surprise.label}</span
										>{:else}{NONE}{/if}</span
								>{/each}</span
							>
						</div>
					{/each}
				</div>
			{/each}
		{/if}
	</div>

	<!-- Each sentence its own paragraph (#241), both word for word. -->
	{#if (!showAll && hidden > 0) || repeated}
	<div class="footnote">
		{#if !showAll && hidden > 0}
			<p>
				{hidden} secondary and routine rows hidden — auctions, weekly stock reports and regional surveys.
			</p>
		{/if}
		{#if repeated}
			<p>
				Where a release shows two readings, the feed lists the series twice under one name without
				naming the period of either; they are drawn in the feed’s order.
			</p>
		{/if}
	</div>
	{/if}
</section>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		padding: 14px 10px 16px;
	}

	header {
		flex: none;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 0 10px;
	}

	.heading {
		margin: 0;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	/* A segmented control, as the board draws it (#241): a raised track, the
	   chosen filter an ink wash. The target's size at least (#189). */
	.filters {
		margin-left: auto;
		display: flex;
		gap: 2px;
		padding: 2px;
		border-radius: var(--r-field);
		background: var(--raised);
		box-shadow: var(--island-ring);
	}

	.filters button {
		min-width: var(--target);
		min-height: max(var(--target), 28px);
		padding: 0 12px;
		border-radius: var(--r-control);
		font-size: var(--text-caption);
		color: var(--ink-secondary);
		white-space: nowrap;
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.filters button:hover {
		color: var(--ink-body);
	}

	.filters button.active {
		background: var(--ink-hover);
		color: var(--ink-body);
		font-weight: 500;
	}

	/*
	 * One grid for the heads and every row: time, name, then three figure
	 * columns plus the neutral Actual-vs-Forecast surprise delta (#241, #493).
	 * The heads share the rows' stable scrollbar gutter so a classic scrollbar
	 * cannot push the figures out from under them.
	 */
	.heads,
	.row {
		display: grid;
		grid-template-columns: 52px minmax(0, 1fr) repeat(3, 68px) 84px;
		gap: 0 10px;
		padding: 0 12px;
	}

	.heads {
		flex: none;
		padding-top: 12px;
		padding-bottom: 6px;
		scrollbar-gutter: stable;
		overflow: hidden;
	}

	/* Words in sentence case ("Forecast"), so they keep the UI face over
	   figures set in the measure (#198). */
	.head {
		font-size: var(--text-caption);
		color: var(--ink-label);
		text-align: right;
	}

	.head.actual {
		grid-column: 3;
	}

	.rows {
		flex: 1;
		scrollbar-gutter: stable;
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow-y: auto;
		padding-bottom: 12px;
		scroll-padding-bottom: 12px;
	}

	.day {
		display: flex;
		align-items: baseline;
		gap: 10px;
		padding: 14px 12px 6px;
		/*
		 * Opaque, not a tint. While it is stuck, whatever is scrolling under it
		 * reads straight through a translucent background — two days' headings
		 * on one line.
		 */
		background: var(--panel);
		position: sticky;
		top: 0;
		z-index: 1;
	}

	.date {
		margin: 0;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	.when {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.row {
		align-items: center;
		min-height: 36px;
		padding-top: 4px;
		padding-bottom: 4px;
		border-top: 1px solid var(--ink-line-faint);
		font-size: var(--text-row);
	}

	.time {
		font-family: var(--font-num);
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	/* The reader's date, under a time whose instant is another day for them. */
	.shift {
		display: block;
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	.name {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		font-size: var(--text-ui);
	}

	.text {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.row.speech .name {
		color: var(--ink-secondary);
	}

	/*
	 * Marked by what it publishes, never by the colour of its name: `--up`
	 * and `--down` are price direction and a CPI beat is not a price move.
	 */
	.dot {
		flex: none;
		width: 7px;
		height: 7px;
		border-radius: 50%;
	}

	.dot.figures {
		background: var(--ink-body);
	}

	.dot.speech {
		border: 1.4px solid var(--ink-mark-faint);
	}

	.dot.quiet {
		background: var(--ink-mark-faint);
	}

	.figure {
		font-family: var(--font-num);
		text-align: right;
		color: var(--ink-secondary);
	}

	.figure.actual .reading {
		font-weight: 500;
		color: var(--ink-body);
	}

	.figure.actual .reading.none,
	.figure.surprise .reading.none {
		font-weight: 400;
		color: var(--ink-label);
	}

	/*
	 * Neutral surprise indicators (#493): never `--up`/`--down` green or red —
	 * a hotter CPI or payrolls print is neither inherently up nor down for
	 * equities. Non-zero surprises sit in a restrained `--raised` badge edged
	 * in `--ink-line`; exact matches read quietly as `In line`.
	 */
	.delta {
		display: inline-flex;
		align-items: center;
		font-family: var(--font-num);
		font-size: var(--text-tag);
		line-height: 1.45;
		white-space: nowrap;
	}

	.delta-badge {
		padding: 1px 6px;
		border-radius: var(--r-tag);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--ink-line);
		color: var(--ink-body);
		font-weight: 500;
	}

	.delta-inline {
		color: var(--ink-label);
	}

	/* The phone's labels; the heads say it at the desk. */
	.tag {
		display: none;
	}

	/* One reading a line, so a line across the row is one of the feed's rows. */
	.reading {
		display: block;
		line-height: 20px;
	}

	.reading + .reading {
		margin-top: 2px;
	}

	/* The name and time sit on the first reading's line, not between two. */
	.row.multi {
		align-items: baseline;
		padding-top: 8px;
		padding-bottom: 8px;
	}

	.footnote {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin: 14px 12px 0;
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

	.empty {
		margin: 0;
		padding: 18px 12px;
		font-size: var(--text-ui);
		line-height: 1.5;
		color: var(--ink-secondary);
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
	 * The phone: two lines a release (#241).
	 *
	 * Five columns were half again wider than a phone, so Forecast and
	 * Previous needed the row to scroll sideways (and before that, Previous
	 * had been dropped). Now the first line is the name and the actual — what
	 * printed — and the second is the time, the forecast and the previous,
	 * each with its own word, so the heads row goes and no figure is
	 * unlabelled. Two readings sit side by side with a slash, in the feed's
	 * order. A speech has no figures, so its second line is its time alone and its
	 * actual the dash.
	 *
	 * A wrapping flex line rather than a grid: two readings make the second
	 * line longer than a phone ("previous 0.8% / 6.29%"), and a flex line
	 * wraps where a grid track would run off the edge. A zero-height break
	 * ordered between them keeps the name and actual on the first line.
	 */
	@media (max-width: 767px) {
		.panel {
			padding: 14px 8px 16px;
		}

		header {
			padding: 0 8px;
		}

		.filters button {
			padding: 0 14px;
		}

		.heads {
			display: none;
		}

		.day {
			padding: 14px 8px 6px;
		}

		.row,
		.row.multi {
			display: flex;
			flex-wrap: wrap;
			align-items: baseline;
			column-gap: 0;
			row-gap: 2px;
			min-height: 52px;
			padding: 6px 8px;
			align-content: center;
		}

		.row::after {
			content: '';
			order: 3;
			flex-basis: 100%;
			height: 0;
		}

		.name {
			order: 1;
			flex: 1 1 0;
			align-items: baseline;
			font-size: var(--text-lead);
		}

		.name .dot {
			transform: translateY(-1px);
		}

		.text {
			overflow: visible;
			white-space: normal;
		}

		.figure.actual {
			order: 2;
			padding-left: 12px;
			font-size: var(--text-lead);
		}

		.time,
		.figure.forecast,
		.figure.prev,
		.figure.surprise {
			order: 4;
			font-family: var(--font-num);
			font-size: var(--text-caption);
			color: var(--ink-label);
			text-align: left;
		}

		.time {
			padding-left: 15px;
		}

		.shift {
			display: inline;
			margin-left: 4px;
		}

		.figure.forecast::before,
		.figure.prev::before,
		.figure.surprise::before {
			content: '·';
			margin: 0 0.6ch;
		}

		.tag {
			display: inline;
			margin-right: 0.6ch;
		}

		.reading {
			white-space: nowrap;
			line-height: inherit;
		}

		.reading,
		.figure.actual .reading {
			display: inline;
		}

		.reading + .reading {
			margin-top: 0;
		}

		.reading + .reading::before {
			content: ' / ';
			font-weight: 400;
			color: var(--ink-label);
		}

		.figure.surprise.absent,
		.row.speech .figure.forecast,
		.row.speech .figure.prev,
		.row.speech .figure.surprise {
			display: none;
		}

		.footnote {
			margin: 12px 8px 0;
		}
	}
</style>
