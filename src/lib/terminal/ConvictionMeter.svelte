<script lang="ts">
	import { tick } from 'svelte';
	import { nameOf } from '$lib/domain/checkNames';
	import { NAME_AT, crestAt, liftAt, nearness, type Span } from '$lib/domain/meterWave';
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
	 * "on 8 of 11", at the end of the tally — the same basis the sentence
	 * states, so a reader looking only at the meter still sees how much it
	 * stands on. Shown only when something is missing; on a fully answered name
	 * it is noise. It sat beside a "Seven checks" eyebrow until the owner
	 * dropped the eyebrow in October 2026: the named bars are their own
	 * heading, and the count was a phrase the product kept repeating.
	 */
	const basis = $derived(
		!pending && read.absentCount > 0 && read.answeredCount > 0
			? `on ${read.answeredCount} of ${read.checks.length}`
			: undefined
	);

	/* The button's whole content in one phrase, since the bars say nothing to a screen reader. */
	const summary = $derived(
		`Signals: ${pending ? 'still loading' : tally.map((t) => t.text).join(', ')}${basis ? `, ${basis}` : ''}. Open the Signal Board.`
	);

	/*
	 * Marks a cell whose swell has finished, so the hover wave (see `.tip`)
	 * waits for it rather than composing with it. Written on the element, not
	 * kept in state: the mark belongs to this mount of the cell, and a new
	 * symbol remounts the cells (pending, then settled), which clears it with
	 * no reset to remember. The keyframes' name is scoped by the compiler, so
	 * only its end is matched.
	 */
	function landed(e: AnimationEvent & { currentTarget: HTMLElement }) {
		if (e.animationName.endsWith('swell')) e.currentTarget.dataset.landed = '';
	}

	/*
	 * The hover wave: the pointer anywhere in the zone around the meter raises
	 * the bar whose column it is in, and that bar's neighbours by a falloff, to
	 * a height that follows how near the pointer is vertically. The arithmetic
	 * is `domain/meterWave.ts`; this is the plumbing, and it is kept cheap.
	 *
	 * An event handler, not an effect: nothing here is state. The pointer is
	 * read on `pointermove`, at most one paint is queued per frame, and the
	 * paint writes a `--lift` on each slot and a `data-crest` on the one named
	 * — custom properties the CSS turns into `scale`, so Svelte re-renders
	 * nothing and nothing is laid out. The geometry is measured once per visit
	 * (on the first paint after the pointer comes in) and forgotten when it
	 * leaves, scrolls or resizes, so the move handler reads no layout at all.
	 *
	 * Touch does nothing: a tap is a press of the button, and a raise left
	 * standing after it would be one nobody asked for. The CSS draws the lift
	 * only under `(hover: hover) and (pointer: fine)` in any case.
	 */
	let zone: HTMLElement;
	let meter: HTMLElement;
	let frame = 0;
	let x = 0;
	let y = 0;
	let box: { first: number; last: number; core: Span; zone: Span } | undefined;
	const lifts: number[] = [];

	function measure() {
		const cells = meter.children;
		const first = cells[0].getBoundingClientRect();
		const last = cells[cells.length - 1].getBoundingClientRect();
		const core = meter.getBoundingClientRect();
		const outer = zone.getBoundingClientRect();
		return {
			first: first.left + first.width / 2,
			last: last.left + last.width / 2,
			core: { top: core.top, bottom: core.bottom },
			zone: { top: outer.top, bottom: outer.bottom }
		};
	}

	function paint() {
		frame = 0;
		box ??= measure();
		const slots = meter.children as HTMLCollectionOf<HTMLElement>;
		const crest = crestAt(x, box.first, box.last, slots.length);
		const near = nearness(y, box.core, box.zone);
		write(slots, crest, near);
	}

	function write(slots: HTMLCollectionOf<HTMLElement>, crest: number, near: number) {
		for (let i = 0; i < slots.length; i++) {
			const lift = liftAt(i, crest, near);
			if (lifts[i] !== lift) {
				lifts[i] = lift;
				slots[i].style.setProperty('--lift', String(lift));
			}
			slots[i].toggleAttribute('data-crest', i === crest && near >= NAME_AT);
		}
	}

	function track(e: PointerEvent) {
		if (e.pointerType === 'touch') return;
		x = e.clientX;
		y = e.clientY;
		if (!frame) frame = requestAnimationFrame(paint);
	}

	function settle() {
		cancelAnimationFrame(frame);
		frame = 0;
		box = undefined;
		write(meter.children as HTMLCollectionOf<HTMLElement>, 0, 0);
	}

	function forget() {
		box = undefined;
	}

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

<svelte:window onresize={forget} onscrollcapture={forget} />

<!--
	Width is owned by CSS so the breakpoints and the band can change it: 400
	from 1280, 340 from 768, full width below, and wide enough for the labels
	wherever the band has room for them beside the sentence (see the styles).

	The zone around the button is where the hover wave listens (see `.zone`):
	the button plus the band's empty padding above it, so the pointer need not
	be on a 6px bar for the meter to answer. Outside the button, so the zone
	hovers and does not click — a press above the meter opens nothing. The
	button inside it is left unindented, so the zone did not rewrite every
	line of the meter.
-->
<span
	class="zone"
	role="presentation"
	bind:this={zone}
	onpointermove={track}
	onpointerleave={settle}
>
<button type="button" class="conviction" aria-label={summary} onclick={open}>
	<!--
		One slot per check, in check order. Keyed by index rather than verdict so
		the cells animate in place when the symbol changes instead of being
		destroyed and recreated.

		While loading the bars move rather than showing a settled state — the
		board is always the same eleven checks, and that is known before any of
		them answer, which is also why the labels are drawn straight away. Each
		bar rises and falls in height on its own periods, like rough water
		(`Skeleton` `variant="chop"`, the tables in `tokens.css`), each bar
		on its own as the blink is, all of it a transform from the bar's
		bottom edge, under the same peak the arrival swell keeps. The rail's
		mini meter keeps the plain blink. Each moving bar is the settled cell's
		box, 6px at a 2px radius, so nothing moves when the read lands. At the handoff the bars drop to an empty track and the wave
		fills them left to right on its beat; the blink's greys sit below the
		neutral fill, so that drop is the faintest change on the band and never
		reads as a reading arriving then leaving.

		The cells land on `--stagger-wave`, the beat the signal board in the
		drawer reads too: the two are the same eleven checks in the same order,
		and they land together so a reader who has both on screen sees one
		answer arriving rather than two. Each cell swells as it fills and
		settles back, so on that beat the swell runs left to right — see
		`@keyframes swell` for why it is a wave, why its crest is three bars
		wide, and what keeps it from replaying.

		The label is the one part that comes and goes, and only with the
		meter's width — see `.name` below. The slot's `title` carries the full
		name either way, and the button's label reads every count.

		With a mouse near the meter the bars rise as a wave whose crest is
		the bar in the pointer's column, its neighbours rising by half and a
		quarter, the whole of it as high as the pointer is near (`.zone`,
		`--lift`). The crest carries its short name above it (`.tip`), so a
		reader who sees no row of names can still find "MACD" without
		waiting on the native title. The name is decorative — `aria-hidden`,
		since the button's label already reads every count — and the wave is
		drawn only once the read has settled, and on each bar only once that
		cell's own swell has ended; see `.tip` below.
	-->
	<span class="meter" bind:this={meter}>
		{#each read.checks as check, i (i)}
			<span class="slot" title={check.name}>
				{#if pending}
					<Skeleton
						width="100%"
						height="6px"
						radius="2px"
						variant="chop"
						step={i}
					/>
				{:else}
					<span
						class="cell"
						data-verdict={read.meter[i]}
						style:animation-delay="calc(var(--stagger-wave) * {i})"
						onanimationend={landed}
					></span>
					<span class="tip" aria-hidden="true">{nameOf(check).label}</span>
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
				{#if basis}
					<span class="dot" aria-hidden="true">·</span>
					<span class="basis">{basis}</span>
				{/if}
			{/if}
		</span>
		<span class="more">Signal Board →</span>
	</span>
</button>
</span>

<style>
	/*
	 * Where the hover wave listens: 26px either side of the bars.
	 *
	 * That is the reach `nearness` fades the wave over — full height level
	 * with the bars, nothing at the zone's edge — and the zone's own box is
	 * what it measures, so the padding here is the reach. The button's -6px
	 * margins put its box 6px outside this one's content on every side, so
	 * the top is 26px of padding over the bars and the bottom 6px past the
	 * tally, which already stands 20px under them. From 768 up the meter sits
	 * beside the sentence, never under it, and the band leaves 31px or more
	 * above the bars at every width it is drawn at (measured 800 to 2560,
	 * October 2026), so the zone covers band padding and nothing else: not the
	 * sentence, whose text stays selectable, and not the chart below. Padding
	 * taken back by an equal negative margin, so the band lays the meter out
	 * exactly where it did before the zone. A column, so the button keeps its
	 * own width from the rules below.
	 */
	.zone {
		flex: none;
		display: flex;
		flex-direction: column;
		padding: 26px 0 6px;
		margin: -26px 0 -6px;
	}

	/*
	 * A container, so the labels can be decided by the width the meter actually
	 * has (`.name`). Its font size is the labels' own, and that is all it is
	 * for: every text inside sets its own size, and the query's em is a label's.
	 */
	.conviction {
		flex: none;
		width: 400px;
		container: meter / inline-size;
		display: flex;
		flex-direction: column;
		gap: 7px;
		/* A button's own chrome, undone: the block reads as part of the band.
		   Its affordance is the pointer cursor and the bars rising under it —
		   there is no hover wash, which the owner had removed in October 2026,
		   since the wave already answers the pointer and a grey box behind it
		   said the same thing twice. The padding is where the keyboard's focus
		   ring (`:focus-visible`, global) sits clear of the bars; the negative
		   margin keeps the content on the band's edges regardless. */
		margin: -6px -8px;
		padding: 6px 8px;
		border: none;
		border-radius: var(--r-chip);
		background: none;
		color: inherit;
		font: inherit;
		font-size: var(--text-label);
		text-align: left;
		cursor: pointer;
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
			font-size: var(--text-tag);
		}
	}

	/*
	 * Wide enough for the labels, where the band can spare it.
	 *
	 * Eleven labels need eleven slots of 4.3em — the widest, "200-day", is
	 * 4.2em in this face — and ten 4px gaps: 47.3em of label type and 40px,
	 * plus the 16px of padding. The band gives that only if what is left for
	 * the sentence is still 38em of *its* type, the width at which the longest
	 * sentence the read can produce — a five-letter symbol, two named checks
	 * and a count a side, the basis clause — holds two lines (measured across
	 * every verdict combination, October 2026). Hiding the labels costs a
	 * reader a lookup; a third line of sentence pushes the chart down for
	 * everyone.
	 *
	 * The query's em is the band's, which `TheRead.svelte` sets to the
	 * sentence's size, so the threshold is 38em of sentence, 28px of gap and
	 * 28px of padding, plus the meter's 47.3em of label and 40px — converted
	 * at the ratio the two type steps hold in each range: a label is half the
	 * 20px sentence up to 1599 and two fifths of `--text-read` from 1600.
	 * Below 1024 no band is wide enough, and the rule does not apply there.
	 * If those two steps ever change, the ratio here changes with them; the
	 * labels themselves are still decided by `.name` below, so the cost of a
	 * stale ratio is a meter that widened for nothing, never a collision.
	 */
	@media (min-width: 1024px) and (max-width: 1599px) {
		@container band (min-width: calc(61.65em + 68px)) {
			.conviction {
				width: calc(var(--text-label) * 47.3 + 56px);
			}
		}
	}

	@media (min-width: 1600px) {
		@container band (min-width: calc(56.92em + 68px)) {
			.conviction {
				width: calc(var(--text-label) * 47.3 + 56px);
			}
		}
	}

	.meter {
		display: flex;
		gap: 4px;
		/* The loading chop's ceiling, the arrival swell's own: 4×, and 2×
		   below 768 where the sentence sits 7px above (see the swell). */
		--chop-peak: 4;
	}

	@media (max-width: 767px) {
		.meter {
			--chop-peak: 2;
		}
	}

	.slot {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	/*
	 * The labels, where eleven of them fit.
	 *
	 * Every slot is the same width, because every check counts the same and a
	 * wider bar would read as a weightier one, so the labels fit only when a
	 * slot is wider than the widest of them: 4.3em, and the meter 47.3em of
	 * label type and its ten 4px gaps. Measured on the meter's own width
	 * rather than on the viewport, because what decides it is the room the
	 * band gave the meter, not the device. At the type step the meter already
	 * uses — never smaller: the 11px floor below 768 is the reason it is that
	 * step there.
	 *
	 * Where they do not fit the whole row goes, never some of it: a meter with
	 * four names under eleven bars says nothing about the other seven. That is
	 * every viewport below about 1513, and from 1600 to about 2195 (measured
	 * October 2026) — 1440, 1024, 820 and every phone among them. The bars still carry their full names as hover text,
	 * and the button's label reads every count.
	 *
	 * With seven checks a slot could take its label's width below 1024, and
	 * the two wordiest checks took a few pixels from the others; eleven would
	 * have pushed the row off the phone's edge, which is why the row now goes
	 * rather than squeezes.
	 */
	.name {
		display: none;
		font-size: 1em;
		color: var(--ink-label);
		white-space: nowrap;
		text-align: center;
	}

	/* 47em rather than 47.3, so a meter the band widened to exactly 47.3em is
	   not lost to sub-pixel rounding; a slot of 47em / 11 is still 4.27em. */
	@container meter (min-width: calc(47em + 40px)) {
		.name {
			display: block;
		}
	}

	.cell {
		height: 6px;
		border-radius: 2px;
		display: block;
		/* Neutral: a reading that takes no side, filled. */
		background: var(--verdict-neutral);
		/* `left` for the fill, `bottom` for the swell: one origin serves
		   `transform`, `scale` and `translate` alike, so it has to suit both. The
		   floor stays where the row rests and the swell grows upward only. */
		transform-origin: left bottom;
		/* Two animations on two properties: the fill on `transform`, the swell
		   on the individual `scale`, which composes with it. Each gets its own
		   curve — the fill an entrance, the swell a symmetric sine — where one
		   `transform` keyframe had to share one easing between both axes. */
		animation:
			fill var(--dur-wave) var(--ease) backwards,
			swell var(--dur-wave) var(--ease-wave) backwards;
		/* A verdict that changes under a cell that is already drawn — a check
		   flipping as its input lands, on a symbol whose other six have already
		   answered — crosses over instead of snapping. The cell does not move,
		   only its colour changes, so this is a change of reading rather than a
		   change of layout. */
		transition:
			background-color var(--dur-view) var(--ease),
			box-shadow var(--dur-view) var(--ease),
			scale var(--dur-hover) var(--ease);
	}

	.cell[data-verdict='BULLISH'] {
		background: var(--verdict-bull-strong);
	}

	.cell[data-verdict='BEARISH'] {
		background: var(--verdict-bear-strong);
	}

	/* Absent is not neutral (rule 1): no reading, so no fill — an outline of
	   where a reading would be. */
	.cell[data-verdict='ABSENT'] {
		background: transparent;
		box-shadow: inset 0 0 0 1px var(--verdict-absent);
	}

	/*
	 * The wave. Each cell fills from the left and, as it does, swells to four
	 * times its height — 24px from a 6px row, all of it upward from the cell's
	 * floor — then settles back. Eleven
	 * cells on `--stagger-wave` put the crest a beat further right on every
	 * frame, so the swell travels across the meter as the readings land — the
	 * answer arriving, drawn once (motion, rule 2).
	 *
	 * The crest is three bars wide because the swell lasts four beats
	 * (`--dur-wave`) and is half a sine, eased by `--ease-wave` on each half
	 * so the rise and the fall mirror each other: at the moment one cell
	 * peaks, its neighbours are a quarter of a swell either side of theirs,
	 * at half the peak's extra height, and the next pair out is at rest. The
	 * tokens carry the arithmetic. 1.26s for eleven.
	 *
	 * Transform only: the cell's box stays 6px, so the swell is painted over
	 * the space above it and moves nothing — the band does not change height and
	 * the chart under it does not shift. `left bottom` pins the cell's bottom
	 * edge, so the swell is 18px upward at the peak and none downward, like a
	 * bar chart's bars. No ancestor clips: neither the slot, the meter,
	 * the button nor the band sets `overflow`.
	 *
	 * Below 768 the meter is under the sentence with 7px between them, so the
	 * peak there is 2× (`--swell-peak`), a 6px rise that stops short of the
	 * text; the three-bar crest is a matter of timing and does not change.
	 *
	 * It plays when the cells mount, and they mount only when the read
	 * settles — they live in the `{:else}` of `pending`, so a new symbol
	 * (pending, then settled) plays it again and a quote poll, which changes a
	 * verdict at most, does not: a flipped cell crosses colour (`transition`
	 * above) and does not swell.
	 */
	@keyframes fill {
		from {
			transform: scaleX(0);
		}
		to {
			transform: scaleX(1);
		}
	}

	/* The curve is the animation's, which applies to each half in turn — not
	   set inside the keyframes, where a `var()` timing function is dropped and
	   each half quietly falls back to `ease`, a fast rise and a long tail. */
	@keyframes swell {
		from {
			scale: 1 1;
		}
		50% {
			scale: 1 var(--swell-peak, 4);
		}
		to {
			scale: 1 1;
		}
	}

	/*
	 * The wave under the pointer, and the crest named.
	 *
	 * A pointer's own position, which the reader chose (motion, rule 1), and
	 * the smallest movement the product makes. With the pointer anywhere in
	 * the zone around the meter (`.zone`), the bar in its column is the crest
	 * and rises to as much as three times its height — 18px, a 12px rise,
	 * short of the swell's 4× peak — with the bars either side at half the
	 * crest's extra height and the next pair out at a quarter, the arrival
	 * swell's three-bar crest with a shoulder each side. How much of that the
	 * wave takes follows the pointer's height: all of it level with the bars,
	 * none at the zone's edge 26px above or below, linearly between
	 * (`domain/meterWave.ts`). The handler writes each slot's share as
	 * `--lift`, and every bar eases to its new height on `--dur-hover`, so a
	 * pointer drawn across the meter pulls the wave along behind it and one
	 * drawn up and down raises and lowers it. Same `scale` from the same
	 * `left bottom` as the swell, so it is painted over the band's padding
	 * and nothing moves: the band keeps its height and the label is out of
	 * flow.
	 *
	 * The crest's short name, the meter's own label from `checkNames.ts`,
	 * sits 3px above it once the wave stands at half height or more
	 * (`NAME_AT`, `data-crest`): a name with the first pixel of the zone would
	 * float over a bar that has not visibly risen. It rides the bar, on the
	 * same duration, rather than waiting at the top of a full raise.
	 *
	 * Only where there is a mouse — `(hover: hover) and (pointer: fine)`, and
	 * the handler ignores touch. A tap is a press of the button, and a hover
	 * state that stuck after it would be a raised bar nobody asked for.
	 *
	 * It waits for the arrival. While pending there is no cell and no label
	 * at all. Once settled, a cell rises only after its own swell has ended
	 * (`data-landed`, set on `animationend`): both are `scale`, and a raise
	 * declared under a running swell would either be overridden by it and
	 * snap on at its last frame, or, on a wrapper, multiply with it into a
	 * 72px tower over the band. So a pointer resting near the meter as the
	 * read lands watches the wave pass untouched and each bar under the hover
	 * wave rises the moment its own swell is done. A new hover never replays
	 * the swell: the animation's name does not change, so nothing restarts it.
	 *
	 * The label is centred over its bar, and at the two ends aligned to the
	 * bar's outer edge instead, so "Trend" and "Retail" stay inside the
	 * meter rather than hanging off the band. Above the meter, from 768 up,
	 * is the band's own padding and the slack of centring the meter against
	 * the sentence — the sentence is beside it, never over it — and the label
	 * stops inside that at every width the band is drawn at (measured from
	 * 800 to 2560, October 2026). Below 768 the meter is 7px under the
	 * sentence and there is no room for a label, so a narrow desktop window
	 * gets the wave alone, capped at the swell's 2×, and the title for the
	 * name.
	 */
	.meter {
		--raise: 3;
	}

	/* Flat until the pointer is near; the zone's handler writes each slot's. */
	.slot {
		--lift: 0;
		position: relative;
	}

	.tip {
		display: none;
	}

	/* `:global` for the attributes only: the compiler cannot see a mark set
	   from script, and would prune a selector it thinks matches nothing. */
	@media (hover: hover) and (pointer: fine) {
		.cell:global([data-landed]) {
			scale: 1 calc(1 + (var(--raise) - 1) * var(--lift));
		}

		/* The label rides its bar: drawn for a full raise's top and carried
		   down by the part of the raise the bar has not taken, on the bar's own
		   duration, so the two arrive together. */
		.tip {
			--ride: calc(6px * (var(--raise) - 1) * (1 - var(--lift)));
			display: block;
			position: absolute;
			z-index: 1;
			bottom: calc(100% + 6px * (var(--raise) - 1) + 3px);
			left: 50%;
			translate: -50% var(--ride);
			padding: 1px 4px;
			border-radius: var(--r-pill);
			background: var(--panel);
			color: var(--ink-body);
			font-size: 1em;
			line-height: 1.2;
			white-space: nowrap;
			pointer-events: none;
			opacity: 0;
			transition:
				opacity var(--dur-hover) var(--ease),
				translate var(--dur-hover) var(--ease);
		}

		.slot:first-child .tip {
			left: 0;
			translate: 0 var(--ride);
		}

		.slot:last-child .tip {
			left: auto;
			right: 0;
			translate: 0 var(--ride);
		}

		.slot:global([data-crest]) .cell:global([data-landed]) + .tip {
			opacity: 1;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.cell,
		.tip {
			animation: none;
			transition: none;
		}
	}

	/* Under reduced motion the wave and the label stay, since they are where
	   the pointer is, and only their easing goes (above): the bars step to
	   each new height. There is no swell, so no `animationend` to wait for. */
	@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: reduce) {
		.cell {
			scale: 1 calc(1 + (var(--raise) - 1) * var(--lift));
		}

		.slot:global([data-crest]) .cell + .tip {
			opacity: 1;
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

	.basis {
		color: var(--ink-caption-dim);
	}

	/* The cells' colours, so a count reads as the bars it counts: the
	   strong verdict pair, which is the price colours' values. */
	.up {
		color: var(--verdict-bull-strong);
	}

	.down {
		color: var(--verdict-bear-strong);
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
	 * Below 768 the meter is the bars, and their names where they fit — which
	 * at eleven they do not on any phone — and nothing that restates them
	 * (Signal Read's compact card — see `TheRead.svelte`).
	 *
	 * - The tally goes, and the basis with it. Its job is to count "no data"
	 *   apart from neutral, and the bars do that themselves — an absent check
	 *   is an outline, a neutral one is filled — while the sentence states the
	 *   basis and the button's label still reads every count.
	 * - The link stays, as the one sign this is a way into the Signal Board,
	 *   but off a line of its own: it sits at the right of Signal Read's
	 *   eyebrow, which is otherwise empty. Positioned against `.read`, which
	 *   is `position: relative` at this width for the purpose. Still inside the
	 *   button, so tapping it opens the tab.
	 * - The names, if a meter this wide ever had room for them, are at the
	 *   11px floor (the container's size, set above).
	 */
	@media (max-width: 767px) {
		/* The meter is under the sentence here, so the zone reaches no higher
		   than the button does — 6px above the bars, inside the 7px gap below
		   the sentence and not over the text — and down over the band's 10px
		   of bottom padding instead, to its edge. No tally here, so the bars
		   are the button's last row. */
		.zone {
			padding: 6px 0 10px;
			margin: -6px 0 -10px;
		}

		/* The meter sits under the sentence here, 7px below its last line, and the
		   swell grows upward over it: 4× would paint 11px of the cell over the
		   text. 2× rises 6px and stays clear. The band is not taller for it. */
		.cell {
			--swell-peak: 2;
		}

		.meter {
			--raise: 2;
		}

		.tip {
			display: none;
		}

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
	}
</style>
