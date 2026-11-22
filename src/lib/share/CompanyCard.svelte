<script lang="ts">
	import { onMount } from 'svelte';
	import { API, type ApiBar, type ApiEarningsPrint } from '$lib/data/api';
	import type { SymbolView } from '$lib/data/view';
	import { chartWindow, positions, priceTicks, timeTicks } from '$lib/domain/chart';
	import { earningsMarks, groupMarks, meanAt, priceDomain, ticksClearOfTag, type MeanId } from '$lib/domain/chartOverlays';
	import { CHECK_NAMES, CHECK_GROUPS } from '$lib/domain/checkNames';
	import { NONE, num, numOr, rangePosition } from '$lib/domain/format';
	import { cellBox, gapAfter, placeOf, type MeterScale } from '$lib/domain/meterCell';
	import { barScale } from '$lib/domain/overview';
	import { performance as performanceOf, statistics, type PerformanceRow, type QuoteView } from '$lib/domain/quote';
	import { sentiment } from '$lib/domain/sentiment';
	import {
		cardCaption,
		cardFooter,
		cardStamp,
		MATCHED_ROW,
		printedUrl,
		spaceBetween,
		wrapRuns,
		type CardRange
	} from '$lib/domain/shareCard';
	import type { Read } from '$lib/domain/theRead';
	import { faces, loadFaces, textWidth, token, type TextFont } from './text.svelte';

	/**
	 * The company card (#269): a name as the terminal shows it, at 1600 × 900.
	 *
	 * Header, Signal Read, the chart as on screen, Performance, key figures and
	 * a foot that dates and sources it — the owner's board of 18 November 2026
	 * ("Share cards" on the canvas), whose measured positions are the numbers
	 * below. They are the geometry of a fixed-size image, as the meter's are in
	 * `meterCell.ts`, not the UI's type ramp: the card does not reflow, so its
	 * 23px sentence is 23px of a 1600px picture at every viewport. Every colour
	 * and face is a token, by class, and `cardPng` resolves them when copying.
	 *
	 * Nothing here is computed for the card. The read is the page's `Read`,
	 * rendered (never `checks()` again); the meter is `meterCell`'s boxes; the
	 * chart is `domain/chart.ts` and `domain/chartOverlays.ts` over the bars the
	 * page folded the live price into, with the means the toolbar has on; the
	 * rows are `performance()` on `barScale`; the figures are `statistics()` and
	 * `sentiment()`, as Overview and Signals format them; the caption is the
	 * toolbar's readout over the card's range (`cardCaption`), which is the
	 * marked row's window.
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

	/* ---- Faces, for measuring ------------------------------------------ */

	const families = $derived(
		faces.ready
			? { display: token('--font-display'), ui: token('--font-ui'), num: token('--font-num') }
			: { display: '', ui: '', num: '' }
	);
	const display = (size: number, weight = 400, italic = false, tracking = 0): TextFont => ({
		family: families.display,
		size,
		weight,
		italic,
		tracking
	});
	const ui = (size: number, weight = 400): TextFont => ({ family: families.ui, size, weight });
	const mono = (size: number, weight = 400, tracking = 0): TextFont => ({ family: families.num, size, weight, tracking });
	/** `textWidth`, re-read when the faces land. */
	const w = (text: string, font: TextFont) => (faces.ready ? textWidth(text, font) : 0);

	/** `text` cut to `max` px with an ellipsis, measured. */
	function fit(text: string, font: TextFont, max: number): string {
		if (w(text, font) <= max) return text;
		let t = text;
		while (t.length > 1 && w(`${t}…`, font) > max) t = t.slice(0, -1);
		return `${t.trimEnd()}…`;
	}

	/* ---- The page's frame (the board's measurements) ------------------- */

	const X0 = 56;
	const X1 = 1544;
	const LEFT_W = 974;
	const COL = 1074; // the rule before Performance
	const RX = 1115; // Performance's left edge

	/* ---- Header -------------------------------------------------------- */

	const MARK = 26;
	const markStroke = Math.max(1.5, MARK * 0.075); // `Logo.svelte`'s rule
	let logoBroken = $state(false);
	const plate = $derived(logo && !logoBroken);
	const tickerX = $derived(plate ? 128 : X0);

	const changeW = $derived(w(quote.change, mono(18)));
	const pillTextW = $derived(w(quote.changePct, mono(18, 500)));
	const pillW = $derived(pillTextW + 18);
	const pillX = $derived(X1 - changeW - 16 - pillW);
	const priceRight = $derived(pillX - 16);
	const priceW = $derived(w(quote.last, display(44, 500)));
	const identity = $derived([quote.name, quote.tag, quote.exchange].filter(Boolean).join(' · '));
	const identityFit = $derived(fit(identity, ui(17), priceRight - priceW - 32 - tickerX));
	const tone = (dir: 'up' | 'down' | undefined) => dir ?? 'flat';

	/* ---- Signal Read --------------------------------------------------- */

	type RunStyle = 'text' | 'stance-bull' | 'stance-bear' | 'stance-ink' | 'basis';
	const SENTENCE = 23;
	const LINE = 31;
	const sentenceFont = (s: RunStyle) => display(SENTENCE, 400, s.startsWith('stance'), -0.005);
	/**
	 * The measure the sentence is broken at: the column less 10%. The words of
	 * a line flow as the image's renderer sets them (`wrapRuns`), so a renderer
	 * that sets the face wider than the canvas measured it runs the line long
	 * rather than into itself; this is the room it runs long into. A line set
	 * 10% wider than measured still ends inside the column, and one 15% wider
	 * crosses the gutter's rule but stops short of Performance.
	 */
	const SENTENCE_W = Math.floor(LEFT_W * 0.9);
	const lines = $derived(
		faces.ready
			? wrapRuns<RunStyle>(
					read.parts.map((p) => ({
						text: p.text,
						style: p.kind === 'stance' ? (`stance-${p.tone}` as RunStyle) : p.kind === 'basis' ? 'basis' : 'text'
					})),
					SENTENCE_W,
					(t, s) => textWidth(t, sentenceFont(s))
				)
			: []
	);
	/** The sentence holds two lines, as the band does; a longer one takes the chart's room, not the frame's. */
	const extra = $derived(Math.max(0, lines.length - 2) * LINE);

	/** The meter at the card's size: the band's bar and pill, wider gaps (the board's 5 and 17). */
	const METER: MeterScale = { height: 56, bar: 22, offset: 2, pill: 6, gap: 5, group: 17 };
	const runs = CHECK_GROUPS.map((g) => g.checks.length);
	const cells = $derived.by(() => {
		const n = read.meter.length;
		let gaps = 0;
		for (let i = 0; i < n - 1; i++) gaps += gapAfter(METER, runs, i);
		const cw = (LEFT_W - gaps) / n;
		let x = X0;
		return read.meter.map((verdict, i) => {
			const place = placeOf(verdict);
			const box = cellBox(place, METER);
			const cell = { x, w: cw, place, box, label: CHECK_NAMES[read.checks[i]?.name]?.label ?? '' };
			x += cw + gapAfter(METER, runs, i);
			return cell;
		});
	});
	const meterY = $derived(301 + extra);

	const tally = $derived([
		{ n: read.bullishCount, word: 'bullish', tone: read.bullishCount ? 'up' : 'flat' },
		{ n: read.bearishCount, word: 'bearish', tone: read.bearishCount ? 'down' : 'flat' },
		{ n: read.neutralCount, word: 'neutral', tone: 'flat' },
		{ n: read.absentCount, word: 'no data', tone: 'flat' }
	]);

	/* ---- The chart ----------------------------------------------------- */

	const caption = $derived(cardCaption(range, bars));

	/** The chart's own units: the board's 980-wide plot, scaled into the 974px column. */
	const CW = 980;
	const PLOT_W = 910;
	const S = LEFT_W / CW;
	const chartY = $derived(483.5 + extra);
	const CH = $derived((718 - chartY) / S);
	const TOP = 26;
	const BOTTOM = $derived(CH - 22);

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
	const line = $derived(coords.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(''));
	const area = $derived(
		coords.length ? `${line}L${coords[coords.length - 1][0].toFixed(1)},${BOTTOM}L${coords[0][0].toFixed(1)},${BOTTOM}Z` : ''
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

	const yTicks = $derived(priceTicks(bounds.lo, bounds.hi, Math.max(2, Math.floor((BOTTOM - TOP) / 44))));
	const tagY = $derived(last ? yAt(last.close) : undefined);
	const tickLabels = $derived(tagY === undefined ? yTicks : ticksClearOfTag(yTicks, yAt, tagY, 11 + 7));
	const tagText = $derived(last ? num(last.close) : '');
	const tagW = $derived(Math.max(64, w(tagText, mono(12, 600)) + 12));

	const marks = $derived(earningsMarks(prints, points, history, hour).map((m) => ({ ...m, x: xAt(xs[m.index]) })));
	const badges = $derived(groupMarks(marks, 24).map((g) => g[g.length - 1]));

	const xTicks = $derived.by(() => {
		const kept: { x: number; label: string }[] = [];
		for (const t of timeTicks(points, range)) {
			const x = xAt(t.x);
			if (x < 12 || x > PLOT_W - 12) continue;
			if (kept.length && x - kept[kept.length - 1].x < 52) continue;
			kept.push({ x, label: t.label });
		}
		return kept;
	});

	/** The key over the chart, set from its right edge: each mean drawn with its chip, then the prints. */
	const keys = $derived.by(() => {
		type Key = { kind: 'mean'; id: MeanId; dash: number; label: string; value: string } | { kind: 'earnings' };
		const items: Key[] = means.map((m) => ({
			kind: 'mean',
			id: m.id,
			dash: m.id === 'mean20' ? 22 : 28,
			label: m.id === 'mean20' ? '20-day mean' : '200-day mean',
			value: m.chip
		}));
		if (marks.length) items.push({ kind: 'earnings' });
		const widths = items.map((k) =>
			k.kind === 'mean' ? k.dash + 8 + w(`${k.label} `, ui(13)) + w(k.value, mono(13)) : 16 + 8 + w('Earnings', ui(13))
		);
		let x = X0 + LEFT_W - widths.reduce((a, b) => a + b, 0) - 20 * Math.max(0, items.length - 1);
		return items.map((k, i) => {
			const at = x;
			x += widths[i] + 20;
			return { ...k, x: at };
		});
	});

	/* ---- Performance --------------------------------------------------- */

	const perf = $derived(performanceOf(view));
	const marked = $derived(MATCHED_ROW[range]);
	const scale = $derived(barScale([...perf.horizons, perf.relative].map((r) => r.value)));
	const valueOf = (r: PerformanceRow) => (r.failed ? 'Unavailable' : r.v);
	const labelW = $derived(
		Math.max(...[...perf.horizons, perf.relative].map((r) => w(r.k, ui(15, r.k === marked ? 600 : 400))))
	);
	const valueW = $derived(Math.max(...[...perf.horizons, perf.relative].map((r) => w(valueOf(r), mono(16)))));
	const trackX = $derived(RX + labelW + 22);
	const trackW = $derived(Math.max(1, X1 - valueW - 22 - trackX));

	/** Each row's middle: 21px rows (24 for the marked one) 9 apart, the rule's 10px row before the relative one. */
	const rows = $derived.by(() => {
		let top = 221;
		const out: { r: PerformanceRow; y: number; pressed: boolean }[] = [];
		for (const r of perf.horizons) {
			const pressed = r.k === marked;
			const h = pressed ? 24 : 21;
			out.push({ r, y: top + h / 2, pressed });
			top += h + 9;
		}
		const ruleY = top + 4.5;
		top += 10 + 9;
		out.push({ r: perf.relative, y: top + 10.5, pressed: false });
		return { rows: out, ruleY };
	});

	/** A bar from zero, rounded on its far end only, as the Overview row draws it. */
	function barPath(y: number, value: number | undefined): string | undefined {
		const place = scale.place(value);
		if (!place) return undefined;
		const width = place.width > 0 ? Math.max(3, (place.width / 100) * trackW) : 0;
		if (!width) return undefined;
		const zero = trackX + (scale.zero / 100) * trackW;
		const top = y - 5;
		const r = Math.min(4, width);
		if (place.side === 'up') {
			const x1 = zero + width;
			return `M${zero},${top}H${x1 - r}A${r},${r} 0 0 1 ${x1},${top + r}V${top + 10 - r}A${r},${r} 0 0 1 ${x1 - r},${top + 10}H${zero}Z`;
		}
		const x0 = zero - width;
		return `M${zero},${top}H${x0 + r}A${r},${r} 0 0 0 ${x0},${top + r}V${top + 10 - r}A${r},${r} 0 0 0 ${x0 + r},${top + 10}H${zero}Z`;
	}

	/* ---- 52 weeks and the analysts ------------------------------------- */

	const c = $derived(view?.company);
	const week = $derived(
		c?.week52Low !== undefined && c?.week52High !== undefined
			? {
					low: numOr(c.week52Low),
					high: numOr(c.week52High),
					at: view?.px === undefined ? undefined : rangePosition(view.px, c.week52Low, c.week52High) / 100
				}
			: undefined
	);

	const s = $derived(sentiment({ view, crowd: undefined, fearGreed: undefined, social: undefined }));
	const covered = $derived(s.ratingCount !== undefined && s.ratingCount > 0);
	const counts = $derived(` · ${s.buy ?? 0} buy · ${s.hold ?? 0} hold · ${s.sell ?? 0} sell`);
	const targetLabels = $derived.by(() => {
		if (s.ptAvg === undefined || s.ptLo === undefined || s.ptHi === undefined) return undefined;
		const texts = [`${numOr(s.ptLo, 0)} low`, `mean ${numOr(s.ptAvg)}`, `${numOr(s.ptHi, 0)} high`];
		const xs = spaceBetween(
			texts.map((t) => w(t, mono(12))),
			X1 - RX
		);
		return texts.map((t, i) => ({ t, x: RX + xs[i] }));
	});

	/* ---- Key figures, and the foot ------------------------------------- */

	const stats = $derived(statistics(view));
	const stat = (k: string) => {
		const t = stats.find((x) => x.k === k);
		return t?.failed ? 'Unavailable' : (t?.v ?? NONE);
	};
	const figures = $derived([
		{ k: 'Market cap', v: stat('Market cap') },
		{ k: 'P/E', v: stat('P/E trailing') },
		{ k: 'Forward P/E', v: stat('P/E forward') },
		{ k: 'EPS, 12 months', v: stat('EPS, trailing 12 months') },
		{ k: 'Dividend yield', v: stat('Dividend yield') },
		{ k: 'Beta', v: stat('Beta, 5 years') },
		{ k: '30-day IV', v: s.iv30 ?? NONE }
	]);
	const FIG_W = (X1 - X0) / 7;

	const footer = $derived(
		cardFooter(cardStamp({ basis: view?.basis, closeDate: view?.closeDate, at: view?.pricedAt, now: Date.now() }))
	);
</script>

<svg
	data-share-card
	viewBox="0 0 1600 900"
	role="img"
	aria-label="{symbol} share card. {read.sentence}"
>
	<defs>
		<linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
			<stop offset="0%" class="wash-top" data-tone={up ? 'up' : 'down'} />
			<stop offset="100%" class="wash-bottom" />
		</linearGradient>
	</defs>

	<rect width="1600" height="900" class="surface" />

	<!-- Header: the mark, the name, the price. -->
	<circle cx={X0 + MARK / 2} cy="57" r={(MARK - markStroke) / 2} stroke-width={markStroke} class="mark" />
	<rect x={X0 + markStroke} y={57 - markStroke / 2} width={MARK - 2 * markStroke} height={markStroke} class="mark-bar" />
	<text x="94" y="57" font-size="19" letter-spacing="0.2em" class="display ink">MERIDIAN</text>

	{#if plate}
		<g data-image-frame>
			<rect x={X0} y="101.5" width="56" height="56" rx="13.44" class="plate" />
			<image
				href={API.logo(symbol)}
				x={X0 + 11.76}
				y="113.26"
				width="32.48"
				height="32.48"
				preserveAspectRatio="xMidYMid meet"
				onerror={() => (logoBroken = true)}
			/>
		</g>
	{/if}
	<text x={tickerX} y="116" font-size="40" font-weight="500" class="display ink">{symbol}</text>
	<text x={tickerX} y="152.5" font-size="17" class="secondary">{identityFit}</text>

	<text x={priceRight} y="129.5" font-size="44" font-weight="500" text-anchor="end" class="display ink">{quote.last}</text>
	<rect x={pillX} y="114.2" width={pillW} height="30.6" rx="7.2" class="pill" data-tone={tone(quote.dir)} />
	<text x={pillX + pillW / 2} y="129.5" font-size="18" font-weight="500" text-anchor="middle" class="num move" data-tone={tone(quote.dir)}>{quote.changePct}</text>
	<text x={X1} y="129.5" font-size="18" text-anchor="end" class="num move" data-tone={tone(quote.dir)}>{quote.change}</text>

	<!-- Signal Read: the page's sentence, its meter and its tally. -->
	<text x={X0} y="201" font-size="12" letter-spacing="0.08em" class="num label">SIGNAL READ</text>
	<!-- A line is one text at the column's edge; its runs flow, each carrying the space before it (`wrapRuns`), kept by `xml:space` in the image too. -->
	{#each lines as row, i (i)}
		<text x={X0} y={236.5 + i * LINE} font-size={SENTENCE} letter-spacing="-0.005em" xml:space="preserve" class="display"
			>{#each row as run, j (j)}<tspan class="run" data-run={run.style}>{run.text}</tspan>{/each}</text
		>
	{/each}

	<line x1={X0} x2={X0 + LEFT_W} y1={meterY + 27.5 + 0.5} y2={meterY + 27.5 + 0.5} class="meter-line" />
	{#each cells as cell, i (i)}
		{#if cell.place === 'hollow'}
			<rect x={cell.x + 0.5} y={meterY + cell.box.top + 0.5} width={cell.w - 1} height={cell.box.height - 1} rx="3" class="cell hollow" />
		{:else}
			<rect x={cell.x} y={meterY + cell.box.top} width={cell.w} height={cell.box.height} rx="3" class="cell" data-place={cell.place} />
		{/if}
		<text x={cell.x + cell.w / 2} y={meterY + 72} font-size="12" text-anchor="middle" class="label">{cell.label}</text>
	{/each}

	<text x={X0} y={402 + extra} font-size="14" class="secondary">
		{#each tally as t, i (t.word)}<tspan dx={i ? 16 : 0} class="num" data-tone={t.tone}>{t.n}</tspan><tspan>{` ${t.word}`}</tspan>{/each}
	</text>

	<!-- The chart, as the toolbar has it. -->
	<line x1={X0} x2={X0 + LEFT_W} y1={435.5 + extra} y2={435.5 + extra} class="rule" />
	{#if caption}
		<text x={X0} y={464.5 + extra} font-size="13" class="label">
			<tspan font-weight="600" class="ink">{caption.label}</tspan><tspan>{` · from the ${caption.since} close `}</tspan><tspan class="num move" data-tone={tone(caption.dir)}>{caption.pct}</tspan>
		</text>
	{/if}
	{#each keys as key (key.kind === 'mean' ? key.id : 'earnings')}
		{#if key.kind === 'mean'}
			<line x1={key.x} x2={key.x + key.dash} y1={467 + extra} y2={467 + extra} class="mean-line key-dash" data-mean={key.id} />
			<text x={key.x + key.dash + 8} y={467 + extra} font-size="13" class="secondary">{`${key.label} `}<tspan class="num ink">{key.value}</tspan></text>
		{:else}
			<rect x={key.x + 0.5} y={459.5 + extra} width="15" height="15" rx="5" class="badge" />
			<text x={key.x + 8} y={467 + extra} font-size="10" font-weight="600" text-anchor="middle" class="ink">E</text>
			<text x={key.x + 24} y={467 + extra} font-size="13" class="secondary">Earnings</text>
		{/if}
	{/each}

	<g transform="translate({X0} {chartY}) scale({S})">
		{#each yTicks as t (t)}
			<line x1="0" x2={PLOT_W} y1={yAt(t)} y2={yAt(t)} class="grid" />
		{/each}
		{#each tickLabels as t (t)}
			<text x="920" y={yAt(t)} font-size="12" class="num label">{num(t, 0)}</text>
		{/each}
		{#if area}<path d={area} fill="url(#{gradient})" />{/if}
		{#each meanLines as m (m.id)}
			<path d={meanPath(m.values)} class="mean-line" data-mean={m.id} />
		{/each}
		{#each marks as m (m.reported)}
			<line x1={m.x} x2={m.x} y1={TOP} y2={BOTTOM} class="earnings-rule" />
		{/each}
		{#each badges as b (b.reported)}
			<rect x={b.x - 9 + 0.5} y="4.5" width="17" height="17" rx="5" class="badge" />
			<text x={b.x} y="13" font-size="11" font-weight="600" text-anchor="middle" class="ink">E</text>
		{/each}
		{#if line}<path d={line} class="price-line" data-tone={up ? 'up' : 'down'} />{/if}
		{#if tagY !== undefined}
			<rect x={CW - tagW} y={tagY - 11} width={tagW} height="22" rx="5" class="tag" data-tone={up ? 'up' : 'down'} />
			<text x={CW - tagW / 2} y={tagY} font-size="12" font-weight="600" text-anchor="middle" class="num tag-ink">{tagText}</text>
		{/if}
		{#each xTicks as t (t.label + t.x)}
			<text x={t.x} y={CH - 6} font-size="11" text-anchor="middle" class="num label">{t.label}</text>
		{/each}
	</g>

	<!-- Performance, the year's range and the analysts. -->
	<line x1={COL + 0.5} x2={COL + 0.5} y1="193" y2="718" class="rule" />
	<text x={RX} y="201" font-size="12" letter-spacing="0.08em" class="num label">PERFORMANCE</text>
	{#each rows.rows as row (row.r.k)}
		{#if row.pressed}
			<rect x={RX - 8} y={row.y - 12} width={w(row.r.k, ui(15, 600)) + 16} height="24" rx="6" class="pressed" />
		{/if}
		<text x={RX} y={row.y} font-size="15" font-weight={row.pressed ? 600 : 400} class={row.pressed ? 'ink' : 'secondary'}>{row.r.k}</text>
		<line x1={trackX + (scale.zero / 100) * trackW + 0.5} x2={trackX + (scale.zero / 100) * trackW + 0.5} y1={row.y - 15} y2={row.y + 15} class="zero" />
		{#if barPath(row.y, row.r.value)}
			<path d={barPath(row.y, row.r.value)} class="bar" data-tone={(row.r.value ?? 0) < 0 ? 'down' : 'up'} />
		{/if}
		<text
			x={X1}
			y={row.y}
			font-size={row.r.failed ? 14 : 16}
			text-anchor="end"
			class={row.r.failed ? 'tertiary' : 'num move'}
			data-tone={!row.r.value ? 'flat' : row.r.value < 0 ? 'down' : 'up'}>{valueOf(row.r)}</text
		>
	{/each}
	<line x1={RX} x2={X1} y1={rows.ruleY + 0.5} y2={rows.ruleY + 0.5} class="rule" />

	<text x={RX} y="474.5" font-size="13" class="label">52-week range</text>
	{#if week}
		<rect x={RX} y="495" width={X1 - RX} height="6" rx="3" class="track" />
		{#if week.at !== undefined}
			<rect x={RX + week.at * (X1 - RX) - 1.5} y="490" width="3" height="16" rx="1.5" class="now" />
		{/if}
		<text x={RX} y="516.5" font-size="13" class="num secondary">{week.low}</text>
		<text x={X1} y="516.5" font-size="13" text-anchor="end" class="num secondary">{week.high}</text>
	{:else}
		<text x={X1} y="474.5" font-size="13" text-anchor="end" class="num secondary">{NONE}</text>
	{/if}

	{#if covered}
		<text x={RX} y="557.5" font-size="13" class="label">Analysts · {s.ratingCount}</text>
		<text x={X1} y="557.5" font-size="13" text-anchor="end" class="secondary"
			><tspan font-weight="600" class="ink">{s.consensus ?? 'No published consensus'}</tspan>{counts}</text
		>
		{#if targetLabels}
			<rect x={RX} y="580" width={X1 - RX} height="6" rx="3" class="track" />
			{#if s.avgPct !== undefined}
				<rect x={RX + (s.avgPct / 100) * (X1 - RX) - 1} y="576" width="2" height="14" class="mean-mark" />
			{/if}
			{#if s.nowPct !== undefined}
				<rect x={RX + (s.nowPct / 100) * (X1 - RX) - 1.5} y="575" width="3" height="16" rx="1.5" class="now" />
			{/if}
			{#each targetLabels as l (l.t)}
				<text x={l.x} y="601" font-size="12" class="num secondary">{l.t}</text>
			{/each}
		{:else if s.ptWithheld}
			<text x={RX} y="601" font-size="12" class="num secondary">{NONE}</text>
		{:else}
			<text x={RX} y="601" font-size="12" class="label">No published price target</text>
		{/if}
	{:else}
		<text x={RX} y="557.5" font-size="13" class="label">Analysts</text>
		<text x={X1} y="557.5" font-size="13" text-anchor="end" class="secondary">No analyst coverage</text>
	{/if}

	<!-- Key figures across the foot, then where they are from. -->
	<line x1={X0} x2={X1} y1="760.5" y2="760.5" class="rule" />
	{#each figures as f, i (f.k)}
		{@const x = X0 + i * FIG_W}
		{#if i}<line x1={x + 0.5} x2={x + 0.5} y1="779" y2="828" class="rule" />{/if}
		<text x={x + (i ? 21 : 0)} y="787.5" font-size="13" class="label">{f.k}</text>
		<text x={x + (i ? 21 : 0)} y="815" font-size={f.v === 'Unavailable' ? 15 : 20} class={f.v === 'Unavailable' ? 'tertiary' : 'num ink'}>{f.v}</text>
	{/each}

	<text x={X0} y="853" font-size="14" class="label">{footer}</text>
	<text x={X1} y="853" font-size="14" text-anchor="end" class="num secondary">{printedUrl(url)}</text>
</svg>

<style>
	/* Every text is set on its centre line, so a y above is the middle of the board's line box. */
	svg :global(text) {
		dominant-baseline: central;
		font-family: var(--font-ui);
		fill: var(--ink-body);
		font-variant-numeric: tabular-nums;
	}

	.surface {
		fill: var(--panel);
	}

	.mark {
		fill: none;
		stroke: var(--accent);
	}

	.mark-bar {
		fill: var(--accent);
	}

	.plate {
		fill: var(--logo-plate);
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

	.pill {
		fill: var(--ink-hover);
	}

	.pill[data-tone='up'] {
		fill: var(--up-pill);
	}

	.pill[data-tone='down'] {
		fill: var(--down-pill);
	}

	/* The sentence's parts, as the band sets them: the stance italic in its side's tone, the basis in the label ink. */
	.run[data-run^='stance'] {
		font-style: italic;
	}

	.run[data-run='stance-bull'] {
		fill: var(--verdict-bull-text);
	}

	.run[data-run='stance-bear'] {
		fill: var(--verdict-bear-text);
	}

	.run[data-run='basis'] {
		fill: var(--ink-label);
	}

	.meter-line {
		stroke: var(--meter-line);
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
		fill: var(--panel);
		stroke: var(--verdict-absent);
	}

	.rule {
		stroke: var(--ink-rule-faint);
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
		stroke-width: 2;
		stroke-linejoin: round;
	}

	.price-line[data-tone='down'] {
		stroke: var(--down);
	}

	.key-dash {
		stroke-width: 1.5;
	}

	.earnings-rule {
		stroke: var(--chart-earnings-rule);
		stroke-dasharray: 3 3;
	}

	.badge {
		fill: var(--raised);
		stroke: var(--ink-mark);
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
		stroke: var(--ink-border);
	}

	.bar[data-tone='up'] {
		fill: var(--up);
	}

	.bar[data-tone='down'] {
		fill: var(--down);
	}

	.track {
		fill: var(--ink-rule);
	}

	.now {
		fill: var(--ink-body);
	}

	.mean-mark {
		fill: var(--ink-label);
	}
</style>
