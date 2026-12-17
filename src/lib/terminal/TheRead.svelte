<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import ConvictionMeter from './ConvictionMeter.svelte';
	import { glueTails, scaleLabel, type Read, type ReadPart } from '$lib/domain/theRead';
	import { terminal } from '$lib/state/terminal.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import { showSignal } from './drawer/SignalsTab.svelte';

	interface Props {
		read: Read;
		/** The checks are still waiting on their inputs — see the terminal page. */
		pending?: boolean;
		/**
		 * A control for the band's top-right corner — the page's Share button
		 * (#269). A slot rather than an import, so the terminal's components
		 * know nothing of `lib/share/`: the route composes the two.
		 */
		action?: Snippet;
	}

	let { read, pending = false, action }: Props = $props();

	/*
	 * The check the reader is on in the sentence, by full name: under the
	 * pointer or the keyboard's focus. It raises that check's bar on the meter
	 * and shows what the check found, the board's own line for it (#200).
	 * Pointer and focus are kept apart so a pointer leaving a name does not
	 * take the finding away from a name the keyboard is still on.
	 */
	let hovered = $state<string>();
	let focused = $state<string>();
	const active = $derived(hovered ?? focused);
	/* The sentence's parts with each check's trailing punctuation on it (#418). */
	const parts = $derived(glueTails(read.parts));
	const findings = $derived(new Map(read.checks.map((c) => [c.name, c.detail])));

	/*
	 * Where the active check's finding card sits, in the sentence's box: under
	 * the check's first line. The card is drawn beside the paragraph, not in
	 * it, because below 768 the paragraph is clamped to three lines and clips
	 * what overflows it — a card inside would be cut off on the last line.
	 */
	let anchor = $state<{ left: number; top: number }>();
	let sentenceEl = $state<HTMLParagraphElement>();

	function place(e: Event) {
		const box = (e.currentTarget as HTMLElement).getClientRects()[0];
		const from = sentenceEl?.getBoundingClientRect();
		if (box && from) anchor = { left: box.left - from.left, top: box.bottom - from.top + 4 };
	}

	/*
	 * Below 768 the sentence is cut after three lines (owner, 20 November
	 * 2026), the whole of it still in the DOM. A named check cut away with it
	 * is a button nobody can see, so it leaves the tab order while it is
	 * clipped — and returns when the width does and the sentence fits.
	 */
	$effect(() => {
		const el = sentenceEl;
		if (!el) return;
		parts;
		const sync = () => {
			const limit = el.getBoundingClientRect().top + el.clientHeight;
			const cut = el.scrollHeight > el.clientHeight + 1;
			for (const b of el.querySelectorAll<HTMLButtonElement>('button.check')) {
				const clipped = cut && b.getClientRects()[0].top >= limit - 1;
				if (clipped) b.tabIndex = -1;
				else b.removeAttribute('tabindex');
			}
		};
		sync();
		const ro = new ResizeObserver(sync);
		ro.observe(el);
		return () => ro.disconnect();
	});

	/* Where the stance's mark sits, 0 to 1 from the bearish end; none without a step. */
	const at = $derived(read.step === undefined ? undefined : (read.step + 3) / 6);

	/*
	 * A named check opens the Signal Board at its row: the tab, then the row
	 * brought into view and focused (`showSignal`). By click, Enter or a tap —
	 * nothing here waits on a hover.
	 */
	async function open(name: string) {
		terminal.selectTab('signals');
		await tick();
		if (!showSignal(name)) requestAnimationFrame(() => showSignal(name));
	}
</script>

<!--
	The signature band. Same eyebrow-over-sentence pattern as ViewHeader, but
	with the conviction meter on the right, so it stays its own component.
-->
<section class="read island">
	<div class="copy">
		<div class="eyebrow-row">
			<span class="eyebrow">Signal Read</span>
			{#if action}
				<div class="action">{@render action()}</div>
			{/if}
		</div>
		{#if pending}
			<!--
				The settled sentence for an unanswered read is "X has nothing to read
				yet — no check has an input", which is exactly right for a name too
				thinly covered to read and wrong for one that is simply still
				loading. Both produced it, because both reach `read()` with every
				check ABSENT. The flag is what separates them, and the placeholder
				is two lines, the height the sentence holds (see below), so the band
				does not change height when the sentence lands.
			-->
			<p class="sentence loading">
				<Skeleton width="88%" height="14px" />
				<Skeleton width="54%" height="14px" />
			</p>
		{:else}
			<!--
				The sentence in its parts (`read().parts`), joined exactly as
				`sentence` is. The stance is the answer, so it is set apart:
				italic, in its side's text tone. Each named check is a button onto
				its row on the Signal Board, dotted-underlined, and while the
				pointer or focus is on it the bar it names rises on the meter and
				its finding shows under it. The basis is a qualifier, in the label
				ink. On one line in the markup, because whitespace between the
				parts would be drawn: each part carries its own spaces.

				The finding sits inside its button so the button stays a child of
				the paragraph, among its words (#189 exempts a control in a
				sentence from the target size); `aria-hidden`, and read out as the
				button's description instead of a second name.
			-->
			<div class="sentence-box">
			{#snippet named(part: Extract<ReadPart, { kind: 'check' }>, i: number)}<button type="button" class="check" aria-describedby={active === part.check ? `read-finding-${i}` : undefined} onpointerenter={(e) => { if (e.pointerType !== 'touch') { hovered = part.check; place(e); } }} onpointerleave={() => (hovered = undefined)} onfocus={(e) => { focused = part.check; place(e); }} onblur={() => (focused = undefined)} onclick={() => open(part.check)}>{part.text}</button>{/snippet}
			<p class="sentence" bind:this={sentenceEl}>{#each parts as part, i (i)}{#if part.kind === 'stance'}<em class="stance" data-tone={part.tone}>{part.text}</em>{:else if part.kind === 'check'}{#if part.tail}<span class="glue">{@render named(part, i)}{part.tail}</span>{:else}{@render named(part, i)}{/if}{:else if part.kind === 'basis'}<span class="basis">{part.text}</span>{:else}{part.text}{/if}{/each}</p>
			{#if anchor && active && findings.get(active)}
				<span class="finding" id="read-finding-{parts.findIndex((p) => p.kind === 'check' && p.check === active)}" aria-hidden="true" style:left="{anchor.left}px" style:top="{anchor.top}px">{findings.get(active)}</span>
			{/if}
			</div>
		{/if}

		<!--
			The stance scale, from 768: the seven steps `stepFor` counts, from
			strongly bearish to strongly bullish, the middle (evenly split)
			taller, and the mark — the meridian's ring with its line through it —
			on this read's step. No step, no scale ("are neutral", "not yet
			readable", and while pending), but the row keeps its height, so the
			band is one height pending and settled.
		-->
		<div class="scale-row">
			{#if !pending && at !== undefined && read.step !== undefined}
				<span class="end">bearish</span>
				<span class="scale" role="img" aria-label={scaleLabel(read.stance, read.step)}>
					<span class="track"></span>
					{#each [0, 1, 2, 3, 4, 5, 6] as k (k)}
						<span class="tick" class:mid={k === 3} style:left="{(k / 6) * 100}%"></span>
					{/each}
					<span class="mark" data-tone={read.step > 0 ? 'bull' : read.step < 0 ? 'bear' : 'ink'} style:left="{at * 100}%"></span>
				</span>
				<span class="end">bullish</span>
			{/if}
		</div>
	</div>

	<div class="meter-room" class:acts={!!action}>
		<ConvictionMeter {read} {pending} raised={pending ? undefined : active} />
	</div>
</section>

<style>
	.read {
		position: relative;
		flex: none;
		display: flex;
		align-items: center;
		gap: 28px;
		padding: 13px 14px 14px;
		font-size: var(--text-read);
	}

	/*
	 * The corner control (#269). From 768 it is the band's top-right corner,
	 * the board's 14px in, and the meter starts under it (the board's room
	 * above the meter), so the two never share a pixel. Below 768 the card's
	 * top-right corner is the meter's "Signal Board →", so the control sits in
	 * the eyebrow's row instead, beside "Signal Read", without making the row
	 * taller — and over the card's press, so a tap on it is its own. Above
	 * the drawer's stuck tab bar (2) too, which the open panel overlaps.
	 */
	.eyebrow-row {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.meter-room {
		display: contents;
	}

	@media (min-width: 768px) {
		.action {
			position: absolute;
			z-index: 3;
			top: 14px;
			right: 14px;
		}

		.meter-room.acts {
			display: block;
			flex: none;
			padding-top: 40px;
		}
	}

	@media (max-width: 767px) {
		.action {
			position: relative;
			z-index: 3;
			margin: -6px 0;
		}
	}

	/* A container, so the sentence's reserved height can follow the column's
	   width in ems (below). */
	.copy {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
		container-type: inline-size;
	}

	.eyebrow {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.sentence-box {
		position: relative;
	}

	.sentence {
		margin: 0;
		font-family: var(--font-display);
		font-size: 1em;
		line-height: 1.16;
		letter-spacing: -0.012em;
		text-wrap: pretty;
		/* Two lines' height at every width: with eleven checks most sentences
		   wrap, and a band sized for one would grow when the read lands and
		   push the chart down. */
		min-height: 2lh;
	}

	/*
	 * Three lines' height where the column is narrower than 29em of the
	 * sentence's own size.
	 *
	 * The sentences the checks produce run 115 to 135 characters, and 29em is
	 * about where they stop fitting two lines. Measured for AAPL, NVDA, JPM and
	 * SPY (#195): at 1660 the 28px sentence (30.8 on the wide step) has 640px,
	 * 21em, and takes three; at 1920 it has 900px, 29em, and takes two, as it
	 * does at 1440 at 24px. Main already wrapped to three at 1600 and 1660 and
	 * grew the band when the read landed; a box sized for the lines it will
	 * hold is what keeps the chart where it is. The longest sentences take a
	 * fourth line at the 1600 edge alone. Below 768 the card keeps its two
	 * lines' box, as it was drawn.
	 */
	@media (min-width: 768px) {
		@container (width < 29em) {
			.sentence {
				min-height: 3lh;
			}
		}
	}

	/*
	 * On a phone the sentence is cut after three lines, ending in an ellipsis
	 * (owner, 20 November 2026): the drawer's tabs have to start on the first
	 * screen, and the sentence's length is live data — a fourth line is 25px
	 * the budget does not have. The full sentence is still in the DOM, so it is
	 * all read aloud, and the Signals tab draws it whole.
	 */
	@media (max-width: 767px) {
		.sentence:not(.loading) {
			display: -webkit-box;
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 3;
			line-clamp: 3;
			overflow: hidden;
		}
	}

	/*
	 * The sentence's parts (#200). The stance is the answer: italic, and in
	 * its side's text tone through the verdict tokens, the tally's colours —
	 * "are evenly split", "are neutral" and "not yet readable" take no side
	 * and stay in the sentence's ink. The basis qualifies the answer and is
	 * set in the label ink.
	 */
	.stance {
		font-style: italic;
	}

	.stance[data-tone='bull'] {
		color: var(--verdict-bull-text);
	}

	.stance[data-tone='bear'] {
		color: var(--verdict-bear-text);
	}

	.basis {
		color: var(--ink-label);
	}

	/*
	 * A button is an inline-block whatever `display` says, so the line may
	 * break between it and the comma after it. The check and that punctuation
	 * share this span, which cannot break (#418). The span's `nowrap` is inherited by
	 * the button's own text, so `.check` sets `white-space: normal` to let a
	 * multi-word name still wrap as it did.
	 */
	.glue {
		white-space: nowrap;
	}

	/*
	 * A named check: a word in the sentence that is also a button onto its
	 * row on the board, so it keeps the sentence's face and size and is told
	 * apart by a dotted underline alone. Inline, among the words; the
	 * keyboard's ring is the global `:focus-visible`.
	 */
	.check {
		white-space: normal;
		position: relative;
		display: inline;
		margin: 0;
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		letter-spacing: inherit;
		text-align: inherit;
		text-decoration: underline dotted var(--ink-mark-faint);
		text-decoration-thickness: 1px;
		text-underline-offset: 0.18em;
		cursor: pointer;
	}

	.check:hover,
	.check:focus-visible {
		text-decoration-color: var(--ink-body);
	}

	/*
	 * The check's finding — the board's line for it — under the name while
	 * the pointer or focus is on it. A card that floats over the band, so the
	 * band never changes height for it; out of flow, so the underline does not
	 * reach it. It appears, it does not animate (motion: nothing new moves).
	 */
	.finding {
		position: absolute;
		z-index: 3;
		width: max-content;
		max-width: min(320px, 70vw);
		padding: 6px 9px;
		border-radius: var(--r-chip);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--ink-line-strong);
		color: var(--ink-body);
		font-family: var(--font-ui);
		font-size: var(--text-caption);
		font-style: normal;
		line-height: 1.4;
		letter-spacing: 0;
		white-space: normal;
		text-align: left;
		pointer-events: none;
	}

	/*
	 * The stance scale (#200): a 198px line with seven ticks, the middle one
	 * taller, "bearish" and "bullish" at its ends in the label ink, and the
	 * mark on this read's step — a ring with a bar through it, the meridian,
	 * in the stance's tone. One row's height whether or not it draws, so the
	 * band does not change as the read lands or a stance loses its step.
	 * From 768 only.
	 */
	.scale-row {
		display: flex;
		align-items: center;
		gap: 12px;
		height: 16px;
		margin-top: 6px;
		font-family: var(--font-ui);
		font-size: var(--text-caption);
		line-height: 1;
		color: var(--ink-label);
	}

	.scale {
		position: relative;
		flex: none;
		width: 198px;
		height: 16px;
	}

	.track {
		position: absolute;
		left: 0;
		right: 0;
		top: 7.5px;
		height: 1px;
		background: var(--meter-line);
	}

	.tick {
		position: absolute;
		top: 5px;
		width: 1px;
		height: 6px;
		margin-left: -0.5px;
		background: var(--ink-mark-faint);
	}

	.tick.mid {
		top: 3px;
		height: 10px;
	}

	.mark {
		position: absolute;
		top: 1px;
		width: 14px;
		height: 14px;
		translate: -50% 0;
		border: 1.5px solid currentColor;
		border-radius: 50%;
		background: var(--panel);
		color: var(--ink-body);
	}

	.mark::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: 4.75px;
		height: 1.5px;
		background: currentColor;
	}

	.mark[data-tone='bull'] {
		color: var(--verdict-bull-text);
	}

	.mark[data-tone='bear'] {
		color: var(--verdict-bear-text);
	}

	/* Two placeholder lines in the same two-line box, so the band keeps its
	   height and the chart below it does not shift when the read arrives. */
	.sentence.loading {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		justify-content: center;
		gap: 7px;
	}

	/* Right rail collapses below 1600; the sentence steps down with it, to
	   24px from 1024 (two lines at 1440 for every name measured, #195) and to
	   21 on a tablet, which the lift makes the 22 it was. */
	@media (max-width: 1599px) {
		.read {
			font-size: calc(24px * var(--type-scale) + var(--type-lift));
		}
	}

	@media (max-width: 1023px) {
		.read {
			font-size: calc(21px * var(--type-scale) + var(--type-lift));
		}
	}

	/*
	 * Below 768 Signal Read becomes a compact stacked card: the eyebrow, the
	 * sentence in two lines, then the meter's bars full width beneath it.
	 *
	 * On a phone the band is not what the screen is for. The drawer is — the
	 * figures, the headlines, the evidence — and at 206px Signal Read took a
	 * quarter of an iPhone and left three rows of Overview above the bottom bar.
	 * So the sentence stays, in the display face, because it is the product
	 * speaking, but at body size, which is two lines at 360 for the sentences
	 * the checks produce; the meter keeps every bar over its name and drops the
	 * lines that restate it (see `ConvictionMeter`). The block is ~110px at 390, from 206.
	 */
	@media (max-width: 767px) {
		.read {
			position: relative;
			flex-direction: column;
			align-items: stretch;
			gap: 7px;
			padding: 9px 14px 10px;
		}

		/*
		 * And a card (#193): below 768 the views run edge to edge and only
		 * cards are rounded, and this is the card — on `--raised`, inset from
		 * the edges, no rule under it. It was a band on the accent wash, which
		 * `--header-wash` retired with.
		 */
		/*
		 * Its edge on the page's left edge, the edge the quote's text, the
		 * range track and the drawer's card start on, and its text one beat
		 * in. The text keeps the 342px it had at 390 (10px of margin, 14 of
		 * padding), the width the three-line box below was measured at. The
		 * quote's padding is the beat above it, the range chips' margin the
		 * beat below.
		 */
		.read {
			margin: 0 var(--phone-gutter);
			padding: var(--phone-gap);
			background: var(--raised);
			border-radius: var(--r-tile);
			box-shadow: none;
		}

		/* About 19px on a 25px line (#209). */
		.read {
			font-size: var(--text-read-card);
		}

		.sentence {
			line-height: 1.32;
		}

		.copy {
			gap: 4px;
		}

		/*
		 * Three lines' height on the card, pending and settled: the sentences
		 * the checks produce take three lines at 390 for most names, and a box
		 * sized for two grew the card 20px as the read landed and moved the
		 * drawer under it. The scale is not drawn on the card.
		 */
		.sentence {
			min-height: 3lh;
		}

		.scale-row {
			display: none;
		}

		/* Over the card's press (`ConvictionMeter`'s `.conviction::after`,
		   #219), so a tap on a named check opens the board at its row, not at
		   its top; the rest of the card still opens the board. */
		.check {
			z-index: 1;
		}

	}
</style>
