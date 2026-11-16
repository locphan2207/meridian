<script lang="ts">
	import {
		countWord,
		daysUntil,
		summarise,
		type EarningsRow,
		type EarningsVerdict,
		type Reaction
	} from '$lib/domain/earnings';
	import { cap, monthDay, monthDayYear, NONE, numOr, pctOr, signedOr } from '$lib/domain/format';
	import { bars } from '$lib/state/bars.svelte';
	import type { CompanyRecord } from '$lib/state/company.svelte';
	import { earningsHistory } from '$lib/state/earningsHistory.svelte';
	import { terminal } from '$lib/state/terminal.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import IncomeFlow from './IncomeFlow.svelte';

	interface Props {
		symbol: string;
		record: CompanyRecord;
	}

	let { symbol, record }: Props = $props();

	const history = $derived(earningsHistory.get(symbol));
	const next = $derived(record.company?.earnings);
	/** The date's own read failed — distinct from a company with none announced. */
	const dateFailed = $derived(!!record.company?.partial.includes('earnings-date'));

	/*
	 * One computation, several consumers — the pattern `SignalsTab` keeps.
	 *
	 * The table, the bar cards, the three tiles and the sentence are all
	 * reductions of this one result, so none of them can disagree with another
	 * about how many prints beat or which way the tape took them. Computing it
	 * per section would be four chances for the header to claim five beats over
	 * a table showing four.
	 *
	 * The reaction half is measured against the *daily* series, not the toolbar's
	 * range, for the reason `bars.daily()` exists: these windows are counted in
	 * sessions, and computing them over five-minute candles would put day labels
	 * on numbers that mean minutes.
	 *
	 * `hour` is the company's standing reporting slot, and it decides which
	 * session each reaction begins on. No upstream publishes the slot a *past*
	 * print used — see `domain/earnings.ts` — so the panel discloses it in the
	 * caption rather than letting the alignment pass as a measured fact. With no
	 * slot scheduled, each print's is read from its own volume, and the caption
	 * says that instead.
	 */
	const summary = $derived(
		summarise(symbol, history?.prints ?? [], bars.daily(symbol) ?? [], next?.hour)
	);

	// No symbol is the terminal waiting to learn which one to open: a wait, not an answer.
	const pending = $derived(!symbol || (earningsHistory.pending(symbol) && !history));
	const empty = $derived(earningsHistory.settled(symbol) && summary.quarters === 0);
	// This symbol's failure, not the store's last one: a store-wide error let one
	// name's outage paint the next name's tab, and the next name's answer erase it.
	const failure = $derived(earningsHistory.failure(symbol));
	const failed = $derived(!history && !pending && !!failure);
	/** Reported quarters the calendar search could not place — see `ApiEarningsHistory`. */
	const missing = $derived(history?.missing ?? []);

	/** Whether any print's slot was read off the bars rather than the schedule. */
	const fromVolume = $derived(summary.rows.some((r) => r.slot.from === 'volume'));
	/** A measured print the bars could not place yet, which reads as before the open. */
	const unread = $derived(
		summary.rows.some((r) => r.slot.from === 'unread' && r.reaction.gap !== undefined)
	);

	/** The caption's account of which session each reaction was measured on. */
	const alignment = $derived(
		fromVolume
			? `the busier of the report day and the next session, by volume, since none is scheduled.${unread ? ' A print whose next session has not traded yet is read as before the open.' : ''}`
			: unread
				? 'the report day, as for a report before the open, since none is scheduled.'
				: "this company's usual one."
	);

	/** Days to the next report. Absent once it is past, or with none scheduled. */
	const away = $derived(next?.date ? daysUntil(next.date) : undefined);

	const countdown = $derived(
		away === undefined
			? ''
			: away === 0
				? 'today'
				: away === 1
					? 'tomorrow'
					: away > 0
						? `in ${away} days`
						: away === -1
							? '1 day ago'
							: `${Math.abs(away)} days ago`
	);

	/** The five windows, in the order the design reads them left to right. */
	const WINDOWS: { key: keyof Reaction; label: string }[] = [
		{ key: 'd3Before', label: '−3d' },
		{ key: 'd1Before', label: '−1d' },
		{ key: 'gap', label: 'Gap' },
		{ key: 'd1After', label: '+1d' },
		{ key: 'w1After', label: '+1w' }
	];

	/** The height of one half of a bar card's axis, in pixels. */
	const BAR_H = 62;

	/*
	 * The bar cards run oldest to newest; the table stays newest first.
	 *
	 * They are the same rows and the reversal is a rendering decision, so it is
	 * here rather than in `summarise` — the wire and the domain both answer
	 * newest first, which is the order a *record* is read in, and the median row
	 * closes the table beneath it.
	 *
	 * A row of bars is not a record, it is a series: left to right is earlier to
	 * later everywhere else a chart is drawn, and a series that ran backwards
	 * would report a name improving as a name deteriorating. Ending on the right
	 * also puts the most recent print where the eye stops, which is the one the
	 * reader came for.
	 */
	const chronological = $derived(summary.rows.slice().reverse());

	/*
	 * The tallest bar in the Bars view, which every other bar is drawn against.
	 *
	 * Scaled to the largest move *shown* rather than to a fixed percentage: a
	 * name whose biggest reaction is 1.2% and one whose biggest is 18% both fill
	 * the card, and the legend states the scale so the two are not mistaken for
	 * each other. A fixed axis would render the first as five invisible stubs.
	 */
	const scale = $derived(
		Math.max(...summary.rows.flatMap((r) => WINDOWS.map((w) => Math.abs(r.reaction[w.key] ?? 0))), 0.01)
	);

	/** `up` / `down` / nothing — absent must not colour, and zero is not a move. */
	function tone(value: number | undefined): '' | 'up' | 'down' {
		if (value === undefined || value === 0) return '';
		return value > 0 ? 'up' : 'down';
	}

	/** The pill's colour class. Only a clean beat or miss earns a direction. */
	function verdictTone(verdict: EarningsVerdict): '' | 'up' | 'down' {
		if (verdict === 'DOUBLE BEAT' || verdict === 'BEAT') return 'up';
		if (verdict === 'DOUBLE MISS' || verdict === 'MISS') return 'down';
		return '';
	}

	/** "beat +3.95%" / "missed −1.20%" — the median row's own wording. */
	function medianSurprise(value: number | undefined): string {
		if (value === undefined) return NONE;
		if (value === 0) return 'in line';
		return `${value > 0 ? 'beat' : 'missed'} ${pctOr(value, 2)}`;
	}

	function tally(t: { count: number; of: number } | undefined): string {
		return t ? String(t.count) : NONE;
	}

	let cards = $state<HTMLDivElement | undefined>(undefined);

	/*
	 * Opens the strip at its right-hand end, on the newest print.
	 *
	 * Now that the chronology runs left to right, a drawer too narrow for four
	 * cards would open on the *oldest* quarter and hide the one the reader came
	 * for — the scroll container's start is the left edge, and moving the newest
	 * print to the right is only an improvement if it is still on screen.
	 * Scroll position is DOM state rather than app state, which is the one class
	 * of thing an effect is for here.
	 *
	 * It deliberately depends on `quarters` and not on `chronological`: the rows
	 * are a fresh array on every poll of the daily bars, so tracking them would
	 * yank the strip back to the right each time the tape answered, undoing a
	 * reader who had scrolled left. `symbol` and the count are what change when
	 * the *set* does — a switch, or the first prints landing under a pending
	 * panel — which is exactly when the position is worth setting again.
	 */
	const quarters = $derived(summary.quarters);

	$effect(() => {
		void symbol;
		if (terminal.earningsView !== 'bars' || !quarters) return;
		if (cards) cards.scrollLeft = cards.scrollWidth;
	});
</script>

<div class="tab">
	<header class="head">
		<div class="next">
			<span class="label">Next earnings</span>

			{#if !record.settled}
				<Skeleton width="120px" height="19px" />
			{:else if next?.date}
				<div class="when">
					<span class="date">{monthDay(next.date)}</span>
					{#if next.hour}
						<span class="pill">{next.hour.toUpperCase()}</span>
					{/if}
					{#if next.estimated}
						<span
							class="pill"
							title="Projected by Zacks from past report dates; not announced by the company."
						>
							EST.
						</span>
					{/if}
					<span class="meta">
						{next.period ?? ''}{next.period && countdown ? ' · ' : ''}{countdown}
					</span>
				</div>
			{:else if dateFailed}
				<!-- The read failed, which is not the same as no date: saying
				     "No date announced" here would be the false absence. -->
				<span class="meta unavailable" title="Nasdaq's earnings-date page did not answer.">
					Date unavailable · Nasdaq did not answer
				</span>
			{:else}
				<!-- A company that reported last week genuinely has no next date
				     announced, which is a real answer rather than a gap. -->
				<span class="meta">No date announced</span>
			{/if}

			<dl class="facts">
				<dt>Est. EPS</dt>
				<dd>{numOr(next?.epsEstimate)}</dd>
			</dl>
		</div>

		<!-- The read and the tiles are reductions of the history. Without it they
		     would say the company has never reported, so a failed read drops
		     them rather than drawing that false absence; the date stays. -->
		{#if !failed}
			<div class="read">
				<span class="label accent">The earnings read</span>
				{#if pending}
					<Skeleton width="80%" height="24px" />
				{:else}
					<p class="sentence">{summary.sentence}</p>
				{/if}
			</div>

			<div class="tiles">
				<span class="label">
					{summary.quarters ? `Across ${countWord(summary.quarters)} prints` : 'Across the prints'}
				</span>

				<div class="tile-row">
					<div class="tile">
						<span class="tile-label">EPS beat</span>
						<span class="tile-value">
							{tally(summary.epsBeats)}<span class="tile-of">
								{summary.epsBeats ? ` / ${summary.epsBeats.of}` : ''}</span
							>
						</span>
					</div>
					<div class="tile">
						<span class="tile-label">Double</span>
						<span class="tile-value">
							{tally(summary.doubleBeats)}<span class="tile-of">
								{summary.doubleBeats ? ` / ${summary.doubleBeats.of}` : ''}</span
							>
						</span>
					</div>
					<div class="tile">
						<span class="tile-label">Gap up</span>
						<span class="tile-value">
							{tally(summary.gapUps)}<span class="tile-of">
								{summary.gapUps ? ` / ${summary.gapUps.of}` : ''}</span
							>
						</span>
					</div>
				</div>

				<p class="note">
					Moves are closing prices around the print, measured from the last close before it. A gap
					is that close to the next open. Past reports carry no published session, so the windows
					are aligned to {alignment}{history?.origin === 'calendar'
						? " Report days are read off Nasdaq's earnings calendar, because its surprise table is not answering."
						: ''}
					No keyless source publishes a revenue consensus, so the next print shows its EPS estimate
					only. Each expiry's expected move is on the Option chain tab.
				</p>
			</div>
		{/if}
	</header>

	<!--
		Two sections, one above the other, both drawn on opening the tab: how the
		tape took each print, then the latest filed quarter's income statement.
		They are different reads — Nasdaq's prints, the SEC's filing — so each
		loads, fails and states its absence under its own header, and neither
		waits on or hides the other. A fund or a fresh IPO with no prints still
		gets its statement; a name the SEC has nothing for still gets its
		reactions. The history leads because the tab's question is how the
		print was received; the statement is what was printed.
	-->
	<section class="section" aria-label="Reaction history">
		<div class="controls">
			<!-- Two pieces, so a line too narrow for both breaks between them
			     rather than inside either: see the phone's `.controls`. -->
			<span class="label">
				<span class="piece">Reaction history</span>
				{#if summary.quarters}<span class="piece">· last {countWord(summary.quarters)} quarters</span>{/if}
			</span>
			<!-- The toggle is gated on there being prints at all: a Bars/Table
			     choice between two empty panels offers a choice about nothing. -->
			{#if !failed && (pending || !empty)}
				<span class="sub">
					{terminal.earningsView === 'bars' ? 'Oldest to newest' : 'Newest first'}
				</span>
				<div class="spacer"></div>
				<div class="segmented">
					<button
						class="segment target"
						class:on={terminal.earningsView === 'bars'}
						aria-pressed={terminal.earningsView === 'bars'}
						onclick={() => (terminal.earningsView = 'bars')}>Bars</button
					>
					<button
						class="segment target"
						class:on={terminal.earningsView === 'table'}
						aria-pressed={terminal.earningsView === 'table'}
						onclick={() => (terminal.earningsView = 'table')}>Table</button
					>
				</div>
			{/if}
		</div>

		{#if missing.length && !failed}
			<!-- A history the calendar could not complete is partial, and says
			     which quarters it lacks: three prints with a gap is not a company
			     with three quarters on file. -->
			<p class="note gaps">
				Not found on Nasdaq's earnings calendar: {missing.join(', ')}. The history below is
				incomplete.
			</p>
		{/if}

		<!-- A failed history is scoped to the history: the next date above is a
		     separate read off the company record and the statement below is the
		     SEC's, and both answer on their own. -->
		{#if failed}
			<ErrorPanel
				title="The earnings history is unavailable"
				detail={failure?.message ?? 'The upstream did not answer.'}
				onretry={() => earningsHistory.load(symbol, true)}
			/>
		{:else if pending}
			<div class="loading">
				{#each Array(4) as _, i (i)}
					<Skeleton width="100%" height="34px" />
				{/each}
			</div>
		{:else if empty}
			<!-- Said once and short: the read above already says the name has
			     never reported, and this only says what the section would hold. -->
			<p class="stated">No reported quarters on file, so there are no reactions to measure.</p>
		{:else if terminal.earningsView === 'table'}
			<div class="table">
				<div class="row head-row">
					<span class="c-quarter">Quarter</span>
					<span class="c-eps">EPS est / act</span>
					<span class="c-rev">Revenue est / act</span>
					<span class="c-result">Result</span>
					<span class="c-guide">Guidance</span>
					{#each WINDOWS as w (w.key)}
						<span class="c-move" class:c-gap={w.key === 'gap'}>{w.label}</span>
					{/each}
				</div>

				<!-- Keyed on the reported date: it is unique per row and always
				     present, where the fiscal period is neither. -->
				{#each summary.rows as row (row.reported)}
					{@render tableRow(row)}
				{/each}

				<div class="row median-row">
					<span class="c-quarter median-label">Median · {summary.quarters}Q</span>
					<span class="c-eps dim">{medianSurprise(summary.median.epsSurprise)}</span>
					<span class="c-rev dim">{medianSurprise(summary.median.revenueSurprise)}</span>
					<span class="c-result"></span>
					<span class="c-guide"></span>
					{#each WINDOWS as w (w.key)}
						<span
							class="c-move {tone(summary.median.reaction[w.key])}"
							class:c-gap={w.key === 'gap'}
						>
							{pctOr(summary.median.reaction[w.key], 2)}
						</span>
					{/each}
				</div>
			</div>
		{:else}
			<div class="bars">
				<div class="legend">
					<span>
						Move vs. the largest shown (±{scale.toFixed(1)}%) · positive above the line, negative
						below
					</span>
					<span class="spacer"></span>
					<span class="key"><span class="swatch up"></span>Up</span>
					<span class="key"><span class="swatch down"></span>Down</span>
				</div>

				<!--
					Keyed on the reported date, which is what makes the growth below a
					mount animation rather than a loop: a poll that re-prices the daily
					series updates these cards in place — same key, same elements — so
					there is nothing for the keyframes to replay on, and each print draws
					itself once, when it arrives.

					`--i` is the card's place in the chronology and is the whole of the
					stagger: the quarters land oldest to newest, finishing on the print at
					the right, which is the order the row is read in. Four cards is 150ms
					end to end. Staggering the *cards* rather than the twenty bars is the
					map's reasoning at a smaller size — per-bar delays would stretch one
					gesture past a second, and the five windows of a print are one story
					anyway.
				-->
				<div class="cards" bind:this={cards} data-sideways>
					{#each chronological as row, i (row.reported)}
						<div class="card" style:--i={i}>
							<div class="card-head">
								<span class="period">{row.period || monthDay(row.reported)}</span>
								<span class="pill {verdictTone(row.verdict)}">{row.verdict}</span>
							</div>

							<div class="columns">
								{#each WINDOWS as w (w.key)}
									{@const value = row.reaction[w.key]}
									<div class="column" title="{w.label} {pctOr(value, 2)}">
										<div class="half top">
											{#if value !== undefined && value > 0}
												<span class="bar-value up">{signedOr(value, 1)}</span>
												<span
													class="bar up"
													style:height="{Math.max(2, (value / scale) * BAR_H)}px"
												></span>
											{/if}
										</div>
										<div class="axis"></div>
										<div class="half bottom">
											{#if value !== undefined && value < 0}
												<span
													class="bar down"
													style:height="{Math.max(2, (Math.abs(value) / scale) * BAR_H)}px"
												></span>
												<span class="bar-value down">{signedOr(value, 1)}</span>
											{/if}
										</div>
									</div>
								{/each}
							</div>

							<div class="axis-labels">
								{#each WINDOWS as w (w.key)}
									<span>{w.label}</span>
								{/each}
							</div>
						</div>
					{/each}
				</div>
			</div>
		{/if}
	</section>

	<section class="section" aria-label="Income statement">
		<div class="controls">
			<span class="label">
				<span class="piece">Income statement</span>
				<span class="piece">· latest filed quarter</span>
			</span>
			<span class="sub">From the SEC</span>
		</div>

		<!-- The newest print is passed in so the flow can say when the filed
		     quarter is behind it; with no prints there is nothing to be behind. -->
		<IncomeFlow {symbol} latest={history?.prints[0]} />
	</section>
</div>

{#snippet tableRow(row: EarningsRow)}
	<div class="row body-row">
		<span class="c-quarter quarter">
			<span class="period">{row.period || NONE}</span>
			<!-- The year matters: four quarters span two of them, and `Feb 20`
			     above `Nov 19` reads as the wrong order without it. -->
			<span class="reported">
				{monthDayYear(row.reported)}{row.hour ? ` · ${row.hour.toUpperCase()}` : ''}
			</span>
		</span>

		<span class="c-eps pair">
			<span class="est">{numOr(row.epsEstimate)}</span>
			<span class="act">{numOr(row.epsActual)}</span>
			<span class="surprise {tone(row.epsSurprise)}">{pctOr(row.epsSurprise, 1)}</span>
		</span>

		<span class="c-rev pair">
			<span class="est">{cap(row.revenueEstimate)}</span>
			<span class="act">{cap(row.revenueActual)}</span>
			<span class="surprise {tone(row.revenueSurprise)}">{pctOr(row.revenueSurprise, 1)}</span>
		</span>

		<span class="c-result">
			<span class="pill {verdictTone(row.verdict)}">{row.verdict}</span>
		</span>

		<span class="c-guide">{row.guidance ?? NONE}</span>

		{#each WINDOWS as w (w.key)}
			<span class="c-move {tone(row.reaction[w.key])}" class:c-gap={w.key === 'gap'}>
				{pctOr(row.reaction[w.key], 2)}
			</span>
		{/each}
	</div>
{/snippet}

<style>
	.tab {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		overflow: auto;
	}

	/* ---- Header ---------------------------------------------------------- */

	.head {
		flex: none;
		display: flex;
		align-items: stretch;
		border-bottom: 1px solid var(--ink-rule-soft);
	}

	.next {
		flex: none;
		width: 252px;
		padding: 11px 16px 12px;
		display: flex;
		flex-direction: column;
		gap: 7px;
		border-right: 1px solid var(--ink-rule-soft);
	}

	.label {
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.label.accent {
		font-size: var(--text-micro);
		letter-spacing: 0.18em;
		color: var(--accent);
	}

	/* The date never breaks, and the countdown takes a line of its own when the
	 * three no longer fit the 252px column. "Nov 02" went to two lines with
	 * "Sep 2026 · in 11 days" wrapping beside it — on the tablet's lifted type
	 * first, and then at 1440 and at 390 as well, where it had been breaking
	 * all along. One rule for every width. */
	.when {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 8px;
	}

	.date {
		white-space: nowrap;
		font-family: var(--font-display);
		font-size: var(--text-hero-stat);
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.pill {
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.06em;
		border: 1px solid var(--ink-border-soft);
		border-radius: var(--r-pill);
		padding: 1px 5px;
		color: rgb(var(--ink) / 0.6);
		white-space: nowrap;
	}

	.meta {
		font-size: var(--text-small);
		color: var(--ink-caption);
	}

	.meta.unavailable {
		color: var(--ink-secondary);
	}

	.facts {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 0 14px;
		align-items: baseline;
		margin: 0;
	}

	.facts dt,
	.facts dd {
		font-size: var(--text-row);
		padding: 4px 0;
		border-bottom: 1px solid var(--ink-rule-faint);
		margin: 0;
	}

	.facts dt {
		color: var(--ink-tertiary);
	}

	.facts dd {
		font-family: var(--font-num);
		text-align: right;
		color: var(--ink-value);
	}

	.read {
		flex: 1;
		min-width: 0;
		padding: 11px 18px 12px;
		display: flex;
		flex-direction: column;
		gap: 6px;
		justify-content: center;
	}

	.sentence {
		margin: 0;
		font-family: var(--font-display);
		font-size: calc(21px * var(--type-scale) + var(--type-lift));
		line-height: 1.18;
		letter-spacing: -0.012em;
		text-wrap: pretty;
		max-width: 46ch;
	}

	.tiles {
		flex: none;
		width: 300px;
		padding: 11px 16px 12px;
		display: flex;
		flex-direction: column;
		gap: 7px;
		border-left: 1px solid var(--ink-rule-soft);
	}

	.tile-row {
		display: flex;
		gap: 8px;
	}

	.tile {
		flex: 1;
		background: var(--raised);
		border-radius: var(--r-tile);
		padding: 7px 9px;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.tile-label {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-caption);
	}

	.tile-value {
		font-family: var(--font-num);
		font-size: var(--text-hero-stat);
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.tile-of {
		font-size: var(--text-small);
		font-weight: 400;
		color: var(--ink-caption-dim);
	}

	.note {
		margin: 0;
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
		line-height: 1.45;
		text-wrap: pretty;
	}

	.gaps {
		flex: none;
		padding: 0 16px 6px;
	}

	/* ---- Sections -------------------------------------------------------- */

	/* The reaction history and the income statement, stacked and both open;
	   the rule between them is the header's own. */
	.section {
		flex: none;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.section + .section {
		border-top: 1px solid var(--ink-rule-soft);
	}

	.stated {
		margin: 0;
		padding: 4px 16px 18px;
		font-size: var(--text-small);
		color: var(--ink-secondary);
		line-height: 1.45;
		text-wrap: pretty;
		max-width: 72ch;
	}

	/* ---- Controls -------------------------------------------------------- */

	.controls {
		flex: none;
		padding: 10px 16px 6px;
		display: flex;
		align-items: baseline;
		gap: 10px;
	}

	.sub {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	.spacer {
		flex: 1;
	}

	.segmented {
		display: flex;
		gap: 1px;
		padding: 2px;
		background: var(--raised);
		border-radius: var(--r-control);
	}

	.segment {
		font-size: var(--text-caption);
		padding: 3px 10px;
		border-radius: var(--r-chip);
		color: var(--ink-tertiary);
		transition: color var(--dur-hover) var(--ease);
	}

	.segment:hover {
		color: var(--ink-body);
	}

	.segment.on {
		color: var(--accent-text);
		background: var(--accent-segment);
	}

	/* ---- The table ------------------------------------------------------- */

	.table {
		flex: none;
		padding: 0 16px 16px;
	}

	.row {
		display: flex;
		align-items: center;
	}

	.head-row {
		padding: 0 0 5px;
		border-bottom: 1px solid var(--ink-rule);
	}

	/*
	 * On the cells rather than the row, and that is not a style preference: the
	 * column rules below carry their own font-size at the same specificity and
	 * are declared later, so a rule on `.head-row` alone loses and the headings
	 * render at the body's type instead of the micro caps they are.
	 */
	.head-row span {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-caption);
	}

	.body-row {
		padding: 9px 0;
		border-bottom: 1px solid var(--ink-rule-faint);
	}

	.body-row:hover {
		background: rgb(var(--accent-rgb) / 0.05);
	}

	.median-row {
		padding: 9px 0 0;
		font-size: var(--text-row);
	}

	.median-label {
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	/* The widths the design sets, and the reason they are here rather than on a
	   grid: the quarter column is the only elastic one, so the move columns stay
	   put as the drawer widens instead of stretching away from their headings. */
	.c-quarter {
		flex: 1;
		min-width: 150px;
	}

	.c-eps {
		flex: none;
		width: 132px;
	}

	.c-rev {
		flex: none;
		width: 146px;
	}

	.c-result {
		flex: none;
		width: 108px;
	}

	.c-guide {
		flex: none;
		width: 96px;
		font-size: var(--text-small);
		color: var(--ink-secondary);
	}

	.c-move {
		font-family: var(--font-num);
		flex: none;
		width: 68px;
		text-align: right;
		font-size: var(--text-row);
	}

	.c-gap {
		font-family: var(--font-num);
		width: 76px;
		font-weight: 500;
	}

	.body-row .c-gap {
		font-size: var(--text-figure);
	}

	.quarter {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.period {
		font-size: var(--text-ui);
		font-weight: 500;
	}

	.reported {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		color: var(--ink-caption-dim);
	}

	.pair {
		display: flex;
		align-items: baseline;
		gap: 6px;
	}

	.est {
		font-family: var(--font-num);
		font-size: var(--text-row);
		color: var(--ink-caption-dim);
	}

	.act {
		font-family: var(--font-num);
		font-size: var(--text-row);
		color: var(--ink-value);
	}

	.surprise {
		font-family: var(--font-num);
		font-size: var(--text-label);
	}

	.dim {
		color: var(--ink-caption-dim);
	}

	/* Direction is semantic and reserved — never the accent, and never applied
	   to an absent value, which has no direction to report. */
	.up {
		color: var(--up-text);
	}

	.down {
		color: var(--down-text);
	}

	/*
	 * The verdict pill. Border and text move together, and both are set on the
	 * same selector: splitting them let the neutral border rule, which is more
	 * specific than a bare `.pill.up`, win over the coloured one and leave a
	 * beat wearing a grey outline.
	 */
	.c-result .pill,
	.card-head .pill {
		font-size: var(--text-tag);
		font-weight: 600;
		letter-spacing: 0.06em;
		border-color: var(--ink-border);
		color: var(--ink-secondary);
	}

	.c-result .pill.up,
	.card-head .pill.up {
		border-color: var(--up);
		color: var(--up-text);
	}

	.c-result .pill.down,
	.card-head .pill.down {
		border-color: var(--down);
		color: var(--down-text);
	}

	/* ---- The bar cards --------------------------------------------------- */

	.bars {
		flex: none;
		padding: 4px 16px 20px;
	}

	.legend {
		font-family: var(--font-num);
		display: flex;
		align-items: baseline;
		gap: 14px;
		padding: 0 0 10px;
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-caption);
	}

	.key {
		display: flex;
		align-items: center;
		gap: 5px;
	}

	.swatch {
		width: 8px;
		height: 8px;
		border-radius: 2px;
		display: block;
	}

	.swatch.up {
		background: var(--up);
	}

	.swatch.down {
		background: var(--down);
	}

	.cards {
		display: flex;
		gap: 0;
		overflow-x: auto;
		padding-bottom: 4px;
	}

	/* Five windows' labels and figures, which are `--text-tag`: 128px held them
	 * at 9px and 156 at the reading lift's 13, so the width is that line —
	 * 65px and seven of the tag's size — written in terms of the step, as the
	 * ownership dates are. A fixed 128 on the reading lift ran "+1w" into the
	 * next card's "-3d" and set "Mar 2026" on two lines; written in terms of
	 * the lift, it would have narrowed when the lift fell to 1px under a tag
	 * that did not (#195). */
	/*
	 * A quarter is a group: the space between two cards (twice --card-pad, 36px)
	 * is seven times the 5px between the bars inside one, and a hairline
	 * stands in the middle of it. The padding is on the card, so the header
	 * and the five columns share one content box and the date sits over its
	 * own bars. The outermost cards keep their outer edge flush.
	 */
	.card {
		--card-pad: 18px;
		flex: none;
		box-sizing: border-box;
		width: calc(65px + 7 * var(--text-tag) + 2 * var(--card-pad));
		padding-inline: var(--card-pad);
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.card:first-child {
		padding-left: 0;
		width: calc(65px + 7 * var(--text-tag) + var(--card-pad));
	}

	.card:last-child {
		padding-right: 0;
		width: calc(65px + 7 * var(--text-tag) + var(--card-pad));
	}

	.card:only-child {
		width: calc(65px + 7 * var(--text-tag));
	}

	.card-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 6px;
	}

	.card-head .pill {
		padding: 1px 6px;
	}

	.columns {
		position: relative;
		display: flex;
		gap: 5px;
	}

	/* The divider spans the bar area only, not the header or the labels, and
	 * sits in the middle of the gap, where it also breaks the baseline. */
	.card + .card .columns::before {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		left: calc(-1 * var(--card-pad));
		width: 1px;
		background: var(--ink-border-faint);
	}

	.column {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.half {
		height: 62px;
		width: 100%;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 3px;
	}

	.half.top {
		justify-content: flex-end;
	}

	.half.bottom {
		justify-content: flex-start;
	}

	.axis {
		width: 100%;
		height: 1px;
		background: var(--ink-border-faint);
	}

	/*
	 * The bars grow out of the axis, one card after another.
	 *
	 * Rule 2 motion: a measurement drawn once as it arrives, which is what this
	 * panel is — the reaction is computed here from daily bars, and the growth
	 * is the answer landing rather than a flourish on a click. It scales rather
	 * than fades because the length *is* the reading: a bar rising to 4% says
	 * the size of the move, where the same bar fading in at full height says
	 * only that something appeared.
	 *
	 * `transform` only, so nothing reflows and the value label above the bar
	 * stays exactly where it was laid out — the label is a figure and figures do
	 * not move. `transform-origin` is the axis for both directions, so up bars
	 * grow up and down bars grow down from the same line.
	 *
	 * `backwards` holds the bar at zero through its delay; without it the last
	 * card's bars would show at full height and then restart.
	 */
	.bar {
		width: 70%;
		display: block;
		animation: grow var(--dur-meter) var(--ease) backwards;
		animation-delay: calc(var(--stagger) * var(--i));
	}

	.bar.up {
		background: var(--up);
		border-radius: 2px 2px 0 0;
		transform-origin: bottom center;
	}

	.bar.down {
		background: var(--down);
		border-radius: 0 0 2px 2px;
		transform-origin: top center;
	}

	@keyframes grow {
		from {
			transform: scaleY(0);
		}
	}

	/* The figure arrives with its bar, on the same beat, so the pair reads as one
	   result. Opacity only — a number that slid into place is a number you have
	   to wait for. */
	.bar-value {
		font-family: var(--font-num);
		font-size: var(--text-tag);
		animation: surface var(--dur-meter) var(--ease) backwards;
		animation-delay: calc(var(--stagger) * var(--i));
	}

	@keyframes surface {
		from {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.bar,
		.bar-value {
			animation: none;
		}
	}

	.axis-labels {
		font-family: var(--font-num);
		display: flex;
		gap: 5px;
		font-size: var(--text-tag);
		color: var(--ink-caption);
	}

	.axis-labels span {
		flex: 1;
		text-align: center;
	}

	/* ---- States ---------------------------------------------------------- */

	.loading {
		flex: none;
		padding: 0 16px 16px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	/* Below 1100 the drawer is too narrow for three header columns side by side;
	   the read leads and the two panels sit under it. */
	@media (max-width: 1099px) {
		.head {
			flex-wrap: wrap;
		}

		.read {
			order: -1;
			flex-basis: 100%;
			border-bottom: 1px solid var(--ink-rule-soft);
		}

		.next {
			border-right: 1px solid var(--ink-rule-soft);
		}

		.tiles {
			flex: 1;
			border-left: none;
		}
	}

	/* The table does not reflow — it is a grid of numbers whose columns mean
	   what their headings say — so below 768 it scrolls sideways as one piece
	   rather than collapsing into unlabelled rows. */
	@media (max-width: 767px) {
		/* The label takes the line it needs, and the order note and the toggle
		 * the next one. Squeezed onto one line with the lifted type, the label
		 * broke over three lines at 360 and "Oldest to newest" stood as a
		 * column of single words beside it. */
		.controls {
			flex-wrap: wrap;
			row-gap: 6px;
		}

		.controls .sub,
		.controls .piece {
			white-space: nowrap;
		}

		/* At 360 on the drawer's reading lift the whole label is wider than
		 * the line, and held to one it pushed the tab sideways; it breaks
		 * between its two pieces instead, the span on a line of its own. */
		.controls .label {
			flex-basis: 100%;
		}

		.table {
			overflow-x: auto;
		}

		.row {
			min-width: 900px;
		}
	}
</style>
