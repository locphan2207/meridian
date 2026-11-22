<script lang="ts">
	import { onMount } from 'svelte';
	import { API, type ApiBar, type ApiEarningsPrint } from '$lib/data/api';
	import type { SymbolView } from '$lib/data/view';
	import { chartWindow, positions } from '$lib/domain/chart';
	import { earningsMarks, groupMarks, meanAt, priceDomain, ticksClearOfTag, type MeanId } from '$lib/domain/chartOverlays';
	import { NONE, num } from '$lib/domain/format';
	import { SHARE_COMPANY } from '$lib/domain/meterCell';
	import { barScale } from '$lib/domain/overview';
	import { performance as performanceOf, statistics, type PerformanceRow, type QuoteView } from '$lib/domain/quote';
	import {
		CARD_TYPE,
		cardCaption,
		cardRows,
		cardStamp,
		cardTicks,
		cardTickStep,
		identityLine,
		MATCHED_ROW,
		moveLine,
		stanceLine,
		type CardRange
	} from '$lib/domain/shareCard';
	import type { Read } from '$lib/domain/theRead';
	import CardFooter from './CardFooter.svelte';
	import CardHeader from './CardHeader.svelte';
	import CardMeter from './CardMeter.svelte';
	import { faces, loadFaces, textWidth, token, type TextFont } from './text.svelte';

	/**
	 * The company card (#269, revised for the feed by #291): a name as the
	 * terminal shows it, at 1600 × 900, readable at the 390px X draws it in a
	 * phone's feed — no text under 28px (`CARD_TYPE_MIN`).
	 *
	 * The header (`CardHeader`); the stance line, the meter (`CardMeter`) and
	 * the tally on the left; five Performance rows on the right; the chart
	 * across the width under both; the foot (`CardFooter`). The positions below
	 * are the owner's boards of 22 November 2026
	 * (`project/Share-Company-X.dc.html` and its `-3M` twin), measured: the
	 * geometry of a fixed-size image, as the meter's are in `meterCell.ts`, not
	 * the UI's type ramp. Every colour and face is a token, by class, and
	 * `cardPng` resolves them when copying.
	 *
	 * **No stance scale** (owner, 22 November 2026): the Signals card carries
	 * it. The left column is set against the right one instead — the stance
	 * line's capitals stand level with "Today", the tally sits on "1 year"'s
	 * baseline, and the meter (`SHARE_COMPANY`, 128px) is centred between
	 * them, so the gaps above and below it are equal.
	 *
	 * Nothing here is computed for the card. The stance is the page's `Read`
	 * (never `checks()` again); the meter is `meterCell`'s boxes; the chart is
	 * `domain/chart.ts` and `domain/chartOverlays.ts` over the bars the page
	 * folded the live price into, with the means the toolbar has on; the rows
	 * are `performance()` on `barScale`; the cap and P/E are `statistics()`,
	 * as Overview prints them; the caption is the toolbar's readout over the
	 * card's range (`cardCaption`), which is the marked row's window.
	 *
	 * Cut by #291, against #269: the eyebrows, the sentence, the check names
	 * under the meter, the 52-week range, the analysts, the key figures, the
	 * 5-session and vs-S&P rows, the means' values and the header's wordmark;
	 * and since, the stance scale.
	 */
	interface Props {
		symbol: string;
		view: SymbolView | undefined;
		quote: QuoteView;
		read: Read;
		/** The profile names a logo; the plate is drawn only then, and only while it loads. */
		logo: boolean;
		range: CardRange;
		/** The card range's bars with the live price folded in (`withLatest`), as the chart's are. */
		bars: ApiBar[] | undefined;
		/** The means the toolbar has on: each one's series and its chip. */
		means: { id: MeanId; series: Map<string, number>; chip: string }[];
		prints?: ApiEarningsPrint[];
		history?: ApiBar[];
		hour?: string;
		/** The terminal's address for the name. */
		url: string;
	}

	let { symbol, view, quote, read, logo, range, bars, means, prints, history, hour, url }: Props = $props();

	const gradient = $props.id();

	onMount(loadFaces);

	const T = CARD_TYPE;

	/* ---- Faces, for measuring ------------------------------------------ */

	const families = $derived(faces.ready ? { ui: token('--font-ui'), num: token('--font-num') } : { ui: '', num: '' });
	const ui = (size: number, weight = 400): TextFont => ({ family: families.ui, size, weight });
	const mono = (size: number, weight = 400): TextFont => ({ family: families.num, size, weight });
	/** `textWidth`, re-read when the faces land. */
	const w = (text: string, font: TextFont) => (faces.ready ? textWidth(text, font) : 0);

	/* ---- The frame (the boards' measurements) -------------------------- */

	const X0 = 64;
	const X1 = 1536;
	const LEFT_W = 908;
	const RX = 1036; // Performance's left edge

	const tone = (dir: 'up' | 'down' | undefined) => dir ?? 'flat';

	/* ---- Header -------------------------------------------------------- */

	const stats = $derived(statistics(view));
	const stat = (k: string) => {
		const t = stats.find((x) => x.k === k);
		return t?.failed ? 'Unavailable' : (t?.v ?? NONE);
	};
	const line = $derived(identityLine(quote.name, stat('Market cap'), stat('P/E trailing')));

	/* ---- Signals ------------------------------------------------------- */

	const stance = $derived(stanceLine(read));
	const tally = $derived([
		{ n: read.bullishCount, word: 'bullish', tone: read.bullishCount ? 'up' : 'flat' },
		{ n: read.bearishCount, word: 'bearish', tone: read.bearishCount ? 'down' : 'flat' },
		{ n: read.neutralCount, word: 'neutral', tone: 'flat' },
		{ n: read.absentCount, word: 'no data', tone: 'flat' }
	]);

	/* ---- Performance --------------------------------------------------- */

	const rows = $derived(cardRows(performanceOf(view).horizons));
	const marked = $derived(MATCHED_ROW[range]);
	const scale = $derived(barScale(rows.map((r) => r.value)));
	const valueOf = (r: PerformanceRow) => (r.failed ? 'Unavailable' : r.v);
	const labelW = $derived(Math.max(0, ...rows.map((r) => w(r.k, ui(T.floor, r.k === marked ? 600 : 400)))));
	const valueW = $derived(Math.max(0, ...rows.map((r) => w(valueOf(r), mono(T.line, 600)))));
	const trackX = $derived(RX + labelW + 22);
	const trackW = $derived(Math.max(1, X1 - valueW - 22 - trackX));
	const zeroX = $derived(trackX + (scale.zero / 100) * trackW);
	/** Each row's label baseline: 59px apart from 244.5; its bar's middle 9px above. */
	const rowBase = (i: number) => 244.5 + i * 59;
	const BAR = 18;

	/* ---- The signals column, set against the rows ----------------------- */

	/** Cap height per em, measured on both faces at card size: Onest's "T" and Newsreader's "S" stand 0.7em. */
	const CAP = 0.7;
	/** The stance line's baseline: its capitals' tops level with the "Today" row's. */
	const STANCE_Y = rowBase(0) - CAP * T.floor + CAP * T.stance;
	/** The tally's baseline: the "1 year" row's. */
	const TALLY_Y = rowBase(4);
	/** The meter's box, its line midway between the stance's baseline and the tally's capitals. */
	const METER_Y = (STANCE_Y + TALLY_Y - CAP * T.floor) / 2 - SHARE_COMPANY.height / 2;

	/** A bar from zero, rounded on its far end only, as the Overview row draws it. */
	function barPath(mid: number, value: number | undefined): string | undefined {
		const place = scale.place(value);
		if (!place) return undefined;
		const width = place.width > 0 ? Math.max(4, (place.width / 100) * trackW) : 0;
		if (!width) return undefined;
		const top = mid - BAR / 2;
		const r = Math.min(5, width);
		if (place.side === 'up') {
			const x1 = zeroX + width;
			return `M${zeroX},${top}H${x1 - r}A${r},${r} 0 0 1 ${x1},${top + r}V${top + BAR - r}A${r},${r} 0 0 1 ${x1 - r},${top + BAR}H${zeroX}Z`;
		}
		const x0 = zeroX - width;
		return `M${zeroX},${top}H${x0 + r}A${r},${r} 0 0 0 ${x0},${top + r}V${top + BAR - r}A${r},${r} 0 0 0 ${x0 + r},${top + BAR}H${zeroX}Z`;
	}

	/* ---- The chart ----------------------------------------------------- */

	const caption = $derived(cardCaption(range, bars));

	/** The chart box: 1472 × 236 at (64, 571), drawn at 1:1; the plot is 1322 wide, the axis right of it. */
	const CHART_Y = 571;
	const CW = 1472;
	const PLOT_W = 1322;
	const TOP = 48;
	const BOTTOM = 228;

	const points = $derived(chartWindow(bars, range));
	const xs = $derived(positions(points, range));
	const meanLines = $derived(means.map((m) => ({ id: m.id, values: meanAt(points, m.series) })));
	const bounds = $derived(
		priceDomain(
			points.map((b) => b.close),
			meanLines.flatMap((m) => m.values)
		)
	);
	const xAt = (f: number) => f * PLOT_W;
	const yAt = (v: number) => TOP + ((bounds.hi - v) / (bounds.hi - bounds.lo)) * (BOTTOM - TOP);
	const coords = $derived(points.map((b, i) => [xAt(xs[i]), yAt(b.close)] as const));
	const pricePath = $derived(coords.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(''));
	const area = $derived(
		coords.length
			? `${pricePath}L${coords[coords.length - 1][0].toFixed(1)},${BOTTOM}L${coords[0][0].toFixed(1)},${BOTTOM}Z`
			: ''
	);
	const last = $derived(points[points.length - 1]);
	const up = $derived(last !== undefined && points[0] !== undefined && last.close >= points[0].close);

	const meanPath = (values: (number | undefined)[]) => {
		let d = '';
		let pen = false;
		values.forEach((v, i) => {
			if (v === undefined) {
				pen = false;
				return;
			}
			d += `${pen ? 'L' : 'M'}${xAt(xs[i]).toFixed(1)},${yAt(v).toFixed(1)}`;
			pen = true;
		});
		return d;
	};

	/** Every $50 on AAPL's year, $25 on its shorter ranges: the finest round step whose 28px labels stay apart. */
	const yTicks = $derived(cardTicks(bounds.lo, bounds.hi, cardTickStep((BOTTOM - TOP) / (bounds.hi - bounds.lo))));
	const TAG_H = 38;
	const tagY = $derived(last ? yAt(last.close) : undefined);
	const tickLabels = $derived(tagY === undefined ? yTicks : ticksClearOfTag(yTicks, yAt, tagY, TAG_H / 2 + 14));
	const tagText = $derived(last ? num(last.close) : '');
	const tagW = $derived(Math.max(144, w(tagText, mono(T.floor, 600)) + 24));

	const marks = $derived(earningsMarks(prints, points, history, hour).map((m) => ({ ...m, x: xAt(xs[m.index]) })));
	const BADGE = 32;
	const badges = $derived(groupMarks(marks, BADGE + 4).map((g) => g[g.length - 1]));

	/** The key on the caption's line, set from the right edge: a dash for each mean the toolbar has on, then the prints' badge. The means' values are not on the card (#291). */
	const keys = $derived.by(() => {
		type Key = { kind: 'mean'; id: MeanId; swatch: number; label: string } | { kind: 'earnings'; swatch: number; label: string };
		const items: Key[] = means.map((m) =>
			m.id === 'mean20'
				? { kind: 'mean', id: m.id, swatch: 40, label: '20-day' }
				: { kind: 'mean', id: m.id, swatch: 44, label: '200-day' }
		);
		if (marks.length) items.push({ kind: 'earnings', swatch: 30, label: 'Earnings' });
		const widths = items.map((k) => k.swatch + 10 + w(k.label, ui(T.floor)));
		let x = X1 - widths.reduce((a, b) => a + b, 0) - 28 * Math.max(0, items.length - 1);
		return items.map((k, i) => {
			const at = x;
			x += widths[i] + 28;
			return { ...k, x: at, end: at + widths[i] };
		});
	});

	/* ---- The foot ------------------------------------------------------ */

	const stamp = $derived(cardStamp({ basis: view?.basis, closeDate: view?.closeDate, at: view?.pricedAt, now: Date.now() }));
</script>

<svg data-share-card viewBox="0 0 1600 900" role="img" aria-label="{symbol} share card. {read.sentence}">
	<defs>
		<linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
			<stop offset="0%" class="wash-top" data-tone={up ? 'up' : 'down'} />
			<stop offset="100%" class="wash-bottom" />
		</linearGradient>
	</defs>

	<rect width="1600" height="900" class="surface" />

	<CardHeader
		{symbol}
		logo={logo ? API.logo(symbol) : undefined}
		{line}
		price={quote.last}
		move={moveLine(quote.changePct, quote.change)}
		tone={tone(quote.dir)}
	/>

	<!-- Signals: the stance, the meter and the tally. -->
	<text x={X0} y={STANCE_Y} font-size={T.stance} class="display"
		>{stance.lead} <tspan class="stance" data-tone={stance.tone}>{stance.stance}</tspan></text
	>
	<CardMeter meter={read.meter} x={X0} y={METER_Y} width={LEFT_W} scale={SHARE_COMPANY} />
	<text x={X0} y={TALLY_Y} font-size={T.floor} class="secondary">
		{#each tally as t, i (t.word)}<tspan dx={i ? 26 : 0} class="num" data-tone={t.tone}>{t.n}</tspan><tspan>{` ${t.word}`}</tspan>{/each}
	</text>

	<!-- Performance: five rows, the chart's marked. -->
	{#each rows as r, i (r.k)}
		{@const base = rowBase(i)}
		{@const mid = base - 9}
		{@const pressed = r.k === marked}
		{#if pressed}
			<rect x={RX - 10} y={mid - 20} width={w(r.k, ui(T.floor, 600)) + 20} height="40" rx="8" class="pressed" />
		{/if}
		<text x={RX} y={base} font-size={T.floor} font-weight={pressed ? 600 : 400} class={pressed ? 'ink' : 'secondary'}>{r.k}</text>
		<rect x={zeroX - 1} y={mid - BAR / 2 - 12} width="2" height={BAR + 24} class="zero" />
		{#if barPath(mid, r.value)}
			<path d={barPath(mid, r.value)} class="bar" data-tone={(r.value ?? 0) < 0 ? 'down' : 'up'} />
		{/if}
		<text
			x={X1}
			y={base + 2.5}
			font-size={r.failed ? T.floor : T.line}
			font-weight={pressed ? 600 : 400}
			text-anchor="end"
			class={r.failed ? 'tertiary' : 'num move'}
			data-tone={!r.value ? 'flat' : r.value < 0 ? 'down' : 'up'}>{valueOf(r)}</text
		>
	{/each}

	<!-- The chart's caption and key, then the chart as the toolbar has it. -->
	{#if caption}
		<text x={X0} y="550" font-size={T.line}
			><tspan font-weight="600" class="ink">{caption.label}</tspan><tspan dx="24" class="num move" data-tone={tone(caption.dir)}
				>{caption.pct}</tspan
			></text
		>
	{/if}
	{#each keys as key (key.kind === 'mean' ? key.id : 'earnings')}
		{#if key.kind === 'mean'}
			<line x1={key.x} x2={key.x + key.swatch} y1="540" y2="540" class="mean-line key-dash" data-mean={key.id} />
		{:else}
			<rect x={key.x + 1} y="526" width={key.swatch - 2} height={key.swatch - 2} rx="8" class="badge key-badge" />
			<text x={key.x + key.swatch / 2} y="550" font-size={T.floor} font-weight="600" text-anchor="middle" class="ink badge-e">E</text>
		{/if}
		<!-- Each label ends where it measured to end, so the last meets the frame's edge whatever the renderer's widths. -->
		<text x={key.end} y="550" font-size={T.floor} text-anchor="end" class="secondary">{key.label}</text>
	{/each}

	<g transform="translate({X0} {CHART_Y})">
		{#each yTicks as t (t)}
			<line x1="0" x2={PLOT_W} y1={yAt(t)} y2={yAt(t)} class="grid" />
		{/each}
		{#each tickLabels as t (t)}
			<text x={PLOT_W + 10} y={yAt(t) + 9.8} font-size={T.floor} class="num label">{num(t, 0)}</text>
		{/each}
		{#if area}<path d={area} fill="url(#{gradient})" />{/if}
		{#each meanLines as m (m.id)}
			<path d={meanPath(m.values)} class="mean-line" data-mean={m.id} />
		{/each}
		{#each marks as m (m.reported)}
			<line x1={m.x} x2={m.x} y1="44" y2={BOTTOM} class="earnings-rule" />
		{/each}
		{#each badges as b (b.reported)}
			<rect x={b.x - BADGE / 2 + 0.5} y="8.5" width={BADGE - 1} height={BADGE - 1} rx="8.96" class="badge" />
			<text x={b.x} y="33.8" font-size={T.floor} font-weight="600" text-anchor="middle" class="ink badge-e">E</text>
		{/each}
		{#if pricePath}<path d={pricePath} class="price-line" data-tone={up ? 'up' : 'down'} />{/if}
		{#if tagY !== undefined}
			<rect x={CW - tagW} y={tagY - TAG_H / 2} width={tagW} height={TAG_H} rx="6" class="tag" data-tone={up ? 'up' : 'down'} />
			<text x={CW - tagW / 2} y={tagY + 10} font-size={T.floor} font-weight="600" text-anchor="middle" class="num tag-ink"
				>{tagText}</text
			>
		{/if}
	</g>

	<CardFooter {url} {stamp} />
</svg>

<style>
	/* Text sits on its alphabetic baseline, as the boards' measured baselines are. */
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

	.label {
		fill: var(--ink-label);
	}

	.tertiary {
		fill: var(--ink-tertiary);
	}

	.move[data-tone='up'],
	tspan[data-tone='up'] {
		fill: var(--up-text);
	}

	.move[data-tone='down'],
	tspan[data-tone='down'] {
		fill: var(--down-text);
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

	.grid {
		stroke: var(--ink-rule-faint);
	}

	.wash-top {
		stop-color: var(--up);
		stop-opacity: 0.18;
	}

	.wash-top[data-tone='down'] {
		stop-color: var(--down);
	}

	.wash-bottom {
		stop-color: var(--panel);
		stop-opacity: 0;
	}

	.price-line {
		fill: none;
		stroke: var(--up);
		stroke-width: 3.5;
		stroke-linejoin: round;
	}

	.price-line[data-tone='down'] {
		stroke: var(--down);
	}

	/* The key's dash: the chart's own line, thicker and longer so it reads at a quarter size. */
	.key-dash {
		stroke-width: 3;
		stroke-dasharray: 6 6;
	}

	.key-dash[data-mean='mean200'] {
		stroke-dasharray: 14 6;
	}

	.earnings-rule {
		stroke: var(--chart-earnings-rule);
		stroke-dasharray: 3 3;
	}

	.badge {
		fill: var(--raised);
		stroke: var(--ink-mark);
	}

	.key-badge {
		stroke-width: 2;
	}

	.tag {
		fill: var(--up);
	}

	.tag[data-tone='down'] {
		fill: var(--down);
	}

	.tag-ink {
		fill: var(--chart-tag-ink);
	}

	.pressed {
		fill: var(--ink-hover);
	}

	.zero {
		fill: var(--ink-border);
	}

	.bar[data-tone='up'] {
		fill: var(--up);
	}

	.bar[data-tone='down'] {
		fill: var(--down);
	}
</style>
