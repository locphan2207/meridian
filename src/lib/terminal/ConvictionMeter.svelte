<script lang="ts">
	import { tick } from 'svelte';
	import { inWords, nameOf } from '$lib/domain/checkNames';
	import type { Read } from '$lib/domain/theRead';
	import { terminal } from '$lib/state/terminal.svelte';
	import { viewport } from '$lib/state/viewport.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		read: Read;
		/** The checks are still waiting on their inputs — see the terminal page. */
		pending?: boolean;
	}

	let { read, pending = false }: Props = $props();

	/*
	 * The meter a newcomer can read.
	 *
	 * It used to be "CONVICTION 14%" over seven unnamed bars and "1 for 2
	 * against 4 flat". The percentage was unsigned — |for − against| over the
	 * checks that answered — so it could not say which way, and nothing on the
	 * band said which bar was which check or where any of it came from. Now each
	 * bar is named, from the same table the sentence names checks from
	 * (`domain/checkNames.ts`), the tally is in the meter's vocabulary, and the
	 * whole block is the way into the Signals tab, where each check says what it
	 * found.
	 */

	const eyebrow = $derived.by(() => {
		const words = inWords(read.checks.length);
		return `${words[0].toUpperCase()}${words.slice(1)} checks`;
	});

	/*
	 * The tally, absent apart from neutral.
	 *
	 * Neutral is a reading and absent is the lack of one (rule 1), so "no data"
	 * is its own count — named only when there is any, as the sentence names its
	 * basis only when some check had nothing to say. With nothing answered the
	 * three zeros would be a measurement of nothing, so only the absence is
	 * counted.
	 */
	const tally = $derived(
		[
			...(read.answeredCount
				? [
						{ text: `${read.bullishCount} bullish`, tone: 'up' },
						{ text: `${read.bearishCount} bearish`, tone: 'down' },
						{ text: `${read.neutralCount} neutral`, tone: '' }
					]
				: []),
			...(read.absentCount ? [{ text: `${read.absentCount} no data`, tone: 'absent' }] : [])
		]
	);

	/*
	 * "on 4 of 7", beside the eyebrow — the same basis the sentence states, so
	 * a reader looking only at the meter still sees how much it stands on.
	 * Shown only when something is missing; on a fully answered name it is noise.
	 */
	const basis = $derived(
		!pending && read.absentCount > 0 && read.answeredCount > 0
			? `on ${read.answeredCount} of ${read.checks.length}`
			: undefined
	);

	/* The button's whole content in one phrase, since the bars say nothing to a screen reader. */
	const summary = $derived(
		`${eyebrow}: ${pending ? 'still loading' : tally.map((t) => t.text).join(', ')}. See what each check found.`
	);

	/*
	 * Opens the Signals tab. Below 768 the drawer is further down the one
	 * scrolling column, so the tab would open out of sight; the scroll takes it
	 * there. Instant rather than smooth: the reader asked to go there, and the
	 * design does not animate a click (motion, rule 1).
	 */
	async function open() {
		terminal.selectTab('signals');
		await tick();
		const tab = document.getElementById('drawer-tab-signals');
		if (viewport.compact) tab?.scrollIntoView({ block: 'start' });
		tab?.focus({ preventScroll: true });
	}
</script>

<!--
	Width is owned by CSS so the breakpoints can change it: 400 from 1280, 340
	from 768, full width below.
-->
<button type="button" class="conviction" aria-label={summary} onclick={open}>
	<span class="top">
		<span class="eyebrow">{eyebrow}</span>
		{#if basis}<span class="basis">{basis}</span>{/if}
	</span>

	<!--
		One slot per check, in check order. Keyed by index rather than verdict so
		the cells animate in place when the symbol changes instead of being
		destroyed and recreated.

		While loading the bars pulse rather than showing a settled state — the
		board is always seven checks, and that is known before any of them
		answer, which is also why the labels are drawn straight away.

		The cells land on `--stagger`, the beat the signal board in the drawer
		reads too: the two are the same seven checks in the same order, and they
		land together so a reader who has both on screen sees one answer arriving
		rather than two.
	-->
	<span class="meter">
		{#each read.checks as check, i (i)}
			<span class="slot" title={check.name}>
				{#if pending}
					<Skeleton width="100%" height="6px" radius="2px" variant="bar" />
				{:else}
					<span
						class="cell"
						data-verdict={read.meter[i]}
						style:animation-delay="calc(var(--stagger) * {i})"
					></span>
				{/if}
				<span class="name">{nameOf(check).label}</span>
			</span>
		{/each}
	</span>

	<span class="foot">
		<span class="counts">
			{#if pending}
				<Skeleton width="150px" height="10px" />
			{:else}
				{#each tally as t, i (t.text)}
					{#if i}<span class="dot" aria-hidden="true">·</span>{/if}
					<span class={t.tone}>{t.text}</span>
				{/each}
			{/if}
		</span>
		<span class="more">See what each check found →</span>
	</span>
</button>

<style>
	.conviction {
		flex: none;
		width: 400px;
		display: flex;
		flex-direction: column;
		gap: 7px;
		/* A button's own chrome, undone: the block reads as part of the band and
		   takes the hover wash only as an affordance. The negative margin keeps
		   the content on the band's edges and lets the wash bleed past them. */
		margin: -6px -8px;
		padding: 6px 8px;
		border: none;
		border-radius: var(--r-chip);
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
		transition: background-color var(--dur-hover) var(--ease);
	}

	.conviction:hover {
		background: var(--ink-hover);
	}

	/* 768–1279: the sentence needs the room more than the labels need slack. */
	@media (max-width: 1279px) and (min-width: 768px) {
		.conviction {
			width: 340px;
		}
	}

	@media (max-width: 767px) {
		.conviction {
			width: auto;
		}
	}

	.top {
		display: flex;
		align-items: baseline;
		gap: 8px;
	}

	.eyebrow {
		font-size: var(--text-micro);
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--ink-caption);
	}

	.basis {
		font-size: var(--text-micro);
		color: var(--ink-caption-dim);
		white-space: nowrap;
	}

	.meter {
		display: flex;
		gap: 4px;
	}

	.slot {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.name {
		font-size: var(--text-label);
		color: var(--ink-label);
		white-space: nowrap;
		text-align: center;
	}

	/* A slot is never narrower than its label on the lifted type. Seven equal
	 * slots are 44px at 360 and 45 in the tablet's 340px meter, and "Analysts"
	 * lifted is wider than either, so it ran into "Options" beside it at 360,
	 * 768 and 820; the two wordiest checks take a few pixels from the others
	 * instead, and every bar still sits over its own name. Below 1024, where
	 * the lift is. After `.slot`, which it overrides at the same specificity. */
	@media (max-width: 1023px) {
		.slot {
			min-width: auto;
		}
	}

	.cell {
		height: 6px;
		border-radius: 2px;
		display: block;
		/* Neutral: a reading that takes no side, filled. */
		background: var(--ink-border);
		transform-origin: left center;
		animation: fill var(--dur-meter) var(--ease) backwards;
		/* A verdict that changes under a cell that is already drawn — a check
		   flipping as its input lands, on a symbol whose other six have already
		   answered — crosses over instead of snapping. The cell does not move,
		   only its colour changes, so this is a change of reading rather than a
		   change of layout. */
		transition:
			background-color var(--dur-view) var(--ease),
			box-shadow var(--dur-view) var(--ease);
	}

	.cell[data-verdict='BULLISH'] {
		background: var(--up);
	}

	.cell[data-verdict='BEARISH'] {
		background: var(--down);
	}

	/* Absent is not neutral (rule 1): no reading, so no fill — an outline of
	   where a reading would be. */
	.cell[data-verdict='ABSENT'] {
		background: transparent;
		box-shadow: inset 0 0 0 1px var(--ink-border);
	}

	@keyframes fill {
		from {
			transform: scaleX(0);
		}
		to {
			transform: scaleX(1);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.cell,
		.conviction {
			animation: none;
			transition: none;
		}
	}

	.foot {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 4px 12px;
	}

	.counts {
		display: flex;
		align-items: baseline;
		gap: 6px;
		font-size: var(--text-label);
		color: var(--ink-label);
		white-space: nowrap;
	}

	.dot {
		color: var(--ink-caption-dim);
	}

	/* Bullish and bearish are calls on the price's direction (rule 3's
	   October extension), so they take the direction tokens. */
	.up {
		color: var(--up);
	}

	.down {
		color: var(--down);
	}

	.absent {
		color: var(--ink-caption-dim);
	}

	.more {
		font-size: var(--text-label);
		color: var(--accent);
		white-space: nowrap;
	}

	/*
	 * Below 768 the meter is the bars and their names, and nothing that
	 * restates them (The read's compact card — see `TheRead.svelte`).
	 *
	 * - "Seven checks" goes: the seven named bars are their own heading, and
	 *   the basis beside it is in the sentence already.
	 * - The tally goes. Its job is to count "no data" apart from neutral, and
	 *   the bars do that themselves — an absent check is an outline, a neutral
	 *   one is filled — while the button's label still reads every count.
	 * - "See what each check found" stays, as the one sign this is a way into
	 *   Signals, but off a line of its own: it sits at the right of The read's
	 *   eyebrow, which is otherwise empty. Positioned against `.read`, which
	 *   is `position: relative` at this width for the purpose. Still inside the
	 *   button, so tapping it opens the tab.
	 * - The names step down to the 11px floor, which "Analysts" needs to clear
	 *   its neighbours at 360.
	 */
	@media (max-width: 767px) {
		.top,
		.counts {
			display: none;
		}

		.slot {
			gap: 4px;
		}

		.foot {
			position: absolute;
			top: 9px;
			right: 14px;
		}

		.name {
			font-size: var(--text-tag);
		}
	}
</style>
