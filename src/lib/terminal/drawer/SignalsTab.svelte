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
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import SignalPill from '$lib/ui/SignalPill.svelte';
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
</script>

<div class="columns">
	<div class="col">
		<span class="section-label">Signal board</span>
		<!--
			The verdicts appear the moment the read settles, all at once. They used
			to fade in on the conviction meter's beat, one row after another; the
			owner found that arrival annoying on every opening of the tab, and the
			meter's own wave already shows the answer landing (October 2026). The
			names are known before the verdicts are and stay put, so nothing here
			moves or reflows.
		-->
		<div class="board">
			{#each read.checks as check (check.name)}
				<!-- An id and a focus target, so a check named in the sentence opens
				     the board here (`showSignal`, above). Not a tab stop. -->
				<div class="signal" id={checkAnchor(check.name)} tabindex="-1">
					<span class="name">{check.name}</span>
					{#if boardPending}
						<!-- The check's *name* is known before its inputs are — the board
						     always runs the same eleven — so the labels stay and only the
						     verdict and the figure are withheld. -->
						<Skeleton width="52px" height="14px" radius="var(--r-pill)" />
						<span class="detail"><Skeleton width="76%" height="9px" /></span>
						<span class="value loading"><Skeleton width="40px" height="9px" /></span>
					{:else}
						<span class="verdict"><SignalPill verdict={check.verdict} /></span>
						<span class="detail">{check.detail}</span>
						<span class="value">{check.value}</span>
					{/if}
				</div>
			{/each}
		</div>
	</div>

	<!--
		The evidence, after the verdict, in the order the board lists the checks
		it backs: Analyst consensus, Options positioning, Retail sentiment. Each
		figure is drawn once — the target as the scale in Coverage, the Stocktwits
		sample as one block in Crowd.
	-->
	<div class="col">
		<Coverage {s} pending={companyPending} />
	</div>

	<div class="col">
		<Positioning {s} pending={companyPending} />
	</div>

	<div class="col">
		<Crowd {s} {crowdPending} {socialPending} {tapePending} {crowdFailure} {socialFailure} />
	</div>
</div>

<style>
	/*
	 * Desk widths, 1024 and up: board | Coverage | Positioning | Crowd, one row.
	 * The drawer is at its narrowest around 1024 itself (no rail beside it, the
	 * watchlist an overlay) and at 1600 (both rails), roughly 1,050px either way,
	 * which leaves each evidence group about 240px — enough for a tile, the
	 * target scale and the 132px dial. The board takes a little more because its
	 * rows carry a sentence each.
	 */
	.columns {
		flex: 1;
		min-height: 0;
		overflow: auto;
		display: grid;
		grid-template-columns: minmax(0, 1.15fr) repeat(3, minmax(0, 1fr));
	}

	.col {
		padding: 12px 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}

	.col + .col {
		border-left: 1px solid var(--ink-rule-soft);
	}

	.board {
		display: flex;
		flex-direction: column;
	}

	.signal {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 2px 10px;
		padding: 7px 0;
		border-bottom: 1px solid var(--ink-rule-faint);
		align-items: center;
	}

	/* `SignalPill` sets `justify-self: start` on itself, which stops working the
	   moment it is no longer the grid item — this span is. The rule stays on the
	   pill as well rather than moving: the screener's rows still place it
	   directly, and it is the grid item there. */
	.verdict {
		justify-self: start;
	}

	.name {
		font-size: var(--text-figure);
	}

	.detail {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	.value {
		font-family: var(--font-num);
		font-size: var(--text-caption);
		text-align: right;
		color: var(--ink-secondary);
	}

	/* `text-align` does not move a block child; push it to the right edge the
	   figure would have occupied. */
	.value.loading {
		display: flex;
		justify-content: flex-end;
		align-items: center;
	}

	/*
	 * 768–1023: two by two — the board beside Coverage, then Positioning beside
	 * Crowd. Four columns at 768 would leave each group under 170px, which the
	 * dial and the target legend do not fit; two keeps the reading order (left
	 * to right, then down) the same as at desk width.
	 */
	@media (max-width: 1023px) and (min-width: 768px) {
		.columns {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.col:nth-child(odd) {
			border-left: none;
		}

		.col:nth-child(n + 3) {
			border-top: 1px solid var(--ink-rule-soft);
		}
	}

	/* Below 768 the drawer's columns stack into one. */
	@media (max-width: 767px) {
		.columns {
			grid-template-columns: 1fr;
		}

		.col + .col {
			border-left: none;
			border-top: 1px solid var(--ink-rule-soft);
		}
	}
</style>
