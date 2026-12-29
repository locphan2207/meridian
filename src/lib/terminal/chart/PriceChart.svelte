<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { goto } from '$app/navigation';
	import NoteIcon from 'phosphor-svelte/lib/Note';
	import type { ApiBar, ApiBarSession, ApiEarningsPrint, ApiNote, BarRange } from '$lib/data/api';
	import {
		type ChartPoint,
		type HoverBar,
		REGULAR_WINDOW,
		baselineOf,
		calibratedPriceTicks,
		chartWindow,
		intradayDay,
		moveBasis,
		pointLabel,
		positions,
		timeTicks
	} from '$lib/domain/chart';
	import {
		type MeanId,
		type PointNote,
		drawsOverlays,
		earlierLabel,
		earningsMarks,
		groupMarks,
		meanAt,
		notePins,
		pinClock,
		pinHangs,
		pointDay,
		pointNote,
		priceDomain,
		stackLabel,
		stackPins
	} from '$lib/domain/chartOverlays';
	import {
		DEFAULT_MORPH_SAMPLES,
		MORPH_DURATION_MS,
		type MorphPoint,
		buildAreaPath,
		buildLinePath,
		clamp01,
		easeOutCubic,
		lerpPoints,
		normalizeSeriesPair,
		seriesEqual
	} from '$lib/domain/chartMorph';
	import { fiveDayTicks, sessionArea, sessionPath, type FiveDay } from '$lib/domain/fiveDay';
	import type { OvernightClose, OvernightDay } from '$lib/domain/overnightDay';
	import { num, signed } from '$lib/domain/format';
	import { notesHref } from '$lib/domain/notesLink';
	import { isRegularSession } from '$lib/domain/session';
	import { metrics } from '$lib/state/metrics.svelte';
	import { tape } from '$lib/state/tape.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import ChartComposer from './ChartComposer.svelte';
	import NoteFloat from './NoteFloat.svelte';
	import PinCard from './PinCard.svelte';
	import PinList from './PinList.svelte';

	interface Props {
		symbol: string;
		range: BarRange;
		/** The range's bars with the latest price already folded in (`withLatest`). */
		bars: ApiBar[] | undefined;
		/**
		 * The `1D` day's pre-market and after-hours bars, marked by session, or
		 * `undefined` while they have not arrived. Drawn grey and
		 * unfilled either side of the session; ignored on every other range.
		 */
		extended?: ApiBar[];
		/**
		 * `5D` as `fiveDay` assembled it: five intraday sessions, or five daily
		 * closes with the reason. `undefined` on other ranges, and on `5D` while
		 * any of its three reads is still out.
		 */
		fiveDay: FiveDay | undefined;
		/**
		 * `1D` overnight, while the day has no regular or pre-market bar
		 * (`domain/overnightDay.ts`): the stored session that closed, drawn as
		 * the session with its note; or, with none stored, `overnightNote` —
		 * the dated note over a dashed line at that close; or
		 * `overnightWaiting` while the reads that decide are out.
		 */
		overnight?: OvernightDay;
		overnightNote?: OvernightClose;
		overnightWaiting?: boolean;
		/** The close before the session `1D` draws (`closeBefore`). `1D` measures from it and draws it. */
		prevClose: number | undefined;
		/** The official close of the session `1D` draws (`closeOn`), which after-hours moves run from. */
		sessionClose?: number;
		/** Whether the request for these bars has come back, whatever it said. */
		settled: boolean;
		/** A request out with nothing in hand — the first, or a retry after a failure. */
		pending: boolean;
		/** Why the last request for these bars failed, in the route's words. */
		error: string | undefined;
		onretry: () => void;
		/**
		 * The bar under the pointer, and `null` once it leaves — for the
		 * toolbar's readout. Called from the pointer's own events, so the
		 * readout follows the reader's hand rather than a data refresh.
		 */
		onhover?: (bar: HoverBar | null) => void;
		/**
		 * The mean overlays to draw, each a `meanSeries` by date — only those
		 * toggled on. Ignored on `1D` and `5D`.
		 */
		means?: { id: MeanId; series: Map<string, number> }[];
		/** The Earnings check's prints (already loaded for it), for the markers. */
		prints?: ApiEarningsPrint[];
		/** The daily closes each print's reaction is measured over — the checks' bars, extended back. */
		history?: ApiBar[];
		/** The report slot the next print carries, which the reaction's anchor follows. */
		hour?: string;
		/**
		 * The reader's notes on this name, drawn as pins (#319) — absent draws
		 * none: signed out, not loaded, failed (rather than claim there are
		 * none), or the toolbar's Notes chip off.
		 */
		notes?: ApiNote[];
		/**
		 * What a click on the line does: `write` opens the composer, `signin`
		 * only says "Sign in to add a note". Absent, nothing.
		 */
		noteWrite?: 'write' | 'signin';
		/** The header's basis, which a note written on the latest point saves with. */
		headerBasis?: 'live' | 'close';
		/** Meridian's stance word now (`noteStance`), saved with a note written here. */
		stance?: string;
		/** The header's price now, for a pin card's "since". */
		headline?: number;
	}

	let {
		symbol,
		range,
		bars,
		extended,
		fiveDay,
		overnight,
		overnightNote,
		overnightWaiting = false,
		prevClose,
		sessionClose,
		settled,
		pending,
		error,
		onretry,
		onhover,
		means = [],
		prints,
		history,
		hour,
		notes,
		noteWrite,
		headerBasis,
		stance,
		headline
	}: Props = $props();

	/**
	 * Meridian's price chart: one line of closing prices, in plain SVG.
	 *
	 * Drawn from the same bars as the toolbar's readout and the checks, so the
	 * line, the figures above it and the sentence cannot disagree. No charting
	 * library and nothing third-party — the same construction as the yield curve
	 * and the median path, in the same tokens. The TradingView widget is still
	 * available behind `PUBLIC_TRADINGVIEW_CHART`; see `source.ts`.
	 *
	 * The line is `--up` or `--down` by where the last close stands against the
	 * baseline (`baselineOf`): yesterday's close on `1D`, the window's first
	 * close otherwise. That is a price direction, which is what those two tokens
	 * are reserved for.
	 *
	 * On `1D` the day's extended hours continue
	 * the line in grey with no wash beneath — `--chart-extended`, a muted ink
	 * rather than a direction, because a print outside the session is context
	 * for the session's move, not part of it. Which of them are drawn, and how
	 * far the axis widens for them, is `intradayDay`'s decision; a day with none
	 * is drawn exactly as before.
	 *
	 * Switching timeframe or symbol morphs the regular price line and its area
	 * wash smoothly over ~500ms cubic ease-out (`domain/chartMorph.ts`) via a
	 * cancellable `requestAnimationFrame` loop, while stroke and wash tokens
	 * crossfade between `--up` and `--down`. Overlay toggles, viewport resizes
	 * and live 20-second ticks update in place so reference lines, pins and
	 * markers never drift from the price curve. Under `prefers-reduced-motion`
	 * every curve change snaps with zero rAF loop.
	 *
	 * During an open regular NY session (`isRegularSession`), the rightmost
	 * regular-session price point carries a soft radar-pulse comet ring; outside
	 * the regular session (pre-market, after-hours, overnight, weekends, closed)
	 * or under reduced motion it renders as a calm static dot.
	 *
	 * ## The evidence (#205)
	 *
	 * On the daily ranges (`drawsOverlays`) the chart also draws what three of
	 * the checks read, from the checks' own code (`domain/chartOverlays.ts`):
	 * the 20-day and 200-day means as dashed ink lines, whichever the toolbar
	 * has on, the axis widened to hold them; each reported print in the window
	 * as a dashed rule with an "E" badge whose tip is the Earnings check's own
	 * finding; and the last price as a tag on the axis in the line's colour,
	 * the tick labels it would touch left out (their grid lines stay). `1D`
	 * and `5D` draw none of it and are exactly as they were.
	 *
	 * `5D` is five sessions of fifteen-minute closes when every one of them was
	 * collected: each session has a fifth of the width, placed on its own
	 * 09:30–16:00 clock as `1D` is, joined into one line across each
	 * overnight, and labelled at its start. Otherwise it is five daily
	 * closes, with the note `fiveDay` wrote above the plot saying why — never
	 * some sessions of one and some of the other.
	 *
	 * Overnight, from 21:00 until the pre-market's first bar, Nasdaq's `1D`
	 * read has rolled to a day with nothing in it yet, and `1D` draws the
	 * session that closed from the intraday store instead: its fifteen-minute
	 * closes as the session line and wash, from the previous close, under a
	 * note naming the session — the slot `5D`'s note takes. With none stored,
	 * it says so over a dashed line at that session's close, never an empty
	 * plot with nothing to say (`domain/overnightDay.ts`).
	 */

	const gradient = $props.id();

	const TOP = 14;
	const BOTTOM = 24;
	const LEFT = 4;
	/** The price axis, on the right as on a trading chart. */
	const AXIS = 58;
	/** Closer than this and the next date label is dropped. */
	const LABEL_GAP = 52;
	/** About half an axis label's width — "12:00", "Oct 30" — at the label size. */
	const LABEL_HALF = 16;
	/** The earnings badge: its top inside the plot, and its drawn size (the board's 18px). */
	const BADGE_TOP = 4;
	const BADGE = 18;

	/*
	 * Both measured. The height is CSS's to decide — 220px at desk widths, 199
	 * on a phone, where the chart is the full width of a narrow column and
	 * would otherwise be a strip, under a toolbar a line taller than the
	 * embed's — and the SVG is drawn to whatever it got.
	 */
	let width = $state(0);
	let H = $state(0);

	/** `1D`'s bars split by session, and the clock it spans. */
	/** `1D` overnight: the stored session, drawn in place of the empty read. */
	const night = $derived(range === '1D' ? overnight : undefined);
	/** `1D` overnight with nothing stored: the dated note over the last close alone. */
	const closeOnly = $derived(range === '1D' && !night ? overnightNote : undefined);
	// The close-only note is the dashed close alone: the evening's after-hours
	// print, which the header keeps until the night's first trade, is not
	// drawn on it as a point from another session.
	const day = $derived(range === '1D' && !night && !closeOnly ? intradayDay(bars, extended) : undefined);
	const clockWindow = $derived(day?.window ?? REGULAR_WINDOW);

	/** The intraday `5D`, when that is what is drawn. */
	const sessions = $derived(range === '5D' && fiveDay?.kind === 'intraday' ? fiveDay : undefined);
	/** The fallback's note, when `5D` is five daily closes. */
	const note = $derived(
		range === '5D' && fiveDay?.kind === 'daily' ? fiveDay.note : (night?.note ?? closeOnly?.note)
	);
	/** `5D` with its reads still out, or `1D` overnight's: a skeleton, not the daily line for a moment. */
	const waiting = $derived(
		(range === '5D' && bars !== undefined && fiveDay === undefined) || (range === '1D' && overnightWaiting)
	);

	/** Every point drawn, oldest first — what the hover snaps to and the axes span. */
	const points: ChartPoint[] = $derived(
		night ? night.points : day ? day.bars : sessions ? sessions.points : waiting ? [] : chartWindow(bars, range)
	);
	/** The regular session: the coloured line, its wash and its colour. On `1D` the extended bars are not in it. */
	const session = $derived(day ? day.regular : points);
	const xs = $derived(sessions ? sessions.xs : positions(points, range, clockWindow));
	const baseline = $derived(closeOnly ? closeOnly.close : baselineOf(points, range, prevClose));
	const last = $derived(points[points.length - 1]);
	const sessionLast = $derived(session[session.length - 1]);
	const up = $derived(
		sessionLast !== undefined && baseline !== undefined && sessionLast.close >= baseline
	);

	const plotW = $derived(Math.max(width - LEFT - AXIS, 1));
	const plotBottom = $derived(H - BOTTOM);

	/** The daily ranges, where the overlays, the markers and the tag are drawn. */
	const overlays = $derived(drawsOverlays(range));

	/** Each mean drawn, read at every point's date — `undefined` where it is not seeded yet. */
	const meanLines = $derived(
		overlays ? means.map((m) => ({ id: m.id, values: meanAt(points, m.series) })) : []
	);

	/** The reader's notes on the drawn points (#319); placed with the pins below. */
	const clock = $derived(pinClock(range, sessions !== undefined));
	const pinSet = $derived(waiting ? { pins: [], earlier: 0 } : notePins(notes, points, clock, range));

	/**
	 * The price span, padded so nothing touches the top or bottom edge: the
	 * closes, `1D`'s previous close, every mean drawn and every note's price
	 * (`priceDomain`).
	 */
	const bounds = $derived(
		priceDomain(
			points.map((b) => b.close),
			[
				...(range === '1D' ? [baseline] : []),
				...meanLines.flatMap((m) => m.values),
				...pinSet.pins.map((p) => p.price)
			]
		)
	);

	const xAt = (f: number) => LEFT + f * plotW;
	const yAt = (v: number) => TOP + ((bounds.hi - v) / (bounds.hi - bounds.lo)) * (plotBottom - TOP);

	/** Where each drawn point sits on screen, in the order `points` holds them. */
	const coords = $derived(points.map((b, i) => [xAt(xs[i]), yAt(b.close)] as const));

	const pathOf = (pts: (readonly [number, number])[]) =>
		pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');

	const preCount = $derived(day?.pre.length ?? 0);
	const sessionEnd = $derived(preCount + session.length);

	const sessionPts = $derived(coords.slice(preCount, sessionEnd));
	const line = $derived(sessions ? sessionPath(sessions, xAt, yAt) : pathOf(sessionPts));
	const area = $derived(
		sessions
			? sessionArea(sessions, xAt, yAt, plotBottom)
			: sessionPts.length
				? `${line}L${sessionPts[sessionPts.length - 1][0].toFixed(1)},${plotBottom}` +
					`L${sessionPts[0][0].toFixed(1)},${plotBottom}Z`
				: ''
	);

	/* ---- Curve morph & live comet (#501) -------------------------------- */

	const scope = $derived(`${symbol}|${range}`);
	const reducedMotion = new MediaQuery('(prefers-reduced-motion: reduce)');
	/** Authoritative regular-session open check, identical to `StatusCluster`. */
	const marketOpen = $derived(isRegularSession(tape.overview?.status, tape.overview?.sessionNow));

	const targetPoints: MorphPoint[] = $derived(
		width > 0 && H > 0 ? sessionPts.map(([x, y]) => ({ x, y })) : []
	);
	let morphPoints = $state<MorphPoint[] | null>(null);

	// Non-reactive animation bookkeeping: reading or mutating these inside the
	// `$effect` never schedules a reactive feedback loop.
	let committedScope = '';
	let committedDims = { width: 0, height: 0 };
	let lastVisualPoints: MorphPoint[] = [];
	let morphInFlight = false;

	$effect(() => {
		const next = targetPoints;
		const nextScope = scope;
		const nextW = width;
		const nextH = H;
		const reduce = reducedMotion.current;

		if (!next.length || nextW <= 0 || nextH <= 0) {
			morphPoints = null;
			morphInFlight = false;
			return;
		}

		const scopeChanged = committedScope !== '' && committedScope !== nextScope;
		const dimsChanged = committedDims.width !== nextW || committedDims.height !== nextH;
		// Morph on a reader-chosen range/symbol change (or continue an in-flight
		// morph if late extended/intraday bars refine the same scope). Snap on
		// viewport resize, overlay toggle, steady-state ticks, or reduced motion.
		const canMorph =
			!reduce &&
			lastVisualPoints.length > 0 &&
			(scopeChanged || (morphInFlight && !dimsChanged)) &&
			!seriesEqual(lastVisualPoints, next);

		committedScope = nextScope;
		committedDims = { width: nextW, height: nextH };

		if (!canMorph) {
			morphPoints = null;
			morphInFlight = false;
			lastVisualPoints = next;
			return;
		}

		const { from, to } = normalizeSeriesPair(lastVisualPoints, next, DEFAULT_MORPH_SAMPLES);
		if (!from.length || !to.length) {
			morphPoints = null;
			morphInFlight = false;
			lastVisualPoints = next;
			return;
		}

		let raf = 0;
		let cancelled = false;
		const start = performance.now();
		morphInFlight = true;
		morphPoints = from;
		lastVisualPoints = from;

		const tick = (now: number) => {
			if (cancelled) return;
			const progress = clamp01((now - start) / MORPH_DURATION_MS);
			if (progress >= 1) {
				morphPoints = null;
				morphInFlight = false;
				lastVisualPoints = next;
				return;
			}
			const frame = lerpPoints(from, to, easeOutCubic(progress));
			morphPoints = frame;
			lastVisualPoints = frame;
			raf = requestAnimationFrame(tick);
		};

		raf = requestAnimationFrame(tick);

		return () => {
			cancelled = true;
			cancelAnimationFrame(raf);
		};
	});

	const renderedLine = $derived(morphPoints ? buildLinePath(morphPoints) : line);
	const renderedArea = $derived(morphPoints ? buildAreaPath(morphPoints, plotBottom) : area);

	/** Endpoint coordinate, tracking the moving tip of a morphing regular curve. */
	const endCoord = $derived.by(() => {
		if (!last) return undefined;
		if (morphPoints?.length && last.session === undefined) {
			const tip = morphPoints[morphPoints.length - 1];
			return { x: tip.x, y: tip.y };
		}
		return { x: xAt(xs[xs.length - 1]), y: yAt(last.close) };
	});

	/*
	 * The grey line. The after-hours path starts from the session's last point
	 * so the line is continuous through 16:00; the pre-market one is only ever
	 * drawn before the session has a bar, so there is nothing for it to join.
	 */
	const preLine = $derived(pathOf(coords.slice(0, preCount)));
	const postLine = $derived(
		pathOf(coords.slice(sessionPts.length ? sessionEnd - 1 : sessionEnd))
	);
	const hasPost = $derived(coords.length > sessionEnd);

	/* ---- The evidence (#205) & calibrated price axis (#518) ------------- */

	/** The last price's tag on the axis: where it sits. Daily ranges only. */
	const tagY = $derived(overlays && last ? yAt(last.close) : undefined);
	/**
	 * Calibrated price ticks and visible labels: evaluates nice steps against
	 * the plot's measured height and the current price tag's clearance so the
	 * vertical axis consistently keeps 3–4 readable labels without colliding
	 * with the tag (`domain/chart.ts`). Every tick's grid line stays.
	 */
	const TAG_HALF = 11;
	const LABEL_HALF_HEIGHT = 7;
	const yAxis = $derived(
		calibratedPriceTicks(bounds.lo, bounds.hi, {
			plotHeight: plotBottom - TOP,
			top: TOP,
			minGap: plotBottom - TOP < 150 ? 20 : 26,
			tagY,
			tagClearance: TAG_HALF + LABEL_HALF_HEIGHT
		})
	);
	const yTicks = $derived(yAxis.ticks);
	const tickLabels = $derived(yAxis.labels);

	/** A mean as a path, broken where it has no value rather than bridged. */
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

	/** Each print in the window, on its session, with the Earnings check's words for it. */
	const marks = $derived(
		overlays
			? earningsMarks(prints, points, history, hour).map((m) => ({ ...m, x: xAt(xs[m.index]) }))
			: []
	);
	/*
	 * Badges closer than a press apart share one (`groupMarks`): 24px on a
	 * mouse, 44 on touch — the `--target` breakpoint (#189). The newest print
	 * holds the badge; the tip reads every print in the group, newest first.
	 */
	const touch = new MediaQuery('max-width: 1023px');
	const badges = $derived(
		groupMarks(marks, touch.current ? 44 : 24).map((group) => ({
			x: group[group.length - 1].x,
			key: group[group.length - 1].reported,
			marks: [...group].reverse()
		}))
	);
	let openBadge = $state<string | null>(null);
	const openGroup = $derived(badges.find((b) => b.key === openBadge));

	/* ---- Notes (#319) --------------------------------------------------- */

	/*
	 * The reader's notes as pins on the line, from `notePins` on the drawn
	 * points — the "E"'s x-scale — and merged where two heads would share a
	 * press (`stackPins`). One ink for every pin: a pin's tag is named in its
	 * tip, never coloured. A pin stands on its point, a 7px ring, an 8px stem
	 * and a 22px head, and hangs below it where standing would reach the top
	 * edge the "E" holds. They appear when the notes arrive, with no entrance.
	 */
	const PIN_RING = 7;
	const PIN_STEM = 8;
	const PIN_HEAD = 22;
	const PIN_REACH = PIN_RING / 2 + PIN_STEM + PIN_HEAD;
	const PIN_CEILING = BADGE_TOP + BADGE + 4;

	const pins = $derived(
		stackPins(
			pinSet.pins.map((p) => ({ ...p, x: xAt(xs[p.index]) })),
			touch.current ? 44 : PIN_HEAD + 4
		).map((p) => {
			const y = yAt(p.price);
			return { ...p, y, key: p.notes[0].id, hangs: pinHangs(y, PIN_REACH, PIN_CEILING), label: stackLabel(p.notes) };
		})
	);
	/** The earlier-notes chip's width, so `1D`'s "Prev close" label can start past it. */
	let earlierW = $state(0);
	/** Every note drawn, oldest first, for the card's ‹ ›. */
	const inView = $derived(pins.flatMap((p) => p.notes));

	/*
	 * What is open over the chart: the composer on a point, a pin's card, or
	 * a stack's list. Held with the name and range it was opened on, so a
	 * switch of either closes it without an effect.
	 */
	type Open =
		| { kind: 'compose'; scope: string; x: number; y: number; record: PointNote; sheet: boolean }
		| { kind: 'card'; scope: string; id: string; sheet: boolean }
		| { kind: 'list'; scope: string; key: string; sheet: boolean };
	let open = $state<Open | null>(null);
	const phone = new MediaQuery('max-width: 767px');

	const compose = $derived(
		open?.kind === 'compose' && open.scope === scope && noteWrite === 'write' ? open : undefined
	);
	const card = $derived.by(() => {
		if (open?.kind !== 'card' || open.scope !== scope) return undefined;
		const id = open.id;
		const pin = pins.find((p) => p.notes.some((n) => n.id === id));
		const at = inView.findIndex((n) => n.id === id);
		return pin && at >= 0 ? { pin, note: inView[at], position: at + 1, sheet: open.sheet } : undefined;
	});
	const list = $derived.by(() => {
		if (open?.kind !== 'list' || open.scope !== scope) return undefined;
		const key = open.key;
		const pin = pins.find((p) => p.key === key && p.notes.length > 1);
		return pin ? { pin, sheet: open.sheet } : undefined;
	});
	/** The pin whose card or list is open: it takes the cyan ring. */
	const selected = $derived(card?.pin.key ?? list?.pin.key);

	/** Whether a float anchored at `x` opens to its left. */
	const flipAt = (x: number) => x > LEFT + plotW - 350;

	let pinPointer = 'mouse';
	function openPin(pin: (typeof pins)[number]) {
		const sheet = pinPointer !== 'mouse' || phone.current;
		openBadge = null;
		if (selected === pin.key) open = null;
		else {
			metrics.track('notes.open');
			if (pin.notes.length > 1) open = { kind: 'list', scope, key: pin.key, sheet };
			else open = { kind: 'card', scope, id: pin.notes[0].id, sheet };
		}
	}

	function step(by: -1 | 1) {
		if (!card) return;
		const next = inView[card.position - 1 + by];
		if (next) open = { kind: 'card', scope, id: next.id, sheet: card.sheet };
	}

	function close() {
		open = null;
	}

	/** Opens the composer on the drawn point at `index`. */
	function write(index: number, sheet: boolean) {
		const point = points[index];
		if (!point) return;
		const next = points[index + 1];
		const record = pointNote(point, clock, {
			last: index === points.length - 1,
			sessionEnd: sessions !== undefined && next !== undefined && pointDay(next.date, clock) !== pointDay(point.date, clock),
			headerBasis
		});
		open = { kind: 'compose', scope, x: xAt(xs[index]), y: yAt(point.close), record, sheet };
		release();
	}

	/** A press outside the chart's floats and pins closes them, and lets go of a held crosshair. */
	function onwindowdown(e: PointerEvent) {
		const target = e.target as Element | null;
		if (!target?.closest) return;
		if (target.closest('[data-note-float]') || target.closest('[data-note-layer]') || target.closest('.pin') || target.closest('.tip-wrap')) return;
		if (open && !target.closest('.hit')) open = null;
		if (held && !plotEl?.contains(target)) release();
	}

	/**
	 * Date labels, thinned so none crowds the one before it at this width. A
	 * label at either edge is anchored inward rather than centred, so it stays
	 * on the chart instead of being cut or dropped.
	 */
	const xTicks = $derived.by(() => {
		const kept: { x: number; label: string; anchor: 'start' | 'middle' | 'end'; mid: number }[] = [];
		// No hours under a plot with nothing on it: overnight's close-only note.
		if (!points.length) return kept;
		for (const t of sessions ? fiveDayTicks(sessions) : timeTicks(points, range, clockWindow)) {
			const x = xAt(t.x);
			// A session's label starts where the session does, so each reads as
			// the heading of its fifth rather than straddling the overnight.
			const anchor = sessions ? 'start' : x < LEFT + 24 ? 'start' : x > LEFT + plotW - 24 ? 'end' : 'middle';
			// Measured between the labels' middles, not their anchors: a label
			// anchored inward at the edge reads half a label further in, and was
			// crowding the next one (10:00 against 12:00 on a phone).
			const mid = anchor === 'start' ? x + LABEL_HALF : anchor === 'end' ? x - LABEL_HALF : x;
			if (kept.length && mid - kept[kept.length - 1].mid < LABEL_GAP) continue;
			kept.push({ x, label: t.label, anchor, mid });
		}
		return kept;
	});

	/* ---- Hover ---------------------------------------------------------- */

	let pointer = $state<number | null>(null);
	/** The pointer's height in the plot, to tell a point on the line from empty plot. */
	let pointerY = $state<number | null>(null);
	/**
	 * A touch keeps its crosshair after the finger lifts, while a note can be
	 * written or the reader told how: the tip then carries "Add note", since
	 * a touch screen has no hover. Released by a press anywhere else.
	 */
	let held = $state(false);
	let lastPointer = $state('mouse');
	let plotEl = $state<HTMLElement>();
	/** How near the line, in pixels, the pointer counts as on it. */
	const LINE_REACH = 18;

	/** The bar nearest the pointer — the crosshair snaps to data, not to pixels. */
	const hovered = $derived.by(() => {
		if (pointer === null || !points.length) return null;
		const f = (pointer - LEFT) / plotW;
		let best = 0;
		for (let i = 1; i < xs.length; i++) {
			if (Math.abs(xs[i] - f) < Math.abs(xs[best] - f)) best = i;
		}
		return { bar: points[best], x: xAt(xs[best]), y: yAt(points[best].close) };
	});

	/**
	 * True only when the regular NY session is genuinely open and the rightmost
	 * point is a live regular-session endpoint (never pre-market, after-hours,
	 * overnight, closed, or while scrubbing).
	 */
	const liveComet = $derived(
		marketOpen &&
			last !== undefined &&
			!hovered &&
			last.session === undefined &&
			!night &&
			!closeOnly &&
			sessionPts.length > 0
	);

	function track(e: PointerEvent) {
		const box = (e.currentTarget as Element).getBoundingClientRect();
		pointer = e.clientX - box.left + LEFT;
		pointerY = e.clientY - box.top;
		lastPointer = e.pointerType;
		held = false;
		// `5D`'s intraday points are dated to the minute, as `1D`'s are.
		if (hovered) onhover?.({ bar: hovered.bar, range: sessions ? '1D' : range });
	}

	function leave(e: PointerEvent) {
		if (e.pointerType !== 'mouse' && noteWrite && pointer !== null) {
			held = true;
			return;
		}
		release();
	}

	function release() {
		held = false;
		pointer = null;
		pointerY = null;
		onhover?.(null);
	}

	/** The index of the point under the crosshair. */
	const hoveredIndex = $derived(hovered ? points.indexOf(hovered.bar) : -1);
	/** A mouse over a price point, where a click writes a note. */
	const onLine = $derived(
		hovered !== null && pointerY !== null && lastPointer === 'mouse' && Math.abs(pointerY - hovered.y) <= LINE_REACH
	);
	const cyan = $derived(noteWrite === 'write' && (onLine || held));

	function click() {
		if (noteWrite !== 'write' || !onLine || hoveredIndex < 0) return;
		write(hoveredIndex, phone.current);
	}

	/* A bar's move from its own basis: an after-hours bar from the session's
	   close, every other from the baseline (`moveBasis`). */
	const change = (bar: { close: number; session?: ApiBarSession }) => {
		const from = day ? moveBasis(bar, day, baseline, sessionClose) : baseline;
		return from ? `${signed(((bar.close - from) / from) * 100)}%` : undefined;
	};

	const summary = $derived(
		points.length && last
			? `${symbol}, ${range}: ${num(points[0].close)} to ${num(last.close)}` +
					(change(last) ? `, ${change(last)}` : '') +
					(last.session === 'post'
						? ' after hours'
						: last.session === 'pre'
							? ' pre-market'
							: last.session === 'night'
								? ' overnight'
								: '')
			: closeOnly
				? `${symbol}, ${range}: ${closeOnly.note}`
				: `${symbol} price chart`
	);
</script>

<svelte:window onpointerdown={onwindowdown} />

<div class="chart">
	{#if note}
		<p class="note">{note}</p>
	{/if}
	<!-- Measured here rather than on `.chart`, whose padding clientWidth counts. -->
	<div class="plot" bind:clientWidth={width} bind:clientHeight={H} bind:this={plotEl}>
		{#if (points.length || closeOnly) && width > 0 && H > 0}
			<svg {width} height={H} role="img" aria-label={summary}>
				<defs>
					<linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
						<stop offset="0%" class="wash-top" class:up class:down={!up} />
						<stop offset="100%" class="wash-bottom" class:up class:down={!up} />
					</linearGradient>
				</defs>

				{#each yTicks as tick (tick)}
					<line x1={LEFT} y1={yAt(tick)} x2={LEFT + plotW} y2={yAt(tick)} class="grid" />
				{/each}
				{#each tickLabels as tick (tick)}
					<text x={width - 6} y={yAt(tick) + 3} class="price-tick">{num(tick)}</text>
				{/each}

				{#each marks as mark (mark.reported)}
					<line
						x1={mark.x}
						y1={BADGE_TOP + BADGE + 4}
						x2={mark.x}
						y2={plotBottom}
						class="earnings-rule"
						data-reported={mark.reported}
					/>
				{/each}

				{#each xTicks as tick (tick.label + tick.x)}
					<text x={tick.x} y={H - 7} text-anchor={tick.anchor} class="time-tick">{tick.label}</text>
				{/each}

				{#if range === '1D' && baseline !== undefined}
					<line
						x1={LEFT}
						y1={yAt(baseline)}
						x2={LEFT + plotW}
						y2={yAt(baseline)}
						class="baseline"
					/>
					<!-- Past the earlier-notes chip where it is drawn, which would cover it. -->
					<text x={LEFT + 4 + (notes && pinSet.earlier ? earlierW + 8 : 0)} y={yAt(baseline) - 5} class="baseline-label">
						{closeOnly ? 'Close' : 'Prev close'} {num(baseline)}
					</text>
				{/if}

				{#if renderedArea}
					<path d={renderedArea} fill="url(#{gradient})" />
				{/if}
				{#each meanLines as mean (mean.id)}
					<path d={meanPath(mean.values)} class="mean-line" data-mean={mean.id} />
				{/each}
				{#if preCount}
					<path d={preLine} class="line extended" data-session="pre" />
				{/if}
				{#if renderedLine}
					<path d={renderedLine} class="line" class:up class:down={!up} />
				{/if}
				{#if hasPost}
					<path d={postLine} class="line extended" data-session="post" />
				{/if}

				{#if endCoord && last && !hovered}
					{#if liveComet && !reducedMotion.current}
						<circle cx={endCoord.x} cy={endCoord.y} r="6.5" class="comet-halo" class:up class:down={!up} />
						<circle
							cx={endCoord.x}
							cy={endCoord.y}
							r="3.5"
							class="comet-pulse"
							class:up
							class:down={!up}
							data-live-comet="true"
						/>
					{/if}
					<circle
						cx={endCoord.x}
						cy={endCoord.y}
						r="3.5"
						class="dot"
						class:live={liveComet}
						class:extended={last.session !== undefined}
						class:up={last.session === undefined && up}
						class:down={last.session === undefined && !up}
					/>
				{/if}

				{#if hovered}
					<line x1={hovered.x} y1={TOP} x2={hovered.x} y2={plotBottom} class="crosshair" class:cyan />
					<circle
						cx={hovered.x}
						cy={hovered.y}
						r="4"
						class="dot"
						class:cyan
						class:extended={!cyan && hovered.bar.session !== undefined}
						class:up={!cyan && hovered.bar.session === undefined && up}
						class:down={!cyan && hovered.bar.session === undefined && !up}
					/>
				{/if}

				<rect
					x={LEFT}
					y={0}
					width={plotW}
					height={H}
					class="hit"
					class:writes={onLine && noteWrite === 'write'}
					role="presentation"
					onpointermove={track}
					onpointerdown={track}
					onpointerleave={leave}
					onclick={click}
				/>
			</svg>

			{#if tagY !== undefined && last}
				<!-- HTML rather than SVG text, so the contrast pass reads it. -->
				<span
					class="price-tag"
					class:up
					class:down={!up}
					style:--y="{tagY}px"
					aria-hidden="true">{num(last.close)}</span
				>
			{/if}

			{#each badges as badge (badge.key)}
				<button
					type="button"
					class="earnings-badge target"
					style:--x="{badge.x}px"
					aria-label="Earnings · {badge.marks.map((m) => `${m.label}: ${m.finding}`).join('; ')}"
					aria-expanded={openBadge === badge.key}
					onpointerenter={(e) => e.pointerType === 'mouse' && (openBadge = badge.key)}
					onpointerleave={(e) => e.pointerType === 'mouse' && (openBadge = null)}
					onfocus={() => (openBadge = badge.key)}
					onblur={() => (openBadge = null)}
					onclick={() => (openBadge = openBadge === badge.key ? null : badge.key)}
				>
					E
				</button>
			{/each}

			{#if openGroup}
				{@const flip = openGroup.x > LEFT + plotW - 220}
				<div class="tip mark-tip" class:flip style:--x="{openGroup.x}px" aria-hidden="true">
					{#each openGroup.marks as mark (mark.reported)}
						<span class="tip-date">{mark.label}</span>
						<span class="tip-finding">{mark.finding}</span>
					{/each}
				</div>
			{/if}

			{#each pins as pin (pin.key)}
				<!-- A pin is a button, as the "E" is: its title and name are its note's. -->
				<button
					type="button"
					class="pin"
					class:hangs={pin.hangs}
					class:selected={selected === pin.key}
					style:--x="{pin.x}px"
					style:--y="{pin.y}px"
					title={pin.label}
					aria-label={pin.label}
					aria-haspopup="dialog"
					aria-expanded={selected === pin.key}
					onpointerdown={(e) => (pinPointer = e.pointerType)}
					onclick={() => openPin(pin)}
				>
					<span class="pin-head target" class:stack={pin.notes.length > 1}>
						<NoteIcon size="13" aria-hidden="true" />
						{#if pin.notes.length > 1}<b>{pin.notes.length}</b>{/if}
					</span>
					<span class="pin-stem" aria-hidden="true"></span>
					<span class="pin-ring" aria-hidden="true"></span>
				</button>
			{/each}

			{#if notes && pinSet.earlier}
				<button
					type="button"
					class="earlier target"
					bind:clientWidth={earlierW}
					onclick={() => {
						metrics.track('notes.open');
						goto(notesHref(symbol));
					}}
				>
					{earlierLabel(pinSet.earlier)}
				</button>
			{/if}

			{#if hovered}
				{@const flip = hovered.x > LEFT + plotW - 150}
				{@const move = change(hovered.bar)}
				<div class="tip-wrap" class:flip style:--x="{hovered.x}px">
					<div class="tip" aria-hidden="true">
						<span class="tip-price">{num(hovered.bar.close)}</span>
						{#if move}
							<span class="tip-move" class:up={move.startsWith('+')} class:down={!move.startsWith('+')}>
								{move}
							</span>
						{/if}
						<span class="tip-date">{pointLabel(hovered.bar, sessions ? '1D' : range)}</span>
						{#if noteWrite === 'signin'}
							<span class="tip-hint">Sign in to add a note</span>
						{:else if noteWrite === 'write' && onLine}
							<span class="tip-add">+ Click to add a note</span>
						{/if}
					</div>
					{#if held && noteWrite === 'write' && hoveredIndex >= 0}
						<button type="button" class="add-note" onclick={() => write(hoveredIndex, true)}>
							+ Add note
						</button>
					{/if}
				</div>
			{/if}

			{#if compose}
				<NoteFloat label="New note on {symbol}" sheet={compose.sheet} x={compose.x} y={compose.y} flip={flipAt(compose.x)} onclose={close}>
					<ChartComposer {symbol} record={compose.record} {stance} onclose={close} />
				</NoteFloat>
			{:else if card}
				<NoteFloat
					label="Note {card.position} of {inView.length} on {symbol}"
					sheet={card.sheet}
					x={card.pin.x}
					y={card.pin.hangs ? card.pin.y : card.pin.y - PIN_REACH}
					flip={flipAt(card.pin.x)}
					onclose={close}
				>
					{#key card.note.id}
						<PinCard
							{symbol}
							note={card.note}
							position={card.position}
							total={inView.length}
							{headline}
							onstep={step}
							onclose={close}
						/>
					{/key}
				</NoteFloat>
			{:else if list}
				<NoteFloat
					label={list.pin.label}
					sheet={list.sheet}
					x={list.pin.x}
					y={list.pin.hangs ? list.pin.y : list.pin.y - PIN_REACH}
					flip={flipAt(list.pin.x)}
					width={260}
					onclose={close}
				>
					<PinList
						notes={list.pin.notes}
						onpick={(id) => (open = { kind: 'card', scope, id, sheet: list.sheet })}
					/>
				</NoteFloat>
			{/if}
		{:else if !points.length}
			<div class="state">
				{#if waiting || (bars === undefined && (!settled || pending))}
					<Skeleton height="100%" radius="var(--r-chip)" />
				{:else if bars === undefined && error}
					<ErrorPanel title="The chart could not load" detail={error} {onretry} />
				{:else}
					<p class="empty">No price history for {symbol}.</p>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.chart {
		flex: none;
		/* The design's chart block, the same height as the TradingView embed at
		   every width, so switching between the two moves nothing else on the
		   page. The skeleton fills the same box. */
		height: 220px;
		padding: 6px 14px 0;
		position: relative;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	/* The fallback's reason, inside the chart's own box: the block keeps its
	   height, and the plot below takes what is left. */
	.note {
		flex: none;
		margin: 0 0 2px;
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	/* A phone: 240 was the chart before #205 put the mean toggles on a line
	   of their own above it, and 199 gave that line's height back. #209 drew
	   the range chips 44px tall and the sentence at 19 on a 25px line, 34px
	   more above the drawer, and the plot gives 31 of it back, so the
	   drawer's tabs stay inside the phone suite's budget. */
	@media (max-width: 767px) {
		.chart {
			height: 168px;
			/* The plot on the page's left edge, under the readout's text. */
			padding-inline: var(--phone-gutter);
		}
	}

	/* The positioning box for what is drawn over the SVG in HTML: the tips,
	   the price tag and the earnings badges. */
	.plot {
		flex: 1;
		min-height: 0;
		min-width: 0;
		position: relative;
	}

	svg {
		display: block;
	}

	.grid {
		stroke: var(--ink-line-faint);
		stroke-width: 1;
	}

	.price-tick {
		font-family: var(--font-num);
		font-size: var(--text-label);
		fill: var(--ink-label);
		text-anchor: end;
	}

	.time-tick {
		font-family: var(--font-num);
		font-size: var(--text-label);
		fill: var(--ink-label);
	}

	.baseline {
		stroke: var(--ink-line-strong);
		stroke-width: 1;
		stroke-dasharray: 3 4;
	}

	.baseline-label {
		font-family: var(--font-num);
		font-size: var(--text-label);
		fill: var(--ink-tertiary);
	}

	.line {
		fill: none;
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
		transition: stroke var(--dur-tick) var(--ease);
	}

	.line.up,
	.dot.up {
		stroke: var(--up);
	}

	.line.down,
	.dot.down {
		stroke: var(--down);
	}

	/* The extended hours: a muted ink, never `--up` or `--down`, and no wash. */
	.line.extended,
	.dot.extended {
		stroke: var(--chart-extended);
	}

	.line.extended {
		stroke-width: 1.5;
	}

	.dot {
		fill: var(--panel);
		stroke-width: 2;
		pointer-events: none;
		transition:
			stroke var(--dur-tick) var(--ease),
			fill var(--dur-tick) var(--ease);
	}

	/* Live regular-session endpoint core: solid directional fill framed by the panel surface. */
	.dot.live.up {
		fill: var(--up);
		stroke: var(--panel);
		stroke-width: 1.5;
	}

	.dot.live.down {
		fill: var(--down);
		stroke: var(--panel);
		stroke-width: 1.5;
	}

	/* Soft ambient glow & radar pulse ring around the live regular-session endpoint (#501). */
	.comet-halo {
		pointer-events: none;
		opacity: 0.22;
		transition: fill var(--dur-tick) var(--ease);
	}

	:global([data-theme='light']) .comet-halo {
		opacity: 0.18;
	}

	.comet-halo.up {
		fill: var(--up);
	}

	.comet-halo.down {
		fill: var(--down);
	}

	.comet-pulse {
		fill: none;
		stroke-width: 1.5;
		pointer-events: none;
		transform-box: fill-box;
		transform-origin: center;
		transition: stroke var(--dur-tick) var(--ease);
		animation: comet-radar calc(var(--dur-pulse) * 1.25) var(--ease) infinite;
	}

	.comet-pulse.up {
		stroke: var(--up);
	}

	.comet-pulse.down {
		stroke: var(--down);
	}

	@keyframes comet-radar {
		0% {
			transform: scale(1);
			opacity: 0.72;
		}
		70% {
			transform: scale(3.2);
			opacity: 0;
		}
		100% {
			transform: scale(3.2);
			opacity: 0;
		}
	}

	.wash-top,
	.wash-bottom {
		transition: stop-color var(--dur-tick) var(--ease);
	}

	.wash-top.up {
		stop-color: var(--up);
		stop-opacity: 0.18;
	}

	.wash-top.down {
		stop-color: var(--down);
		stop-opacity: 0.18;
	}

	.wash-bottom {
		stop-opacity: 0;
	}

	.wash-bottom.up {
		stop-color: var(--up);
	}

	.wash-bottom.down {
		stop-color: var(--down);
	}

	.crosshair {
		stroke: var(--ink-line-strong);
		stroke-width: 1;
	}

	/* Over a price point where a click writes a note: the control's cyan,
	   never a direction. */
	.crosshair.cyan,
	.dot.cyan {
		stroke: var(--accent);
	}

	.hit {
		fill: transparent;
		cursor: crosshair;
		/* A vertical swipe over the chart still scrolls the page on a phone;
		   a horizontal one scrubs the line. */
		touch-action: pan-y;
	}

	.tip {
		position: absolute;
		top: 4px;
		left: calc(var(--x) + 12px);
		display: grid;
		gap: 1px;
		padding: 6px 8px;
		background: var(--raised);
		border: 1px solid var(--ink-line);
		border-radius: var(--r-chip);
		pointer-events: none;
		white-space: nowrap;
	}

	.tip.flip {
		left: auto;
		right: calc(100% - var(--x) + 12px);
	}

	/* The hover tip, and under it on touch the "Add note" button. The wrap
	   takes the tip's place; the tip inside it is laid out in it. */
	.tip-wrap {
		position: absolute;
		top: 4px;
		left: calc(var(--x) + 12px);
		z-index: 3;
		display: grid;
		justify-items: start;
		gap: 4px;
		pointer-events: none;
	}

	.tip-wrap.flip {
		left: auto;
		right: calc(100% - var(--x) + 12px);
		justify-items: end;
	}

	.tip-wrap .tip {
		position: static;
	}

	.tip-add {
		font-size: var(--text-small);
		color: var(--accent-text);
	}

	.tip-hint {
		font-size: var(--text-small);
		color: var(--ink-label);
	}

	.add-note {
		pointer-events: auto;
		min-height: var(--target);
		padding: 0 12px;
		border-radius: var(--r-control);
		background: var(--accent-chip);
		color: var(--accent-text);
		font-size: var(--text-ui);
		white-space: nowrap;
	}

	.hit.writes {
		cursor: pointer;
	}

	/* A note's pin (#319): a 7px ring on the line, an 8px stem and a 22px
	   head holding the Note icon — one ink for every note, on the panel with
	   an ink ring. The button's foot is the ring's centre, so the ring sits
	   on the point; a hanging pin turns over below it, clear of the "E" row. */
	.pin {
		position: absolute;
		left: var(--x);
		top: calc(var(--y) + var(--pin-ring) / 2);
		z-index: 2;
		display: flex;
		flex-direction: column;
		align-items: center;
		transform: translate(-50%, -100%);
		--pin-ring: 7px;
		color: var(--ink-body);
	}

	.pin.hangs {
		flex-direction: column-reverse;
		top: calc(var(--y) - var(--pin-ring) / 2);
		transform: translate(-50%, 0);
	}

	.pin-head {
		width: 22px;
		height: 22px;
		display: inline-grid;
		grid-auto-flow: column;
		place-items: center;
		gap: 2px;
		border-radius: var(--r-tag);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--ink-line-strong);
	}

	.pin-head.stack {
		width: auto;
		padding: 0 4px;
	}

	.pin-head b {
		font-family: var(--font-num);
		font-size: var(--text-tag);
		font-weight: 500;
	}

	.pin-head.target::after {
		transform: translate(-50%, -50%);
	}

	.pin-stem {
		width: 1px;
		height: 8px;
		background: var(--ink-line-strong);
	}

	.pin-ring {
		width: var(--pin-ring);
		height: var(--pin-ring);
		box-sizing: border-box;
		border-radius: var(--r-round);
		background: var(--panel);
		box-shadow: inset 0 0 0 1.5px var(--ink-body);
	}

	.pin:hover .pin-head {
		box-shadow: inset 0 0 0 1px var(--ink-mark);
	}

	/* The open pin: the cyan selected ring, as a selected row is tinted. */
	.pin.selected .pin-head {
		background: var(--accent-selected);
		box-shadow: inset 0 0 0 1.5px var(--accent);
		color: var(--accent-text);
	}

	.pin.selected .pin-stem {
		background: var(--accent);
	}

	.pin.selected .pin-ring {
		box-shadow: inset 0 0 0 1.5px var(--accent);
	}

	/* Notes before the range: a chip on the left edge that opens the Notes tab. */
	.earlier {
		position: absolute;
		left: 0;
		top: 4px;
		z-index: 2;
		display: inline-flex;
		align-items: center;
		height: 22px;
		padding: 0 8px;
		border-radius: var(--r-chip);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--ink-line);
		font-size: var(--text-small);
		color: var(--ink-secondary);
		white-space: nowrap;
	}

	.earlier:hover {
		color: var(--ink-body);
	}

	/* An earnings badge's tip opens under the badge, beside its rule. */
	.mark-tip {
		top: 26px;
		gap: 2px;
		max-width: min(320px, 70vw);
		white-space: normal;
	}

	.tip-finding {
		font-size: var(--text-small);
		color: var(--ink-body);
	}

	.tip-finding:not(:last-child) {
		margin-bottom: 4px;
	}

	/* The last price on the axis, filled in the line's colour with dark ink,
	   right-aligned where the tick labels are. */
	.price-tag {
		position: absolute;
		right: 0;
		top: calc(var(--y) - 11px);
		height: 22px;
		display: inline-flex;
		align-items: center;
		padding: 0 6px;
		border-radius: var(--r-chip);
		font-family: var(--font-num);
		font-size: var(--text-small);
		font-weight: 500;
		color: var(--chart-tag-ink);
		pointer-events: none;
		white-space: nowrap;
		transition: background-color var(--dur-tick) var(--ease);
	}

	.price-tag.up {
		background: var(--up);
	}

	.price-tag.down {
		background: var(--down);
	}

	@media (prefers-reduced-motion: reduce) {
		.line,
		.dot,
		.wash-top,
		.wash-bottom,
		.price-tag,
		.comet-halo,
		.comet-pulse {
			transition: none;
		}

		.comet-halo,
		.comet-pulse {
			display: none;
			animation: none;
		}
	}

	.earnings-rule {
		stroke: var(--chart-earnings-rule);
		stroke-width: 1;
		stroke-dasharray: 3 3;
	}

	/* The board's badge: 18px, the raised fill, an ink ring. It takes a
	   `--target` press (#189), reaching down from its top rather than up into
	   the toolbar above the chart. */
	.earnings-badge {
		position: absolute;
		top: 4px;
		left: calc(var(--x) - 9px);
		width: 18px;
		height: 18px;
		display: grid;
		place-items: center;
		border-radius: var(--r-round);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--ink-line-strong);
		font-family: var(--font-num);
		font-size: var(--text-label);
		font-weight: 500;
		line-height: 1;
		color: var(--ink-body);
	}

	.earnings-badge.target::after {
		top: 0;
		transform: translateX(-50%);
	}

	.earnings-badge:hover,
	.earnings-badge[aria-expanded='true'] {
		box-shadow: inset 0 0 0 1px var(--ink-mark);
	}

	.tip-price {
		font-family: var(--font-num);
		font-size: var(--text-control);
		color: var(--ink-body);
	}

	.tip-move {
		font-family: var(--font-num);
		font-size: var(--text-row);
	}

	.tip-move.up {
		color: var(--up-text);
	}

	.tip-move.down {
		color: var(--down-text);
	}

	.tip-date {
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-tertiary);
	}

	.state {
		height: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.empty {
		margin: 0;
		font-size: var(--text-ui);
		color: var(--ink-label);
	}
</style>
