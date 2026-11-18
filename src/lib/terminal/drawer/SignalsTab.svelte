<script lang="ts" module>
	import { checkAnchor } from '$lib/domain/checkNames';

	/**
	 * Brings one check's row into view and gives it focus — the way in from a
	 * check the sentence names (#200, `TheRead.svelte`). The tab must already
	 * be open; the caller selects it and waits a tick. Instant, as every
	 * scroll a click asks for is (motion, rule 1). False when the row is not
	 * drawn.
	 */
	export function showSignal(name: string): boolean {
		const row = document.getElementById(checkAnchor(name));
		if (!row) return false;
		row.scrollIntoView({ block: 'center' });
		row.focus({ preventScroll: true });
		return true;
	}
</script>

<script lang="ts">
	import type { Failure } from '$lib/domain/failure';
	import type { Sentiment } from '$lib/domain/sentiment';
	import type { Read } from '$lib/domain/theRead';
	import { monthDay, readerClock } from '$lib/domain/format';
	import { boardSections } from '$lib/domain/signalBoard';
	import CheckMark from '$lib/ui/CheckMark.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import SignalPill from '$lib/ui/SignalPill.svelte';
	import FearGreedDial from './FearGreedDial.svelte';
	import Coverage from './signals/Coverage.svelte';
	import Crowd from './signals/Crowd.svelte';
	import Positioning from './signals/Positioning.svelte';

	interface Props {
		s: Sentiment;
		read: Read;
		/**
		 * The checks are still waiting on their inputs.
		 *
		 * This board is the one place where a loading state and a real answer were
		 * indistinguishable in the output. Every check legitimately returns
		 * `ABSENT` when its input is missing — a name with no options has no
		 * positioning check, and that is a true reading worth showing. But a
		 * symbol whose reads are still in flight has *all* its inputs missing, so
		 * it produced the identical board: every pill ABSENT and "No data for
		 * this name", a confident verdict on a question nobody had finished
		 * asking, replaced about a second later by five real verdicts.
		 *
		 * Passed in rather than derived here so this board and the conviction
		 * meter above it are answering from the same flag.
		 */
		boardPending: boolean;
		/**
		 * The evidence's own reads, one flag each.
		 *
		 * The record, the crowd, the tape and the Reddit chatter settle at
		 * different times, so each group waits on the read it draws and on
		 * nothing else — one flag for the tab would hold three columns dark
		 * waiting on a fourth. Without them every "no coverage" / "no listed
		 * options" line rendered during the load, reporting absences nobody had
		 * checked yet.
		 */
		companyPending: boolean;
		crowdPending: boolean;
		tapePending: boolean;
		socialPending: boolean;
		/** Why the crowd or the chatter read failed — never drawn as their absence. */
		crowdFailure?: Failure;
		socialFailure?: Failure;
	}

	let {
		s,
		read,
		boardPending,
		companyPending,
		crowdPending,
		tapePending,
		socialPending,
		crowdFailure,
		socialFailure
	}: Props = $props();

	/*
	 * The checks under the meter's four groups (#201), from the read the page
	 * built — never `checks()` again here, so the board, the meter and the
	 * sentence cannot disagree. Every check in the read is a row once, in its
	 * group, in meter order (`domain/signalBoard.ts`).
	 */
	const sections = $derived(boardSections(read.checks));
</script>

<div class="signals">
	<!--
		The board: each check under its group, its meter cell first so a row is
		matched to its bar by shape, then its name and finding, the verdict as a
		word, and the figure it read.

		It appears the moment the read settles, all at once — no arrival (October
		2026, kept by #201): the meter's own wave already shows the answer
		landing. The names and the group headers are known before the verdicts
		are and stay put, so nothing here moves or reflows.

		Each row carries a stable id (`checkAnchor`) and is a focus target, not a
		tab stop, so a check named in the sentence opens the board at its row
		(`showSignal`, above; #200).
	-->
	<section class="board card" aria-labelledby="signal-board-title">
		<div class="board-head">
			<h3 id="signal-board-title" class="card-title">Signal board</h3>
			<span class="caption">every check, in the meter’s order</span>
		</div>

		{#each sections as section (section.id)}
			<div class="group" role="group" aria-label="{section.label}: {section.reads || section.label}">
				<div class="group-head">
					<span class="group-label">{section.label}</span>
					{#if section.reads}<span class="caption">{section.reads}</span>{/if}
					{#if !boardPending}<span class="tally">{section.tally}</span>{/if}
				</div>

				{#each section.checks as check (check.name)}
					<div class="signal" id={checkAnchor(check.name)} tabindex="-1" data-check={check.name}>
						{#if boardPending}
							<!-- The check's *name* is known before its inputs are — the board
							     always runs the same checks — so the labels stay and only the
							     mark, verdict and figure are withheld. -->
							<span class="mark"><Skeleton width="8px" height="10px" radius="var(--r-bar)" /></span>
							<span class="what">
								<span class="name">{check.name}</span>
								<span class="detail"><Skeleton width="76%" height="9px" /></span>
							</span>
							<span class="verdict"><Skeleton width="52px" height="12px" /></span>
							<span class="value loading"><Skeleton width="40px" height="12px" /></span>
						{:else}
							<span class="mark"><CheckMark verdict={check.verdict} /></span>
							<span class="what">
								<span class="name">{check.name}</span>
								<span class="detail">{check.detail}</span>
							</span>
							<span class="verdict">
								<SignalPill verdict={check.verdict} failed={check.failed} mark={false} />
							</span>
							<span class="value" data-absent={check.verdict === 'ABSENT' || undefined}>{check.value}</span>
						{/if}
					</div>
				{/each}
			</div>
		{/each}
	</section>

	<!--
		The evidence, after the verdict, in the order the board lists the checks
		it backs: Analyst consensus, Options positioning, Retail sentiment — then
		fear & greed, which backs none of them. Four cards on the board's own
		surface: beside it from 1024, under it below. Each figure is drawn once —
		the target as the scale in Coverage, the Stocktwits sample as one block
		in Crowd.
	-->
	<div class="evidence">
		<article class="card">
			<Coverage {s} pending={companyPending} />
		</article>

		<article class="card">
			<Positioning {s} pending={companyPending} />
		</article>

		<article class="card">
			<Crowd {s} {crowdPending} {socialPending} {crowdFailure} {socialFailure} />
		</article>

		<!-- Fear & greed is one index for the whole tape, not a property of this
		     symbol, so it is a card of its own, last, and says so — beside the
		     symbol's own crowd, never read as one of its readings. -->
		<article class="card fg">
			<span class="section-label">Fear &amp; greed</span>
			<FearGreedDial {s} pending={tapePending} />
			<span class="fg-note">
				Market-wide, not a check on this name{s.fgAt ? ` · ${monthDay(readerClock(s.fgAt).date)}` : ''}
			</span>
		</article>
	</div>
</div>

<style>
	/*
	 * The board beside the evidence from 1024, at the board canvas's 5 : 4; one
	 * column under 1024, the board first. The drawer is about 1,050px wide at
	 * its narrowest desk width (1024 itself, and 1600 with both rails), which
	 * leaves the evidence ~440px — the dial and the target scale fit with room.
	 */
	.signals {
		flex: 1;
		min-height: 0;
		overflow: auto;
		display: grid;
		grid-template-columns: minmax(0, 5fr) minmax(0, 4fr);
		align-items: start;
		gap: 12px;
		padding: 16px;
	}

	/* A card inside the drawer's island (#193): raised, rounded, no outline. */
	.card {
		min-width: 0;
		border-radius: var(--r-tile);
		background: var(--raised);
		/* What a hollow mark is filled with, so the line does not show through. */
		--mark-surface: var(--raised);
	}

	/*
	 * One column template for the whole board. Each row used to size its own
	 * figure column (`max-content`), so a wide figure — the insiders' "3 buy ·
	 * 2 sell" — moved that row's name, verdict and figure off the others'.
	 * Groups and rows now take the board's tracks as subgrids, so every row
	 * shares them and the figure column is as wide as the widest figure.
	 */
	.board {
		padding-bottom: 6px;
		display: grid;
		grid-template-columns: 14px minmax(0, 1fr) 76px max-content;
		column-gap: 14px;
		--pad: 16px;
		padding-inline: var(--pad);
	}

	/* Full-bleed heads: the board's gutter is the grid's, so they reach back out. */
	.board-head,
	.group-head {
		grid-column: 1 / -1;
		margin-inline: calc(-1 * var(--pad));
	}

	.group {
		grid-column: 1 / -1;
		display: grid;
		grid-template-columns: subgrid;
	}

	.board-head {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 2px 10px;
		padding: 14px 16px 10px;
	}

	.card-title {
		margin: 0;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	.caption {
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	.group-head {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 2px 10px;
		padding: 10px 16px 6px;
		border-top: 1px solid var(--ink-rule-faint);
	}

	.group + .group .group-head {
		margin-top: 6px;
	}

	.group-label {
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-body);
	}

	.tally {
		margin-left: auto;
		font-size: var(--text-caption);
		color: var(--ink-secondary);
	}

	/* Mark | name and finding | verdict | figure. */
	.signal {
		grid-column: 1 / -1;
		display: grid;
		grid-template-columns: subgrid;
		grid-template-areas: 'mark what verdict value';
		align-items: center;
		min-height: 50px;
		padding-block: 4px;
	}

	.mark {
		grid-area: mark;
		display: flex;
		justify-content: center;
	}

	.what {
		grid-area: what;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.name {
		font-size: var(--text-control);
		font-weight: 500;
	}

	.detail {
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	.verdict {
		grid-area: verdict;
		font-size: var(--text-ui);
	}

	.value {
		grid-area: value;
		font-family: var(--font-num);
		font-size: var(--text-control);
		text-align: right;
		white-space: nowrap;
		color: var(--ink-body);
	}

	.value[data-absent] {
		color: var(--ink-label);
	}

	/* `text-align` does not move a block child; push it to the right edge the
	   figure would have occupied. */
	.value.loading {
		display: flex;
		justify-content: flex-end;
	}

	.evidence {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.evidence .card {
		padding: 16px 18px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.fg-note {
		font-size: var(--text-caption);
		color: var(--ink-caption);
		text-align: center;
	}

	@media (max-width: 1023px) {
		.signals {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	/*
	 * The phone: the figure goes under the verdict, both right-aligned in one
	 * column, so the name and its finding keep the row's width and nothing
	 * scrolls sideways at 390. The widest figure ("0 buy · 0 sell") sets the
	 * column.
	 */
	@media (max-width: 767px) {
		.signals {
			padding: 12px;
		}

		.board-head,
		.group-head {
			padding-left: 12px;
			padding-right: 12px;
		}

		.board {
			grid-template-columns: 14px minmax(0, 1fr) max-content;
			column-gap: 10px;
			--pad: 12px;
		}

		.signal {
			grid-template-areas:
				'mark what verdict'
				'mark what value';
			row-gap: 2px;
			padding-block: 6px;
		}

		.verdict {
			align-self: end;
			justify-self: end;
		}

		.value {
			align-self: start;
			font-size: var(--text-caption);
		}

		.evidence .card {
			padding: 14px 14px 16px;
		}
	}
</style>
