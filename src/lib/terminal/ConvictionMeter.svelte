<script lang="ts">
	import { tick } from 'svelte';
	import { groupOf, groupRuns, nameOf } from '$lib/domain/checkNames';
	import {
		BAND,
		BAND_COMPACT,
		cellBox,
		gapsTotal,
		groupSpans,
		placeOf,
		type MeterPlace
	} from '$lib/domain/meterCell';
	import { NAME_AT, crestAt, liftAt, nearness, scaleAt, type Span } from '$lib/domain/meterWave';
	import type { Read } from '$lib/domain/theRead';
	import { terminal } from '$lib/state/terminal.svelte';
	import { viewport } from '$lib/state/viewport.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		read: Read;
		/** The checks are still waiting on their inputs — see the terminal page. */
		pending?: boolean;
		/**
		 * A check to raise as the hover wave's crest, by full name: the one the
		 * sentence's pointer or focus is on (#200, `TheRead.svelte`), or the
		 * hovered/focused row in `SignalInspector` (#485).
		 */
		raised?: string;
		/**
		 * Stretch to fill a narrow container (320px `SignalInspector`, #485)
		 * rather than the horizontal band's fixed widths: matches hollow pills
		 * and the crest tip to `--panel-chrome`, drops the empty group row, and
		 * wraps the tally cleanly without clipping.
		 */
		fluid?: boolean;
		/**
		 * Draw the four group labels under the bars. Defaults to `!fluid`: in
		 * `SignalInspector` the groups headline the live 11-check breakdown right
		 * beneath the meter, so hiding the empty row avoids dead space.
		 */
		showGroups?: boolean;
		/**
		 * Called as the pointer's crest moves across the bars (`near >= NAME_AT`)
		 * and with `undefined` when the pointer leaves or drops below `NAME_AT`.
		 */
		onhover?: (name: string | undefined) => void;
	}

	let { read, pending = false, raised, fluid = false, showGroups, onhover }: Props = $props();
	const groupsShown = $derived(showGroups ?? !fluid);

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
	 * found. The names are learned by hovering, not read off a row: the bars
	 * carry a `title`, and the crest of the hover wave names itself (`.tip`).
	 * A row of the eleven names under the bars was dropped at the owner's
	 * request in October 2026 — it fitted at only a few widths and the band
	 * was widened to make room for it. What is under the bars now is four
	 * words, one a group (#199, owner, 14 November 2026): the bars are spaced
	 * into the groups their order always had — price, street, positioning,
	 * crowd — and each group is named where the four words fit (`.groups`).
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
	 * dropped the eyebrow in October 2026: the bars are their own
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
	 * Each cell's box, from the one table every meter draws from
	 * (`domain/meterCell.ts`): at both of the band's sizes, as custom
	 * properties the stylesheet picks between at 768, so the breakpoint stays
	 * the CSS's and the figures stay the table's. A bullish bar 22px tall
	 * ending 2px above the line, a bearish one starting 2px below it, a pill
	 * of 6px on it, filled or hollow; 15px bars below 768.
	 */
	function boxOf(place: MeterPlace): string {
		const wide = cellBox(place, BAND);
		const narrow = cellBox(place, BAND_COMPACT);
		return `--top: ${wide.top}px; --h: ${wide.height}px; --top-c: ${narrow.top}px; --h-c: ${narrow.height}px`;
	}

	/* The meter's own box at both sizes, from the same table. */
	const frame = `--meter-h: ${BAND.height}px; --meter-gap: ${BAND.gap}px; --group-gap: ${BAND.group}px; --meter-h-c: ${BAND_COMPACT.height}px; --meter-gap-c: ${BAND_COMPACT.gap}px; --group-gap-c: ${BAND_COMPACT.group}px; --bar: ${BAND.bar}px; --offset: ${BAND.offset}px; --pill: ${BAND.pill}px`;

	/*
	 * The groups (#199): runs of adjacent checks that share a group in
	 * `CHECK_GROUPS` (`domain/checkNames.ts`), read off the checks themselves,
	 * so the gaps fall where the groups change — after the fifth, seventh and
	 * tenth bars. A slot that opens a group (`data-opens`) takes the wider gap
	 * before it, 8px where the others are 4 (7 and 3 below 768).
	 */
	const runs = $derived(groupRuns(read.checks));
	const spans = $derived(groupSpans(BAND, runs));
	const opens = $derived(new Set(spans.slice(1).map((g) => g.start)));

	/*
	 * Each group's word, placed under its own bars from the same table: its
	 * left edge is its first bar's and its box ends at its last bar's, as cell
	 * widths plus pixels of gap (`groupSpans`), with the cell width the
	 * meter's width less every gap, shared by the cells. The last group is
	 * aligned to the meter's right edge instead, so "Crowd", wider than its one
	 * bar, ends where the meter does rather than hanging off the band. Only
	 * from 768, so only `BAND`'s figures. A run outside every group has no
	 * word.
	 */
	const words = $derived.by(() => {
		const total = gapsTotal(BAND, runs);
		const share = (cells: number) => `(100% - ${total}px) * ${cells / read.checks.length}`;
		return spans.flatMap((g, k) => {
			const group = groupOf(read.checks[g.start]);
			if (!group) return [];
			const last = k === spans.length - 1;
			return [
				{
					id: group.id,
					label: group.label,
					style: last
						? 'right: 0'
						: `left: calc(${share(g.left.cells)} + ${g.left.px}px); width: calc(${share(g.width.cells)} + ${g.width.px}px)`
				}
			];
		});
	});

	/*
	 * Marks a cell whose arrival has finished, so the hover wave (see `.tip`)
	 * waits for it rather than composing with it. Written on the element, not
	 * kept in state: the mark belongs to this mount of the cell, and a new
	 * symbol remounts the cells (pending, then settled), which clears it with
	 * no reset to remember. The keyframes' name is scoped by the compiler, so
	 * only its end is matched.
	 */
	function landed(e: AnimationEvent & { currentTarget: HTMLElement }) {
		if (e.animationName.endsWith('grow')) e.currentTarget.dataset.landed = '';
	}

	/*
	 * The hover wave: the pointer anywhere in the zone around the meter raises
	 * the bar whose column it is in, and that bar's neighbours by a falloff, to
	 * a height that follows how near the pointer is vertically: all of it
	 * within `PLATEAU` px above the meter and anywhere over the button (the
	 * meter, the tally and the link under them), fading to none at the zone's
	 * edge. The arithmetic
	 * is `domain/meterWave.ts`; this is the plumbing, and it is kept cheap.
	 *
	 * An event handler, not an effect: nothing here is state. The pointer is
	 * read on `pointermove`, at most one paint is queued per frame, and the
	 * paint writes a `--scale` on each slot and a `data-crest` on the one named
	 * — `scaleAt` turns each slot's lift into a scale in its own direction (a
	 * bullish bar up from the line, a bearish one down, a pill about it; the
	 * direction is the cell's origin) — so Svelte re-renders
	 * nothing and nothing is laid out. The geometry is measured once per visit
	 * (on the first paint after the pointer comes in) and forgotten when it
	 * leaves, scrolls or resizes, so the move handler reads no layout at all.
	 *
	 * Touch does nothing: a tap is a press of the button, and a raise left
	 * standing after it would be one nobody asked for. The CSS draws the lift
	 * only under `(hover: hover) and (pointer: fine)` in any case.
	 */
	let zone: HTMLElement;
	let button: HTMLElement;
	let meter: HTMLElement;
	let queued = 0;
	let x = 0;
	let y = 0;
	/* How far above the meter the wave still stands at full height. The button
	   is the rest of the plateau: the pointer on the meter, its tally or its
	   link is plainly on it. */
	const PLATEAU = 6;
	let box: { centres: number[]; core: Span; zone: Span } | undefined;
	const lifts: number[] = [];
	let pointerActive = false;
	let hoveredName: string | undefined;

	function notifyHover(next: string | undefined) {
		if (next === hoveredName) return;
		hoveredName = next;
		onhover?.(next);
	}

	function measure() {
		const centres = Array.from(meter.children, (cell) => {
			const r = cell.getBoundingClientRect();
			return r.left + r.width / 2;
		});
		const bars = meter.getBoundingClientRect();
		const foot = button.getBoundingClientRect();
		const outer = zone.getBoundingClientRect();
		return {
			centres,
			core: { top: bars.top, bottom: foot.bottom },
			zone: { top: outer.top, bottom: outer.bottom }
		};
	}

	function paint() {
		queued = 0;
		if (!meter) return;
		box ??= measure();
		const slots = meter.children as HTMLCollectionOf<HTMLElement>;
		const crest = crestAt(x, box.centres);
		const near = nearness(y, box.core, box.zone, PLATEAU);
		write(slots, crest, near);
		notifyHover(!pending && near >= NAME_AT ? read.checks[crest]?.name : undefined);
	}

	function write(slots: HTMLCollectionOf<HTMLElement>, crest: number, near: number) {
		for (let i = 0; i < slots.length; i++) {
			const verdict = read.meter[i];
			const scale = verdict ? scaleAt(placeOf(verdict), liftAt(i, crest, near)) : 1;
			if (lifts[i] !== scale) {
				lifts[i] = scale;
				slots[i].style.setProperty('--scale', String(scale));
			}
			slots[i].toggleAttribute('data-crest', i === crest && near >= NAME_AT);
		}
	}

	function track(e: PointerEvent) {
		if (e.pointerType === 'touch') return;
		pointerActive = true;
		x = e.clientX;
		y = e.clientY;
		if (!queued) queued = requestAnimationFrame(paint);
	}

	function settle() {
		cancelAnimationFrame(queued);
		queued = 0;
		pointerActive = false;
		box = undefined;
		const prevHover = hoveredName;
		notifyHover(undefined);
		if (!meter) return;
		const slots = meter.children as HTMLCollectionOf<HTMLElement>;
		if (!pending && raised && raised !== prevHover && read.meter.length) {
			const i = read.checks.findIndex((c) => c.name === raised);
			write(slots, Math.max(0, i), i < 0 ? 0 : 1);
		} else {
			write(slots, 0, 0);
		}
	}

	function forget() {
		box = undefined;
	}

	/*
	 * The crest raised from outside the meter: a check named in the sentence,
	 * under the pointer or the keyboard's focus there (#200), or a check row
	 * in `SignalInspector` (#485). The same write the hover makes, at full
	 * height on that one cell with its shoulders, so a reader sees which bar
	 * "MACD" is. Skipped while the pointer is actively driving the wave inside
	 * the meter zone, so the parent echoing `meterHover` back through `raised`
	 * never snaps the vertical nearness ramp.
	 */
	$effect(() => {
		const name = raised;
		const verdicts = read.meter;
		if (pending) {
			notifyHover(undefined);
			return;
		}
		if (pointerActive || !meter || !verdicts.length) return;
		const slots = meter.children as HTMLCollectionOf<HTMLElement>;
		const i = name ? read.checks.findIndex((c) => c.name === name) : -1;
		write(slots, Math.max(0, i), i < 0 ? 0 : 1);
	});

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
	Width is owned by CSS so the breakpoints can change it: 400 from 1280, 340
	from 768, full width below (see the styles).

	The zone around the button is where the hover wave listens (see `.zone`):
	the button plus the band's empty padding above it, so the pointer need not
	be on a bar for the meter to answer: the wave stands at full height
	from `PLATEAU` px above the meter down over the whole button. Outside the button, so the zone
	hovers and does not click — a press above the meter opens nothing. The
	button inside it is left unindented, so the zone did not rewrite every
	line of the meter.
-->
<span
	class="zone"
	class:fluid
	role="presentation"
	bind:this={zone}
	onpointermove={track}
	onpointerleave={settle}
>
<button type="button" class="conviction" bind:this={button} aria-label={summary} onclick={open}>
	<!--
		One slot per check, in check order, on the meridian (#196): a line
		across the meter's middle, a bullish check a bar above it, a bearish
		check a bar below it, a neutral check a grey pill on it and a check with
		no data the same pill hollow. Direction is position and colour repeats
		it. Each cell's place is `placeOf` and its box `cellBox`
		(`domain/meterCell.ts`), the table the rail's and the condensed bar's
		meters draw from too. Keyed by index rather than verdict so the cells
		update in place when the symbol changes instead of being destroyed and
		recreated.

		While loading the bars move rather than showing a settled state — the
		board is always the same eleven checks, and that is known before any of
		them answer, which is also why the slots are drawn straight away. Each
		slot is a grey pill on the line that grows and shrinks about it on its
		own periods, like rough water (`Skeleton` `variant="chop"`, the tables
		in `tokens.css`), each on its own as the blink is. The chop is
		symmetric about the line, so no frame of it is above or below and none
		implies a direction, and its greys sit below the neutral fill, so the
		handoff to the read is the faintest change on the band and never reads
		as a reading arriving then leaving. The rail's mini meter keeps the
		plain blink.

		The cells land on `--stagger-wave`, the beat the signal board in the
		drawer reads too: the two are the same eleven checks in the same order.
		Each bar grows out of the line in its own direction, overshoots and
		settles; each pill swells about the line and settles — see
		`@keyframes grow` for the crest, the overshoot and what keeps it from
		replaying.

		There is no row of the eleven names under the bars (owner's choice,
		October 2026): the slot's `title` carries the full name and the crest
		of the hover wave its short one, and the button's label reads every
		count. The bars are spaced into their four groups (`data-opens`, #199),
		and the groups are named in the row below.

		With a mouse near the meter the cells rise as a wave whose crest is the
		cell in the pointer's column, its neighbours by half and a quarter, the
		whole of it as high as the pointer is near (`.zone`, `--scale`), each
		cell in its own direction. The crest carries its short name (`.tip`),
		so a reader can find "MACD" by hovering, without waiting on the native
		title. The name is decorative — `aria-hidden`, since the button's label
		already reads every count — and the wave is drawn only once the read has
		settled, and on each cell only once its own arrival has ended.
	-->
	<span class="meter" style={frame} bind:this={meter}>
		{#each read.checks as check, i (i)}
			{@const place = placeOf(read.meter[i] ?? 'ABSENT')}
			<span
				class="slot"
				title={check.name}
				data-place={pending ? undefined : place}
				data-opens={opens.has(i) ? '' : undefined}
			>
				{#if pending}
					<span class="wait">
						<Skeleton
							width="100%"
							height="100%"
							radius="var(--r-bar)"
							variant="chop"
							step={i}
						/>
					</span>
				{:else}
					<span
						class="cell"
						data-place={place}
						style={boxOf(place)}
						style:animation-delay="calc(var(--stagger-wave) * {i})"
						onanimationend={landed}
					></span>
					<span class="tip" aria-hidden="true">{nameOf(check).label}</span>
				{/if}
			</span>
		{/each}
	</span>

	<!--
		The four groups' words (#199), each under its own bars. Decorative:
		the button's label already reads the counts, and a group is not a
		reading. The row's height is reserved from 768 whether or not the words
		fit, so the band is one height either side of the container query below
		and pending or settled; the words themselves are drawn only where the
		row is wide enough for all four (see `.groups`). Drawn while pending
		too: the slots are drawn straight away, and which group each belongs
		to is known before any check answers.
	-->
	{#if groupsShown}
		<span class="groups" aria-hidden="true">
			{#each words as w (w.id)}
				<span class="group" style={w.style}>{w.label}</span>
			{/each}
		</span>
	{/if}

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
	 * Where the hover wave listens: 12px above the meter, and the button.
	 *
	 * `nearness` gives the wave its full height on a plateau — 6px above the
	 * meter and everywhere over the button, tally and link included — and
	 * fades it to nothing over the 6px more up to this box's top edge. The
	 * zone's own box is what it measures, so the padding here is the reach.
	 * The button's -6px margins put its box 6px outside this one's content on
	 * every side, so the top is 12px of padding over the meter and the bottom
	 * 6px past the tally. It was 30px when the meter was a 6px row, with 32px
	 * or more of band above it; the 56px meridian (#196) makes the button the
	 * band's tallest thing at most widths, and the band then leaves 13px
	 * between its edge and the meter (measured 768 to 2560: 13 at 900, 1280–1599
	 * and from 1920, 17.2 at 1024 and 1280, more where the sentence takes three
	 * lines), so 12 is the reach that stays on band padding at every width: not
	 * over the island above, not the sentence, whose text stays selectable,
	 * and not the chart below. Padding taken back by an equal negative margin,
	 * so the band lays the meter out exactly where it did before the zone. A
	 * column, so the button keeps its own width from the rules below.
	 */
	.zone {
		flex: none;
		display: flex;
		flex-direction: column;
		padding: 12px 0 6px;
		margin: -12px 0 -6px;
	}

	.conviction {
		flex: none;
		width: 400px;
		display: flex;
		flex-direction: column;
		gap: 8px;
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

	/* 768–1279: the sentence needs the room. */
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
	 * The meridian: a line across the middle of a 56px box (40 below 768),
	 * eleven equal slots 4px apart (3 below 768), every cell absolutely placed
	 * against its slot from the table's figures (`boxOf`, `frame`). The box is
	 * the meter's whole height at rest, so laying it out is final: nothing the
	 * arrival or the hover draws changes it (see `@keyframes grow`).
	 */
	.meter {
		position: relative;
		display: flex;
		gap: var(--meter-gap);
		height: var(--meter-h);
		/* What a hollow cell is filled with, so the line does not show through
		   it: the surface the band is drawn on. */
		--meter-surface: var(--panel);
		/* The loading chop's ceiling: 4×, a 24px pill at its tallest, short of
		   the bars it stands in for. */
		--chop-peak: 4;
	}

	.meter::before {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: calc(50% - 0.5px);
		height: 1px;
		background: var(--meter-line);
	}

	.slot {
		position: relative;
		flex: 1;
		min-width: 0;
	}

	/* A slot that opens a group takes the group's gap before it, in place of
	   the cells' (#199): 8px where the cells are 4 apart, 7 and 3 below 768. */
	.slot[data-opens] {
		margin-left: calc(var(--group-gap) - var(--meter-gap));
	}

	/*
	 * The groups' words: Price, Street, Positioning, Crowd, in the small
	 * label (`.section-label`, #198), each from its group's first bar (the
	 * last ending at the meter's right edge; `words` in the script).
	 *
	 * The row is its own size container, so the query is on the meter's width
	 * and not the window's: the words are drawn only where CROWD, wider than
	 * its one bar and so overhanging the gap before it, still clears the end
	 * of POSITIONING by 4px. The words are monospaced, so that width is linear
	 * in the label's size — 30em and 19px, 349px at 11px and 382 at the wide
	 * step's 12.1 — and in ems the query follows the type step. The meter is
	 * 384px from 1280, where all four show (CROWD clears POSITIONING by 17px
	 * at 11px, 5 at 12.1), and 324 from 768 to 1279, where they would run
	 * together and none shows. Under the threshold the row keeps its height
	 * and is empty, all four words gone together, so it never shows three, a
	 * clipped one or two run together, and the band does not change height as
	 * the query flips. From 768 only; below it see the end.
	 */
	.groups {
		position: relative;
		display: block;
		height: 1lh;
		font-family: var(--font-num);
		font-size: var(--text-label);
		line-height: 1;
		color: var(--ink-label);
		container-type: inline-size;
	}

	.group {
		position: absolute;
		top: 0;
		white-space: nowrap;
		visibility: hidden;
	}

	@container (width >= calc(30em + 19px)) {
		.group {
			visibility: visible;
		}
	}

	/* The loading pill: the neutral cell's box, on the line. */
	.wait {
		position: absolute;
		left: 0;
		right: 0;
		top: calc(50% - var(--pill) / 2);
		height: var(--pill);
	}

	.cell {
		position: absolute;
		left: 0;
		right: 0;
		top: var(--top);
		height: var(--h);
		border-radius: var(--r-bar);
		/* Neutral: a reading that takes no side, a grey pill on the line —
		   opaque, so the line does not run through it. */
		background: var(--verdict-neutral);
		transform-origin: center;
		--peak: var(--wave-peak-pill);
		animation: grow var(--dur-wave) var(--ease-wave) backwards;
		/* A verdict that changes under a cell that is already drawn — a check
		   flipping as its input lands — takes its new place at once and
		   crosses over in colour. The animation's name does not change with
		   the place, so a flip never replays the arrival. */
		transition:
			background-color var(--dur-view) var(--ease),
			box-shadow var(--dur-view) var(--ease),
			scale var(--dur-hover) var(--ease);
	}

	/* A bar grows from its end nearest the line: up out of it, or down. */
	.cell[data-place='above'] {
		background: var(--verdict-bull-strong);
		transform-origin: center bottom;
		--peak: var(--wave-peak-bar);
	}

	.cell[data-place='below'] {
		background: var(--verdict-bear-strong);
		transform-origin: center top;
		--peak: var(--wave-peak-bar);
	}

	/* Absent is not neutral (rule 1): no reading, so no fill — the pill's
	   outline, over the surface so the line stops at its edge as it does at
	   a neutral's. */
	.cell[data-place='hollow'] {
		background: var(--meter-surface);
		box-shadow: inset 0 0 0 1px var(--verdict-absent);
	}

	/*
	 * The arrival. Each cell grows out of nothing on the line, past its
	 * height, and settles back: a bar from its end nearest the line, so a
	 * bullish bar rises out of the line and a bearish one hangs down from it,
	 * to 1.5× (`--wave-peak-bar`); a pill about its centre, to 2×
	 * (`--wave-peak-pill`). Eleven cells on `--stagger-wave` put the crest a
	 * beat further right on every frame, so the overshoot travels across the
	 * meter as the readings land — the answer arriving, drawn once (motion,
	 * rule 2).
	 *
	 * The crest is three cells wide because a cell's arrival lasts four beats
	 * (`--dur-wave`) and peaks at its middle, each half on `--ease-wave`: at
	 * the moment one cell peaks, the cell a beat behind is half-way down from
	 * its peak and the cell a beat ahead half-way up to its own, and the next
	 * pair out are at rest or not yet begun. Three in motion at each crest.
	 * 1.26s for eleven.
	 *
	 * Transform only — the individual `scale` — so the cell's box stays where
	 * the table put it and the overshoot is painted, not laid out. At 1.5× a
	 * 22px bar is 33px, 7px past the meter's box at the top or the bottom (4.5
	 * of a 15px bar below 768), over the band's padding, which has 13px or
	 * more to give; the band does not change height and the chart under it
	 * does not shift. No ancestor clips: neither the slot, the meter, the
	 * button nor the band sets `overflow`.
	 *
	 * It plays when the cells mount, and they mount only when the read
	 * settles — they live in the `{:else}` of `pending`, so a new symbol
	 * (pending, then settled) plays it again and a quote poll, which changes a
	 * verdict at most, does not.
	 */
	/* The curve is the animation's, which applies to each half in turn — not
	   set inside the keyframes, where a `var()` timing function is dropped and
	   each half quietly falls back to `ease`, a fast rise and a long tail. */
	@keyframes grow {
		from {
			scale: 1 0;
		}
		50% {
			scale: 1 var(--peak);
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
	 * the zone around the meter (`.zone`), the cell in its column is the
	 * crest and rises in its own direction — a bullish bar further up from the
	 * line, a bearish one further down, a pill swelling about it — to as much
	 * as `WAVE_RAISE` (1.4× a bar, short of the arrival's 1.5× peak; 2× a
	 * pill), the cells either side by half the crest's extra and the next pair
	 * out by a quarter. How much of that the wave takes follows the pointer's
	 * height: all of it from 6px above the meter down over the whole button,
	 * none at the zone's edge, linearly between (`domain/meterWave.ts`, which
	 * also turns each share into the `--scale` the handler writes). Every cell
	 * eases to its new scale on `--dur-hover`, so a pointer drawn across the
	 * meter pulls the wave along behind it. Same `scale` from the same origin
	 * as the arrival, so it is painted and nothing moves.
	 *
	 * The crest's short name, the meter's own label from `checkNames.ts`,
	 * sits in the half of its slot that its check leaves empty, 4px off the
	 * line: under the line for a bullish bar, over it for a bearish bar, over
	 * the pill for a neutral or hollow one — once the wave stands at half
	 * height or more (`NAME_AT`, `data-crest`). Above the bars, where it rode
	 * before the meridian, a raised bullish bar is 33px over the line and the
	 * band leaves 41px between the line and its top edge, so a name over it
	 * stood 10px out of the island (measured at 1440); in the empty half it
	 * stays inside the meter's box at every width. It does not ride the
	 * cell — the cell rises away from it — so only its opacity eases.
	 *
	 * Only where there is a mouse — `(hover: hover) and (pointer: fine)`, and
	 * the handler ignores touch.
	 *
	 * It waits for the arrival. While pending there is no cell and no label
	 * at all. Once settled, a cell rises only after its own arrival has ended
	 * (`data-landed`, set on `animationend`): both are `scale`, and a raise
	 * declared under a running arrival would be overridden by it and snap on
	 * at its last frame. A new hover never replays the arrival: the
	 * animation's name does not change, so nothing restarts it.
	 *
	 * The label is centred over its cell, and at the two ends aligned to the
	 * cell's outer edge instead, so "Trend" and "Retail" stay inside the
	 * meter rather than hanging off the band. Below 768 the meter is under
	 * the sentence and there is no room for a label, so a narrow desktop
	 * window gets the wave alone and the title for the name.
	 */
	/* Flat until the pointer is near; the zone's handler writes each slot's. */
	.slot {
		--scale: 1;
	}

	.tip {
		display: none;
	}

	/* `:global` for the attributes only: the compiler cannot see a mark set
	   from script, and would prune a selector it thinks matches nothing. */
	@media (hover: hover) and (pointer: fine) {
		.cell:global([data-landed]) {
			scale: 1 var(--scale);
		}

		.tip {
			display: block;
			position: absolute;
			z-index: 1;
			bottom: calc(50% + 4px);
			left: 50%;
			translate: -50% 0;
			padding: 1px 4px;
			border-radius: var(--r-tag);
			background: var(--meter-surface);
			color: var(--ink-body);
			font-size: 1em;
			line-height: 1.2;
			white-space: nowrap;
			pointer-events: none;
			opacity: 0;
			transition: opacity var(--dur-hover) var(--ease);
		}

		/* A pill swells about the line, so its name clears the pill's raise. */
		.slot[data-place='on'] .tip,
		.slot[data-place='hollow'] .tip {
			bottom: calc(50% + var(--pill) + 3px);
		}

		/* A bullish bar fills the upper half; its name takes the lower. */
		.slot[data-place='above'] .tip {
			bottom: auto;
			top: calc(50% + 4px);
		}

		.slot:first-child .tip {
			left: 0;
			translate: 0 0;
		}

		.slot:last-child .tip {
			left: auto;
			right: 0;
			translate: 0 0;
		}

		.slot:global([data-crest]) .cell:global([data-landed]) + .tip {
			opacity: 1;
		}
	}

	/* Reduced motion: the final geometry, still. No arrival, no easing. */
	@media (prefers-reduced-motion: reduce) {
		.cell,
		.tip {
			animation: none;
			transition: none;
		}
	}

	/* Under reduced motion the wave and the label stay, since they are where
	   the pointer is, and only their easing goes (above): the cells step to
	   each new scale. There is no arrival, so no `animationend` to wait for. */
	@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: reduce) {
		.cell {
			scale: 1 var(--scale);
		}

		.slot:global([data-crest]) .cell + .tip {
			opacity: 1;
		}
	}

	/*
	 * Two lines' height, whatever the tally. Since the meter became a 56px
	 * meridian (#196) the button is taller than the sentence beside it and
	 * sets the band's height, and a tally with "no data" and a basis is wider
	 * than the button and puts the link on a second line — so a foot sized to
	 * what it holds grew the band 18px as the read landed (measured at 1440,
	 * NVDA). Reserved, the band is one height pending and settled. Below 768
	 * the foot is out of flow (see the end).
	 */
	.foot {
		display: flex;
		align-items: baseline;
		align-content: flex-start;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 4px 12px;
		min-height: calc(2lh + 4px);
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
		color: var(--ink-label);
	}

	.basis {
		color: var(--ink-label);
	}

	/* The cells' colours, so a count reads as the bars it counts: the
	   strong verdict pair, cobalt and terracotta, never the price colours. */
	.up {
		color: var(--verdict-bull-text);
	}

	.down {
		color: var(--verdict-bear-text);
	}

	.absent {
		color: var(--ink-label);
	}

	/* Ink, brightening under the pointer (#446 A2). */
	.more {
		font-size: var(--text-label);
		color: var(--ink-secondary);
		white-space: nowrap;
		transition: color var(--dur-hover) var(--ease);
	}

	.conviction:hover .more {
		color: var(--ink-body);
	}

	/*
	 * Fluid mode for `SignalInspector` (#485): stretches cleanly to the 320px
	 * pane's content width with zero right-edge overflow, matches hollow pills
	 * and crest tips to `--panel-chrome`, and lets the tally wrap across lines
	 * when all five segments (including `no data` and `on N of 11`) are shown.
	 */
	.zone.fluid {
		width: 100%;
		min-width: 0;
	}

	.zone.fluid .conviction {
		width: auto;
		min-width: 0;
	}

	.zone.fluid .meter {
		--meter-surface: var(--panel-chrome);
	}

	.zone.fluid .foot {
		min-height: 0;
		gap: 4px 10px;
	}

	.zone.fluid .counts {
		flex-wrap: wrap;
		white-space: normal;
		row-gap: 2px;
		column-gap: 5px;
		min-width: 0;
		max-width: 100%;
	}

	.zone.fluid .counts > span {
		white-space: nowrap;
	}

	/*
	 * Below 768 the meter is the bars and nothing that restates them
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
	 * - The tally and the link keep the 11px floor (the button's size, set
	 *   above).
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

		/* The meridian at the card's size: 40px, 3px apart, 15px bars
		   (`BAND_COMPACT`). A bullish bar's overshoot is 4.5px above the box,
		   inside the 7px between it and the sentence. The card is `--raised`,
		   so a hollow cell is filled with it. */
		.meter {
			height: var(--meter-h-c);
			gap: var(--meter-gap-c);
			--meter-surface: var(--raised);
		}

		.cell {
			top: var(--top-c);
			height: var(--h-c);
		}

		.tip {
			display: none;
		}

		/* No group words on the card: the bars are the card's last row, and
		   the press covers the card. The gaps between groups stay. */
		.groups {
			display: none;
		}

		.slot[data-opens] {
			margin-left: calc(var(--group-gap-c) - var(--meter-gap-c));
		}

		.counts {
			display: none;
		}

		.foot {
			position: absolute;
			top: 9px;
			right: 14px;
		}

		/*
		 * The whole card takes the press (#189). The button is the bars here,
		 * 18px tall with the sentence 1px above and the range chips 5px below,
		 * so no area round the bars reaches the touch floor's 44 without the
		 * card growing. The link to the board already sits in the card's top
		 * corner, inside this button, so the press now covers what is between:
		 * the eyebrow, the sentence and the bars, all of which the board
		 * explains. Absolute against `.read`, which is `position: relative` at
		 * this width for the link; the button itself is not positioned.
		 */
		.conviction::after {
			content: '';
			position: absolute;
			inset: 0;
		}
	}
</style>
