<script lang="ts">
	import {
		alignmentText,
		countWord,
		daysUntil,
		earningsCaveats,
		epsAgainst,
		epsText,
		summarise,
		verdictLean,
		verdictWord,
		type EarningsRow,
		type EarningsVerdict,
		type Reaction
	} from '$lib/domain/earnings';
	import type { Snippet } from 'svelte';
	import { cap, monthDayYear, NONE, numOr, pctOr, signedOr, usd } from '$lib/domain/format';
	import { nextPrintParts } from '$lib/domain/nextReport';
	import { printCard } from '$lib/domain/printCard';
	import { isPreview } from '$lib/data/api';
	import PlusLock from '$lib/plus/PlusLock.svelte';
	import LockedTile from '$lib/ui/LockedTile.svelte';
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
		/** The tab's Share icon on a phone, set at the right of the read's heading rather than on a row of its own. */
		action?: Snippet;
	}

	let { symbol, record, action }: Props = $props();

	/*
	 * The whole history, or — for a reader without Meridian Plus — the free
	 * slice the server cut (#360). Both carry `prints`, `missing` and
	 * `origin`, so everything below reads either; a slice holds the newest
	 * print alone.
	 */
	const history = $derived(earningsHistory.answer(symbol));
	const free = $derived(history && isPreview(history) ? history : undefined);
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
	 * caveats rather than letting the alignment pass as a measured fact. With no
	 * slot scheduled, each print's is read from its own volume, and the caveat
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

	/** The caveats under the bars, one point each (#242), in the words they had. */
	const caveats = $derived(
		earningsCaveats(alignmentText(fromVolume, unread), history?.origin === 'calendar')
	);

	/** Days to the next report. Absent once it is past, or with none scheduled. */
	const away = $derived(next?.date ? daysUntil(next.date) : undefined);
	/** The next print's date, slot, period and countdown, after "Next earnings". */
	const nextParts = $derived(nextPrintParts(next, away));

	/*
	 * The slice's newest print as one card, measured by the tab's own
	 * `summarise`. None when the slice has no print: then the tab keeps its
	 * empty state, and only the statement below it is locked.
	 */
	const card = $derived(free ? printCard(free, bars.daily(symbol), next?.hour) : undefined);
	/** "the three before it", counted from what the slice withheld. */
	const before = $derived(free?.earlier.length ? `the ${countWord(free.earlier.length)} before it — the surprise, the gap, the week after — and ` : '');

	/** The five windows, in the order the design reads them left to right. */
	const WINDOWS: { key: keyof Reaction; label: string; long: string }[] = [
		{ key: 'd3Before', label: '−3d', long: '3 days before' },
		{ key: 'd1Before', label: '−1d', long: 'Day before' },
		{ key: 'gap', label: 'Gap', long: 'Gap' },
		{ key: 'd1After', label: '+1d', long: '+1 day' },
		{ key: 'w1After', label: '+1w', long: '+1 week' }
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
	 * (on a phone's 2×2 grid, the bottom right) also puts the most recent print
	 * where the eye stops, which is the one the reader came for.
	 */
	const chronological = $derived(summary.rows.slice().reverse());

	/*
	 * The tallest bar in the Bars view, which every other bar is drawn against.
	 *
	 * Scaled to the largest move *shown* rather than to a fixed percentage: a
	 * name whose biggest reaction is 1.2% and one whose biggest is 18% both fill
	 * the card, and the sentence above the cards states the scale so the two are
	 * not mistaken for each other. A fixed axis would render the first as five
	 * invisible stubs.
	 */
	const scale = $derived(
		Math.max(...summary.rows.flatMap((r) => WINDOWS.map((w) => Math.abs(r.reaction[w.key] ?? 0))), 0.01)
	);

	/** `up` / `down` / nothing — absent must not colour, and zero is not a move. */
	function tone(value: number | undefined): '' | 'up' | 'down' {
		if (value === undefined || value === 0) return '';
		return value > 0 ? 'up' : 'down';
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
</script>

{#if card}
<!--
	The free slice (#360, canvas screen 4): the lock card with the newest
	print beside it, real figures, and the rest of the tab as locked tiles.
	Without the other prints the read, the tiles and the medians above would
	describe one quarter as if it were four, so they are not drawn.
-->
<div class="tab">
	<PlusLock
		feature="earnings"
		question="How did the tape take {symbol}'s prints?"
		line="The newest report is free. Plus adds {before}the filed income statement as a flow, from revenue by segment to net profit."
	>
		{#snippet slice()}
			{@const row = card.row}
			<div class="free">
				<div class="free-head">
					<span class="free-label">Free · the newest print</span>
					<span class="free-when">{card.when}</span>
				</div>
				<article class="print" aria-label="The newest print, {row.period || monthDayYear(row.reported)}">
					<div class="figures">
						<div class="figure">
							<span class="figure-label">EPS</span>
							<span class="figure-value">{epsText(row.epsActual)}</span>
							<span class="figure-sub">vs {epsText(row.epsEstimate)}</span>
						</div>
						<div class="figure">
							<span class="figure-label">Surprise</span>
							<span class="figure-value {tone(row.epsSurprise)}">{pctOr(row.epsSurprise, 1)}</span>
						</div>
						<div class="figure">
							<span class="figure-label">Revenue</span>
							<span class="figure-value">{usd(row.revenueActual)}</span>
						</div>
					</div>
					<div class="windows">
						{#each WINDOWS as w (w.key)}
							<div class="window">
								<span class="window-label">
									<span class="long">{w.long}</span><span class="short">{w.label}</span>
								</span>
								<span class="window-value {tone(row.reaction[w.key])}">{pctOr(row.reaction[w.key], 1)}</span>
							</div>
						{/each}
					</div>
				</article>
				<div class="locked-row">
					{#each card.locked as label (label)}<LockedTile {label} />{/each}
				</div>
				<p class="free-note">
					Moves are closing prices around the print, from the last close before it, aligned to {card.aligned}
				</p>
			</div>
		{/snippet}
	</PlusLock>
</div>
{:else}
<div class="tab">
	<!--
		The read leads (#242): the sentence under its heading, the next print as
		one line under it, and the three tiles beside it as raised cards. The
		read and the tiles are reductions of the history; without it they would
		say the company has never reported, so a failed read drops them rather
		than drawing that false absence, and the next print's line stays.
	-->
	<section class="opening" aria-label="The earnings read">
		<div class="lead">
			{#if !failed || action}
				<div class="title-row">
					{#if !failed}<h2 class="title">The earnings read</h2>{/if}
					{#if action}<div class="title-action">{@render action()}</div>{/if}
				</div>
			{/if}
			{#if !failed}
				{#if pending}
					<Skeleton width="80%" height="28px" />
				{:else}
					<p class="sentence">{summary.sentence}</p>
				{/if}
			{/if}

			<!-- The same facts the box held before it was a line, and no more. -->
			<p class="next" title={next?.date && next.estimated ? 'Projected by Zacks from past report dates; not announced by the company.' : undefined}>
				<span class="next-label">Next earnings</span>
				{#if !record.settled}
					<Skeleton width="160px" height="14px" />
				{:else if nextParts.length}
					{#each nextParts as part (part)}<span class="sep">·</span>{part}{/each}
				{:else if dateFailed}
					<!-- The read failed, which is not the same as no date: saying
					     "No date announced" here would be the false absence. -->
					<span class="sep">·</span><span title="Nasdaq's earnings-date page did not answer.">Date unavailable · Nasdaq did not answer</span>
				{:else}
					<!-- A company that reported last week genuinely has no next date
					     announced, which is a real answer rather than a gap. -->
					<span class="sep">·</span>No date announced
				{/if}
				<span class="sep">·</span><span>Est. EPS <span class="num">{numOr(next?.epsEstimate)}</span></span>
			</p>
		</div>

		{#if !failed}
			<div class="tiles">
				<h3 class="title">
					{summary.quarters ? `Across ${countWord(summary.quarters)} prints` : 'Across the prints'}
				</h3>
				<div class="tile-row">
					{@render tile('EPS beat', summary.epsBeats)}
					{@render tile('Double', summary.doubleBeats)}
					{@render tile('Gap up', summary.gapUps)}
				</div>
			</div>
		{/if}
	</section>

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
			<h2 class="title">
				<span class="piece">Reaction history</span>
				{#if summary.quarters}<span class="piece">· last {countWord(summary.quarters)} quarters</span>{/if}
			</h2>
			<!-- The toggle is gated on there being prints at all: a Bars/Table
			     choice between two empty panels offers a choice about nothing. -->
			{#if !failed && (pending || !empty)}
				<span class="sub">
					{terminal.earningsView === 'bars' ? 'Oldest to newest' : 'Newest first'}
				</span>
				<div class="spacer"></div>
				<div class="segmented" role="group" aria-label="Reaction history view">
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
			<p class="caption">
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
			<div class="table-wrap" data-sideways>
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
			</div>
		{:else}
			<p class="caption">
				Move in percent, drawn against the largest shown (±{scale.toFixed(1)}%). Positive above the
				line, negative below.
			</p>

			<!--
				Keyed on the reported date, which is what makes the growth below a
				mount animation rather than a loop: a poll that re-prices the daily
				series updates these cards in place — same key, same elements — so
				there is nothing for the keyframes to replay on, and each print draws
				itself once, when it arrives.

				`--i` is the card's place in the chronology and is the whole of the
				stagger: the quarters land oldest to newest, finishing on the newest
				print, which is the order the row is read in. Four cards is 150ms
				end to end. Staggering the *cards* rather than the twenty bars is the
				map's reasoning at a smaller size — per-bar delays would stretch one
				gesture past a second, and the five windows of a print are one story
				anyway.

				The cards share the row's width equally, four across; where four
				would not hold five windows each — a phone, or a narrow drawer —
				they are a 2×2 grid read in the same order, so the newest print is on
				screen without a sideways scroll (#242).
			-->
			<div class="cards-wrap">
				<div class="cards">
					{#each chronological as row, i (row.reported)}
						{@const lean = verdictLean(row.verdict)}
						{@const eps = epsAgainst(row.epsActual, row.epsEstimate)}
						<article class="card" style:--i={i}>
							<div class="card-head">
								<h3 class="period">{row.period || monthDayYear(row.reported)}</h3>
								<span class="reported-on">reported {monthDayYear(row.reported)}</span>
							</div>

							<div class="verdict">
								{@render mark(row.verdict)}
								<span class="word {lean ?? ''}">{verdictWord(row.verdict)}</span>
								{#if eps}<span class="eps">{eps}</span>{/if}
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

							<div class="revenue">
								<span>Revenue</span>
								<span class="num">{usd(row.revenueActual)}</span>
							</div>
						</article>
					{/each}
				</div>
			</div>
		{/if}

		{#if !failed}
			<ul class="caveats">
				{#each caveats as point (point)}
					<li>{point}</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="section" aria-label="Income statement">
		<div class="controls">
			<h2 class="title">
				<span class="piece">Income statement</span>
				<span class="piece">· latest filed quarter</span>
			</h2>
			<span class="sub">From the SEC</span>
		</div>

		<!-- The newest print is passed in so the flow can say when the filed
		     quarter is behind it; with no prints there is nothing to be behind. -->
		{#if free}
			<!--
				A reader without Plus whose name has no print to show: the
				reactions above keep their empty state, and only the statement
				is locked. The route refuses it before reading, so whether this
				name files one is not known here, and the line says so.
			-->
			<PlusLock
				feature="earnings"
				heading="h3"
				question="{symbol}'s income statement, as a flow"
				line="Where {symbol} files one with the SEC, Plus draws its latest income statement as a flow, from revenue by segment to net profit."
			>
				{#snippet slice()}<LockedTile label="Income flow" />{/snippet}
			</PlusLock>
		{:else}
			<IncomeFlow {symbol} latest={history?.prints[0]} />
		{/if}
	</section>
</div>
{/if}

{#snippet tile(label: string, t: { count: number; of: number } | undefined)}
	<div class="tile">
		<span class="tile-label">{label}</span>
		<span class="tile-value" class:absent={!t}>
			{tally(t)}{#if t}<span class="tile-of">{` / ${t.of}`}</span>{/if}
		</span>
	</div>
{/snippet}

<!-- The verdict as a mark and a word, not a boxed badge (#242): a beat points
     up, a miss down, a split or in-line print is level, and no verdict has no
     mark. Decorative — the word beside it says the verdict. -->
{#snippet mark(verdict: EarningsVerdict)}
	{@const lean = verdictLean(verdict)}
	{#if lean}
		<svg class="mark {lean}" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
			{#if lean === 'up'}
				<path d="M5 1 9.5 9h-9z" />
			{:else if lean === 'down'}
				<path d="M5 9 9.5 1h-9z" />
			{:else}
				<rect x="0.5" y="4" width="9" height="2" />
			{/if}
		</svg>
	{/if}
{/snippet}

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

		<span class="c-result verdict">
			{@render mark(row.verdict)}
			<span class="word {verdictLean(row.verdict) ?? ''}">{verdictWord(row.verdict)}</span>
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
	/*
	 * The tab, as drawn on the canvas (#242): the read and its tiles, the
	 * reaction history, the income statement, 24px apart inside the drawer's
	 * island; a group of related content is a raised card.
	 */
	.tab {
		flex: 1;
		min-height: 0;
		overflow: auto;
		display: flex;
		flex-direction: column;
		gap: 24px;
		padding: 20px;
	}

	.title {
		margin: 0;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	/* The heading and, on a phone, the Share icon at its right; the icon's
	   padding is pulled back so it neither grows the row nor leaves the
	   heading's line. */
	.title-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.title-action {
		flex: none;
		display: flex;
		margin: -6px -6px -6px 0;
	}

	.num {
		font-family: var(--font-num);
	}

	/* ---- The read ---------------------------------------------------------- */

	.opening {
		flex: none;
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 20px 32px;
	}

	.lead {
		flex: 2 1 460px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.sentence {
		margin: 0;
		max-width: 720px;
		font-family: var(--font-display);
		font-size: var(--text-read-earnings);
		line-height: 1.3;
		letter-spacing: -0.01em;
		text-wrap: pretty;
	}

	.next {
		margin: 6px 0 0;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		column-gap: 0;
		font-size: var(--text-ui);
		color: var(--ink-secondary);
	}

	.next-label {
		font-weight: 600;
		color: var(--ink-body);
	}

	.sep {
		padding-inline: 0.4em;
	}

	.tiles {
		flex: 1 1 330px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.tile-row {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.tile {
		flex: 1 1 96px;
		min-width: 0;
		padding: 12px 14px;
		display: flex;
		flex-direction: column;
		gap: 6px;
		border-radius: var(--r-tile);
		background: var(--raised);
		box-shadow: var(--island-ring);
	}

	.tile-label {
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	.tile-value {
		font-family: var(--font-num);
		font-size: var(--text-hero-stat);
		line-height: 1;
		color: var(--ink-body);
	}

	.tile-value.absent {
		color: var(--ink-caption);
	}

	.tile-of {
		font-size: var(--text-ui);
		color: var(--ink-caption);
	}

	/* ---- Sections ---------------------------------------------------------- */

	.section {
		flex: none;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 12px;
		margin-bottom: 4px;
	}

	.sub {
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	.spacer {
		flex: 1;
	}

	.segmented {
		display: flex;
		gap: 2px;
		padding: 2px;
		border-radius: var(--r-field);
		background: var(--raised);
		box-shadow: var(--island-ring);
	}

	.segment {
		height: 28px;
		padding: 0 11px;
		border-radius: var(--r-chip);
		font-size: var(--text-caption);
		white-space: nowrap;
		color: var(--ink-secondary);
		transition: color var(--dur-hover) var(--ease);
	}

	.segment:hover {
		color: var(--ink-body);
	}

	.segment.on {
		font-weight: 500;
		color: var(--ink-body);
		background: var(--ink-hover);
	}

	.caption {
		margin: 0 0 12px;
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-caption);
		text-wrap: pretty;
	}

	.stated {
		margin: 4px 0 0;
		font-size: var(--text-small);
		color: var(--ink-secondary);
		line-height: 1.45;
		text-wrap: pretty;
		max-width: 72ch;
	}

	.loading {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin-top: 8px;
	}

	/* The caveats, one point each, in columns at desk width and one under the
	   other on a phone. A rule over each keeps the points apart. */
	.caveats {
		margin: 14px 0 0;
		padding: 0;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: 10px 24px;
	}

	.caveats li {
		padding-top: 10px;
		border-top: 1px solid var(--ink-rule-faint);
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	/* ---- The bar cards ------------------------------------------------------ */

	/*
	 * Four across, sharing the row; two across where four would not hold their
	 * windows. The breakpoint is the cards' own width, not the viewport's: a
	 * card holds five windows of `--text-earnings-bar` figures, about 170px with
	 * its padding, so four need ~720 and the drawer at 1024 has less.
	 */
	.cards-wrap {
		container-type: inline-size;
	}

	.cards {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 8px;
	}

	@container (max-width: 720px) {
		.cards {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	.card {
		min-width: 0;
		padding: 14px 16px 12px;
		display: flex;
		flex-direction: column;
		border-radius: var(--r-tile);
		background: var(--raised);
		box-shadow: var(--island-ring);
	}

	.card-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 8px;
	}

	.card-head .period {
		margin: 0;
		font-size: var(--text-control);
		font-weight: 600;
		color: var(--ink-body);
	}

	.reported-on {
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	.verdict {
		margin-top: 6px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px 7px;
		font-size: var(--text-ui);
	}

	.c-result.verdict {
		margin-top: 0;
		flex-wrap: nowrap;
	}

	.mark {
		flex: none;
	}

	.mark.up {
		fill: var(--up);
	}

	.mark.down {
		fill: var(--down);
	}

	.mark.level {
		fill: var(--verdict-neutral);
	}

	.word {
		font-weight: 500;
		color: var(--ink-secondary);
	}

	.word.level {
		color: var(--ink-secondary);
	}

	.eps {
		font-family: var(--font-num);
		font-size: var(--text-caption);
		color: var(--ink-secondary);
	}

	.columns {
		margin-top: 10px;
		display: flex;
		gap: 5px;
	}

	.column {
		flex: 1;
		min-width: 0;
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
		background: var(--meter-line);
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
		width: 60%;
		display: block;
		animation: grow var(--dur-meter) var(--ease) backwards;
		animation-delay: calc(var(--stagger) * var(--i));
	}

	.bar.up {
		background: var(--up);
		border-radius: var(--r-bar) var(--r-bar) 0 0;
		transform-origin: bottom center;
	}

	.bar.down {
		background: var(--down);
		border-radius: 0 0 var(--r-bar) var(--r-bar);
		transform-origin: top center;
	}

	@keyframes grow {
		from {
			transform: scaleY(0);
		}
	}

	/* The figure arrives with its bar, on the same beat, so the pair reads as one
	   result. Opacity only — a number that slid into place is a number you have
	   to wait for. It may run past its column's edge on a phone; the label
	   beside it sits at its own bar's height. */
	.bar-value {
		font-family: var(--font-num);
		font-size: var(--text-earnings-bar);
		line-height: 1.2;
		white-space: nowrap;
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
		margin-top: 6px;
		font-family: var(--font-num);
		display: flex;
		gap: 5px;
		font-size: var(--text-earnings-bar);
		color: var(--ink-caption);
	}

	.axis-labels span {
		flex: 1;
		min-width: 0;
		text-align: center;
		white-space: nowrap;
	}

	.revenue {
		margin-top: 8px;
		padding-top: 8px;
		border-top: 1px solid var(--ink-rule-faint);
		display: flex;
		justify-content: space-between;
		gap: 8px;
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	.revenue .num {
		color: var(--ink-body);
	}

	/* ---- The table ------------------------------------------------------- */

	/* The same raised surface as the bar cards, with no column change. */
	.table {
		flex: none;
		padding: 12px 16px 14px;
		border-radius: var(--r-tile);
		background: var(--raised);
		box-shadow: var(--island-ring);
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
		background: var(--ink-hover);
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

	.quarter .period {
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

	/* Below 1100 the read takes the line and the tiles sit under it. */
	@media (max-width: 1099px) {
		.lead,
		.tiles {
			flex-basis: 100%;
		}
	}

	/* The table does not reflow — it is a grid of numbers whose columns mean
	   what their headings say — so below 768 it scrolls sideways as one piece
	   rather than collapsing into unlabelled rows. */
	@media (max-width: 767px) {
		.tab {
			padding: 16px;
			gap: 28px;
		}

		.opening {
			gap: 16px;
		}

		/* The label takes the line it needs, and the order note and the toggle
		 * the next one. At 360 on the drawer's reading lift the whole label is
		 * wider than the line, so it breaks between its two pieces, the span on
		 * a line of its own, rather than pushing the tab sideways. */
		.controls .title {
			flex-basis: 100%;
		}

		.controls .sub,
		.controls .piece {
			white-space: nowrap;
		}

		.segment {
			height: 44px;
			padding: 0 14px;
		}

		/* Five windows in half a phone: 28px a column, so a figure of five
		 * characters ("+26.9") is set a touch tighter than the column's pitch
		 * and two tall neighbours' figures still part. */
		.card {
			padding: 12px 8px 10px;
		}

		.columns,
		.axis-labels {
			gap: 3px;
		}

		.bar-value {
			letter-spacing: -0.06em;
		}

		.caveats {
			grid-template-columns: minmax(0, 1fr);
		}

		.table-wrap {
			overflow-x: auto;
		}

		.row {
			min-width: 900px;
		}
	}

	/*
	 * The free slice (#360): the newest print's card and the locked tiles,
	 * inside the lock card's slice column. Measured against its own box, as
	 * the lock card measures itself: the slice is a column of a drawer on a
	 * desktop and the whole width on a phone.
	 */
	.free {
		container: free / inline-size;
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
	}

	.free-head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: baseline;
		gap: 4px 12px;
	}

	.free-label {
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		font-weight: 600;
		color: var(--ink-secondary);
	}

	.free-when {
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	.print {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 16px;
		border-radius: var(--r-tile);
		background: var(--panel);
	}

	.figures {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 12px;
	}

	.figure,
	.window {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.figure-label,
	.figure-sub,
	.window-label {
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	.figure-value {
		font-family: var(--font-num);
		font-size: var(--text-hero-stat);
		color: var(--ink-body);
	}

	.windows {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 10px;
	}

	.window {
		gap: 4px;
		padding-top: 8px;
		border-top: 1px solid var(--ink-rule-faint);
	}

	.window-value {
		font-family: var(--font-num);
		font-size: var(--text-small);
		color: var(--ink-body);
	}

	.window-label .short {
		display: none;
	}

	/* The tone over the slice's own ink: a gain or a loss reads as one here too. */
	.free .up {
		color: var(--up-text);
	}

	.free .down {
		color: var(--down-text);
	}

	/* Four tiles in a row at every width — on a phone, the compact row (screen 8). */
	.locked-row {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 8px;
	}

	.free-note {
		margin: 0;
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-caption);
	}

	@container free (max-width: 420px) {
		.print {
			padding: 12px;
			gap: 10px;
		}

		.windows {
			gap: 6px;
		}

		.figure-value {
			font-size: var(--text-control);
		}

		.window-label .long {
			display: none;
		}

		.window-label .short {
			display: inline;
		}

		.locked-row {
			gap: 6px;
		}
	}
</style>
