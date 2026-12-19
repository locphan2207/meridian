<script lang="ts">
	import { onMount } from 'svelte';
	import { API } from '$lib/data/api';
	import type { SymbolView } from '$lib/data/view';
	import { nameOf } from '$lib/domain/checkNames';
	import { cellBox, placeOf, SHARE_ROW, SHARE_ROW_LINE, SHARE_SIGNALS } from '$lib/domain/meterCell';
	import type { QuoteView } from '$lib/domain/quote';
	import { CARD_FRAME, CARD_TYPE, cardStamp, moveLine, stanceLine } from '$lib/domain/shareCard';
	import { verdictWord } from '$lib/domain/signalBoard';
	import { cardFigure, signalsLine } from '$lib/domain/signalsCard';
	import type { Read } from '$lib/domain/theRead';
	import CardFooter from './CardFooter.svelte';
	import CardHeader from './CardHeader.svelte';
	import CardMeter from './CardMeter.svelte';
	import StanceScale from './StanceScale.svelte';
	import { loadFaces } from './text.svelte';

	/**
	 * The Signals card (#294): one name's eleven checks as the Signals tab
	 * reads them, at 1600 × 900, readable at the 390px X draws it in a phone's
	 * feed — no text under 28px (`CARD_TYPE_MIN`).
	 *
	 * The header (`CardHeader`), its line saying how many checks and on which
	 * close; the top band — "Signals *lean bullish*" at 54px over the stance
	 * scale (`StanceScale`) on the left, the meter (`CardMeter`, 640 × 104)
	 * and its tally on the right — over a rule; the eleven checks in two
	 * columns, six then five in the meter's order, each its meter cell, its
	 * card name (`checkNames.ts`), its verdict word and its figure; the foot
	 * (`CardFooter`). The positions are the owner's board of 22 November 2026
	 * (`project/Share-Signals-X.dc.html`), measured. No findings line: at a
	 * quarter size it could not be read.
	 *
	 * Nothing here is computed for the card. The rows are the page's
	 * `read.checks`, never `checks()` again — the rule the Signals tab
	 * follows, so a row's verdict and figure are the tab's: the word is
	 * `verdictWord`, the Signal Board's own, and the figure is the check's
	 * `value`, in `cardFigure`'s short form where the check's needs a word.
	 */
	interface Props {
		symbol: string;
		view: SymbolView | undefined;
		quote: QuoteView;
		read: Read;
		/** The profile names a logo; the plate is drawn only then, and only while it loads. */
		logo: boolean;
		/** The Signals tab's address for the name (`signalsUrl`). */
		url: string;
	}

	let { symbol, view, quote, read, logo, url }: Props = $props();

	onMount(loadFaces);

	const T = CARD_TYPE;
	const { x0: X0, x1: X1 } = CARD_FRAME;

	/** The stance line's size on this card's board, over the company card's 50. */
	const STANCE = 54;
	/** The meter's box: 640 × 104 from (896, 209); the band's rule under both at 386. */
	const METER_X = 896;
	const METER_Y = 209;
	const METER_W = X1 - METER_X;
	const RULE_Y = 386;

	/** The two columns of rows: 704px each, 64 apart; six rows of 58px from 396. */
	const COLUMNS = [X0, 832];
	const COL_W = 704;
	const PER_COLUMN = 6;
	const ROWS_TOP = 396;
	const ROW_H = 58;
	/** Within a column: the cell, the name, the verdict and the figure's right edge. */
	const NAME_X = 42;
	const VERDICT_X = 344;
	/** Within a row: the cell's box top, and the baselines the board measured. */
	const CELL_TOP = 10.5;
	const NAME_BASE = 39;
	const VERDICT_BASE = 37.5;
	const FIGURE_BASE = 40;

	const tone = (dir: 'up' | 'down' | undefined) => dir ?? 'flat';

	const line = $derived(
		signalsLine({
			name: quote.name,
			count: read.checks.length,
			basis: view?.basis,
			closeDate: view?.closeDate,
			at: view?.pricedAt,
			now: Date.now()
		})
	);

	const stance = $derived(stanceLine(read));
	const tally = $derived([
		{ n: read.bullishCount, word: 'bullish', tone: read.bullishCount ? 'bull' : 'flat' },
		{ n: read.bearishCount, word: 'bearish', tone: read.bearishCount ? 'bear' : 'flat' },
		{ n: read.neutralCount, word: 'neutral', tone: 'flat' },
		{ n: read.absentCount, word: 'no data', tone: 'flat' }
	]);

	/** Each check's row: its column, its top and what it prints — all the read's own. */
	const rows = $derived(
		read.checks.map((check, i) => {
			const place = placeOf(check.verdict);
			return {
				name: check.name,
				x: COLUMNS[i < PER_COLUMN ? 0 : 1],
				top: ROWS_TOP + (i % PER_COLUMN) * ROW_H,
				place,
				box: cellBox(place, SHARE_ROW),
				label: nameOf(check).card,
				verdict: check.verdict,
				word: verdictWord(check.verdict, check.failed),
				figure: cardFigure(check)
			};
		})
	);

	/** The cell's own 18px, centred on its 22px line. */
	const CELL_X = (SHARE_ROW_LINE - (SHARE_ROW.cell ?? 0)) / 2;

	const stamp = $derived(cardStamp({ basis: view?.basis, closeDate: view?.closeDate, at: view?.pricedAt, now: Date.now() }));
</script>

<svg data-share-card viewBox="0 0 1600 900" role="img" aria-label="{symbol} signals share card. {read.sentence}">
	<rect width="1600" height="900" class="surface" />

	<CardHeader
		{symbol}
		logo={logo ? API.logo(symbol) : undefined}
		{line}
		price={quote.last}
		move={moveLine(quote.changePct, quote.change)}
		tone={tone(quote.dir)}
	/>

	<!-- The top band: the stance and its scale; the meter and its tally. -->
	<text x={X0} y="267.8" font-size={STANCE} class="display"
		>{stance.lead} <tspan class="stance" data-tone={stance.tone}>{stance.stance}</tspan></text
	>
	<StanceScale step={read.step} stance={read.stance} x={X0} y={325.2} width={380} />
	<CardMeter meter={read.meter} x={METER_X} y={METER_Y} width={METER_W} scale={SHARE_SIGNALS} />
	<text x={METER_X} y="353" font-size={T.floor} class="secondary">
		{#each tally as t, i (t.word)}<tspan dx={i ? 26 : 0} class="num" data-tone={t.tone}>{t.n}</tspan><tspan>{` ${t.word}`}</tspan>{/each}
	</text>
	<rect x={X0} y={RULE_Y} width={X1 - X0} height="2" class="rule" />

	<!-- The eleven checks, six then five, in the meter's order. -->
	{#each rows as r (r.name)}
		{@const mid = r.top + CELL_TOP + SHARE_ROW.height / 2}
		<g data-check={r.name}>
			<rect x={r.x} y={mid - 1} width={SHARE_ROW_LINE} height="2" class="cell-line" />
			{#if r.place === 'hollow'}
				<rect
					x={r.x + CELL_X + 1}
					y={r.top + CELL_TOP + r.box.top + 1}
					width={(SHARE_ROW.cell ?? 0) - 2}
					height={r.box.height - 2}
					rx="2.5"
					stroke-width="2"
					class="cell hollow"
				/>
			{:else}
				<rect
					x={r.x + CELL_X}
					y={r.top + CELL_TOP + r.box.top}
					width={SHARE_ROW.cell}
					height={r.box.height}
					rx={r.place === 'on' ? 2.5 : 3}
					class="cell"
					data-place={r.place}
				/>
			{/if}
			<text x={r.x + NAME_X} y={r.top + NAME_BASE} font-size={T.line} class="ink">{r.label}</text>
			<text
				x={r.x + VERDICT_X}
				y={r.top + VERDICT_BASE}
				font-size={T.floor}
				font-weight={r.verdict === 'BULLISH' || r.verdict === 'BEARISH' ? 600 : 400}
				class="verdict"
				data-verdict={r.verdict}>{r.word}</text
			>
			<text
				x={r.x + COL_W}
				y={r.top + FIGURE_BASE}
				font-size={T.line}
				text-anchor="end"
				class="num figure"
				data-absent={r.verdict === 'ABSENT' || undefined}>{r.figure}</text
			>
			<rect x={r.x} y={r.top + ROW_H - 1} width={COL_W} height="1" class="row-rule" />
		</g>
	{/each}

	<CardFooter {url} {stamp} />
</svg>

<style>
	/* Text sits on its alphabetic baseline, as the board's measured baselines are. */
	svg :global(text) {
		font-family: var(--font-ui);
		fill: var(--ink-body);
		font-variant-numeric: tabular-nums;
	}

	.surface {
		fill: var(--panel);
	}

	text.display {
		font-family: var(--font-display);
	}

	text.num,
	tspan.num {
		font-family: var(--font-num);
	}

	.ink {
		fill: var(--ink-body);
	}

	.secondary {
		fill: var(--ink-secondary);
	}

	/* The tally's counts: the verdict pair, as the band's are. */
	tspan.num[data-tone='bull'] {
		fill: var(--verdict-bull-text);
	}

	tspan.num[data-tone='bear'] {
		fill: var(--verdict-bear-text);
	}

	/* The stance as the sentence sets it: italic, in its side's tone. */
	.stance {
		font-style: italic;
	}

	.stance[data-tone='bull'] {
		fill: var(--verdict-bull-text);
	}

	.stance[data-tone='bear'] {
		fill: var(--verdict-bear-text);
	}

	.stance[data-tone='ink'] {
		fill: var(--ink-body);
	}

	.rule,
	.row-rule {
		fill: var(--ink-line-faint);
	}

	/* A row's cell: the meter's four places at row size, so a row is traced to its bar. */
	.cell-line {
		fill: var(--meter-line);
	}

	.cell[data-place='above'] {
		fill: var(--verdict-bull-strong);
	}

	.cell[data-place='below'] {
		fill: var(--verdict-bear-strong);
	}

	.cell[data-place='on'] {
		fill: var(--verdict-neutral);
	}

	.cell.hollow {
		fill: none;
		stroke: var(--verdict-absent);
	}

	/* The two sides in their tone, set in 600; neutral and no data muted. */
	.verdict {
		fill: var(--ink-secondary);
	}

	.verdict[data-verdict='BULLISH'] {
		fill: var(--verdict-bull-text);
	}

	.verdict[data-verdict='BEARISH'] {
		fill: var(--verdict-bear-text);
	}

	.figure {
		fill: var(--ink-body);
	}

	.figure[data-absent] {
		fill: var(--ink-label);
	}
</style>
