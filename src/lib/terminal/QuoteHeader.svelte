<script lang="ts">
	import type { Snippet } from 'svelte';
	import Moon from 'phosphor-svelte/lib/Moon';
	import Sparkle from 'phosphor-svelte/lib/Sparkle';
	import SunHorizon from 'phosphor-svelte/lib/SunHorizon';
	import { extendedAsOf, extendedStamp, priceStamp, stampParts } from '$lib/domain/priceStamp';
	import { tape } from '$lib/state/tape.svelte';
	import type { QuoteView } from '$lib/domain/quote';
	import type { SymbolView } from '$lib/data/view';
	import type { Tick } from '$lib/state/live.svelte';
	import NumberFlow from '$lib/ui/NumberFlow.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import { NONE, numOr } from '$lib/domain/format';

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
		quote: QuoteView;
		/**
		 * The company record has not settled.
		 *
		 * Separate from the view's own `pending`, because the strip is fed by two
		 * requests that land at different times: the snapshot brings the session
		 * range, the company record brings market cap, the 52-week range and the
		 * earnings date. Each cell says which it wants (`StripCell.from`) so a
		 * settled half is never held back by an unsettled one.
		 */
		companyPending?: boolean;
		/**
		 * The symbol's last price change, from `live.tick()`.
		 *
		 * A prop rather than a store read, for the same reason the numbers are
		 * formatted upstream: this header has no opinion about where its data
		 * comes from. It is also the only way the header and the rail cannot
		 * flash differently — both are handed the one computation rather than
		 * each making their own.
		 */
		tick?: Tick;
		/** The extended print's last change of price (`company.get(s).extendedTick`), for its flash. */
		afterTick?: Tick;
		/** How often the page asks for the extended print again, ms (`company.extendedPollMs`). */
		afterPollMs?: number;
		/**
		 * Close price of the bar under `PriceChart`'s crosshair pointer (#500).
		 * Rolls the headline price smoothly to the scrubbed bar without faking a
		 * live tick flash, and rolls back to spot on pointer leave.
		 */
		scrubPrice?: number;
		/**
		 * Corner actions (Notes + Share), permanently anchored in the quote
		 * header across all viewports (#524).
		 */
		action?: Snippet;
	}

	// Formatted upstream by the page rather than derived here, so the header has
	// no opinion about where its numbers come from and stays testable as markup.
	let {
		view,
		quote: q,
		companyPending = false,
		tick,
		afterTick,
		afterPollMs,
		scrubPrice,
		action
	}: Props = $props();

	const scrubbing = $derived(scrubPrice !== undefined && Number.isFinite(scrubPrice));
	const displayPrice = $derived(scrubbing ? numOr(scrubPrice) : q.last);

	/*
	 * The after-hours line only exists when there is an after-hours print.
	 *
	 * It used to render unconditionally, showing `signed(change * 0.12)` — twelve
	 * percent of the day's move. That was not a price anything traded at; it was a
	 * constant times another number, displayed in the position where a reader
	 * expects a real last sale. Mid-session, and for any name that did not trade
	 * outside hours, the correct thing to draw is nothing.
	 */
	const after = $derived(q.afterHours);

	/*
	 * How current the extended print is, on the headline stamp's `as-of` line
	 * and named for its session, in the same voice: when it traded, on the reader's clock, and how often it is re-read
	 * ("7:19 PM PST · refreshes every 1 min"). Outside the session it is the
	 * one price on the page that moves, and the headline's own stamp only
	 * names the close (owner, 6 November 2026). The words are
	 * `domain/priceStamp.ts`'s; no `tradedAt`, no time — never when we asked.
	 * The session is drawn as a mark (`sessionMark`), not spelled.
	 *
	 * The print's price is set in the body ink and its move in --up / --down by
	 * its sign, as the headline's is (owner, 10 November 2026); only the icon
	 * stays muted. Same size as before.
	 */
	const afterStamp = $derived.by(() => {
		if (!after) return undefined;
		const s = extendedStamp({
			session: after.session,
			tradedAt: after.tradedAt,
			now: Date.now(),
			refreshMs: after.refreshMs,
			pollMs: afterPollMs
		});
		return s && extendedAsOf(after.session, s);
	});

	/*
	 * This flag was computed here and never referenced — the header printed a
	 * dash for a price that had not arrived, which reads as "this symbol has no
	 * last sale" rather than "wait a moment". Wired to the skeletons below now.
	 */
	const pending = $derived(q.pricePending);

	/*
	 * How current the headline is, beside it: when the price was read, on the
	 * reader's own clock, and how often its tier is repriced — or, outside the
	 * session, which session's close it is. This replaced the top bar's
	 * `DELAYED PX` chip and refresh countdown, which read as if they applied to
	 * every name when the 20-second cadence is the fast tier's alone (owner,
	 * November 2026). The words are `domain/priceStamp.ts`'s; the cadence is
	 * the server's (`ApiSnapshot.refreshMs`). No time, no line.
	 *
	 * `Date.now()` only tells today's reading from an older one; the stamp is
	 * recomputed with every price that lands, so it needs no tick of its own.
	 */
	const stamp = $derived(
		pending || !view
			? undefined
			: priceStamp({
					at: view.pricedAt,
					now: Date.now(),
					basis: view.basis,
					closeDate: view.closeDate,
					marketClose: tape.overview?.lastSession,
					refreshMs: view.refreshMs
				})
	);

	const cellPending = (from: 'snapshot' | 'company' | 'both'): boolean =>
		from === 'company' ? companyPending : from === 'both' ? companyPending || pending : pending;
</script>

<!-- A stamp's time in the measure's face, its words in the UI's (#198). -->
{#snippet stampText(st: { text: string; time?: string })}
	{@const p = stampParts(st)}{p.before}{#if p.time}<span class="time">{p.time}</span>{/if}{p.after}
{/snippet}

<!-- The session an extended print belongs to, as an icon in place of the words
     "After hours" / "Pre-market" (owner, 7 November 2026): a moon after the
     close, a sunrise before the open, and stars — the night sky — for the
     overnight print, Nasdaq's Night Session (owner, 11 December 2026). Not
     decoration: it is the label, so the
     image carries the words as its name and its hover title, and a screen
     reader still hears "After hours 342.88". The glyph is `currentColor`, 1em
     of the text beside it — never --up/--down or the accent. -->
{#snippet sessionMark(session: 'pre' | 'post' | 'night')}
	{@const word = session === 'pre' ? 'Pre-market' : session === 'night' ? 'Overnight' : 'After hours'}
	<span class="session-mark" role="img" aria-label={word} title={word}>
		{#if session === 'pre'}
			<SunHorizon size="1em" aria-hidden="true" />
		{:else if session === 'night'}
			<Sparkle size="1em" aria-hidden="true" />
		{:else}
			<Moon size="1em" aria-hidden="true" />
		{/if}
	</span>
{/snippet}

<header class="quote island">
	<div class="top">
		<!-- Identity: the symbol over its name (#202). The logo is Overview's
		     profile block's alone (owner, 18 November 2026). No symbol is
		     the terminal waiting to learn which one to open; the tag would
		     otherwise print a dash there, for a name nobody has asked about. A
		     name with no industry and no sector draws no tag at all. -->
		<div class="ident">
			<div class="titles">
				<div class="line">
					{#if q.symbol}
						<span class="symbol">{q.symbol}</span>
						{#if q.exchange}<span class="exchange">{q.exchange}</span>{/if}
					{:else}
						<Skeleton width="96px" height="var(--text-symbol)" radius="3px" />
					{/if}
				</div>
				{#if q.symbol}
					<div class="sub">
						<span class="name" title={q.name}>{q.name}</span>
						{#if q.tag}
							<span class="tag" title={q.tag}>{q.tag}</span>
						{/if}
					</div>
				{/if}
			</div>
		</div>

		<div class="price">
			<div class="price-line">
				{#if pending}
					<Skeleton width="160px" height="calc(var(--text-price) * 0.8)" radius="3px" />
					<Skeleton width="104px" height="18px" />
				{:else}
					<!-- Keeps `NumberFlow` mounted across live ticks so odometer digit
					     reels roll smoothly without resetting; alternating keyframe names
					     via `data-tick-phase` replay the directional flash on consecutive
					     same-direction ticks without remounting or JS timers (#500). -->
					<span
						class="last"
						data-tick={tick?.dir}
						data-tick-phase={tick ? tick.seq % 2 : undefined}
						data-scrubbing={scrubbing ? '' : undefined}
					>
						<NumberFlow value={displayPrice} />
					</span>
					<!-- The percentage leads, in the pill; the points follow it
					     (31 October 2026). One unit, so a narrow line never splits
					     them. -->
					<span class="change" data-dir={q.dir}><span class="pill">{q.changePct}</span> <span class="abs">{q.change}</span></span>
				{/if}
			</div>

			<!-- The extended print takes a line of its own under the price at
			     every width, so the anchor is as wide as its price and not its
			     price and its print. -->
			{#if after}
				<!-- The print flashes as the headline does when an answer moves
				     it — the same `.tick-flash`, keyed the same way. -->
				<!-- The mark runs straight into the price, as it runs into the
				     time on the as-of line: a space here as well as its margin
				     set the price further from its moon than the time from its. -->
				<span class="after-hours">
					{@render sessionMark(after.session)}{#key afterTick?.seq}<span class="after-last tick-flash" data-tick={afterTick?.dir}>{after.last}</span>{/key}
					<span class="after-move" data-dir={after.dir}>({after.changePct})</span>
				</span>
			{/if}

			<!-- The market's own last close is the top bar's to say, beside the
			     session word, at every width (`StatusCluster`); the header names a
			     close only when it is another session's. -->
			{#if (stamp && !stamp.market) || afterStamp}
				<span class="as-of">
					{#if stamp && !stamp.market}<span title={stamp.title}>{@render stampText(stamp)}</span>{/if}
					{#if stamp && !stamp.market && afterStamp}{' · '}{/if}
					{#if afterStamp}<span class="after-stamp" title={afterStamp.title}>{@render sessionMark(afterStamp.session)}{@render stampText(afterStamp)}</span>{/if}
				</span>
			{/if}
		</div>

		{#if action}
			<div class="header-action">{@render action()}</div>
		{/if}
	</div>

	<!-- Compact single-row telemetry strip on desktop (`>= 1024px`), folded to a
	     4×2 grid on tablet (`768–1023px`) and hidden on phone (`< 768px`) where
	     Overview's Session block owns the figures (#491). -->
	<dl class="strip">
		{#each q.strip as stat (stat.k)}
			<div class="stat" class:is-range={!!stat.range}>
				<dt class="k">{stat.k}</dt>
				{#if cellPending(stat.from)}
					<dd class="v"><Skeleton width="48px" height="12px" /></dd>
				{:else if stat.range}
					<dd class="v range">
						<span>{stat.range.low}</span>
						<span class="track" role="img" aria-label={stat.range.label} title={stat.range.label}>
							{#if stat.range.at !== undefined}
								<span class="marker" style:--at={stat.range.at}></span>
							{/if}
						</span>
						<span>{stat.range.high}</span>
					</dd>
				{:else if stat.estimated}
					<!-- A projected date: the qualifier is a mark of its own, so an
					     ellipsis can only ever shorten the date. -->
					<dd class="v dated">
						<span class="date">{stat.v}</span>
						<span class="est" title="Estimated: projected from past report dates, not announced by the company">
							<span aria-hidden="true">est.</span><span class="sr">estimated</span>
						</span>
					</dd>
				{:else}
					<dd class="v" class:none={stat.v === NONE}>{stat.v}</dd>
				{/if}
			</div>
		{/each}
	</dl>
</header>

<style>
	/*
	 * Compressed two-band header on desktop (#491): headline identity + price on
	 * the top row, followed by a single-row 8-stat inline telemetry strip divided
	 * by faint hairlines. Folding the old 4×2 grid into one row reclaims ~50px
	 * above the fold at 1440×900 so PriceChart and Drawer sit higher without
	 * dropping a single datum or crushing long company names.
	 */
	.quote {
		flex: none;
		padding: 11px 18px 10px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 20px;
		min-width: 0;
	}

	.ident {
		flex: 1 1 200px;
		max-width: max-content;
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
	}

	.titles {
		min-width: 0;
	}

	.line {
		display: flex;
		align-items: baseline;
		gap: 10px;
	}

	.symbol {
		font-family: var(--font-display);
		font-size: var(--text-symbol);
		font-weight: 500;
		line-height: 1;
		letter-spacing: 0.01em;
	}

	/* The small label style the grid's labels use. */
	.exchange,
	.k {
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	.sub {
		margin-top: 4px;
		display: flex;
		flex-wrap: nowrap;
		align-items: center;
		gap: 4px 8px;
		font-size: var(--text-ui);
		color: var(--ink-secondary);
		white-space: nowrap;
		min-width: 0;
	}

	.name {
		flex: 0 2 auto;
		min-width: 4ch;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/*
	 * The industry is longer than the sector it replaced ("Computer Software:
	 * Prepackaged Software"), so it is one line that ends in an ellipsis, the
	 * full label in its `title`, and never wraps the line it is on.
	 */
	.tag {
		flex: 0 1 auto;
		min-width: 0;
		max-width: 48ch;
		overflow: hidden;
		text-overflow: ellipsis;
		padding: 2px 8px;
		border-radius: var(--r-chip);
		box-shadow: inset 0 0 0 1px var(--ink-line);
		font-size: var(--text-small);
	}

	.price {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}

	.header-action {
		margin-left: auto;
		flex: none;
		display: flex;
		align-items: center;
	}

	.price-line {
		display: flex;
		align-items: baseline;
		gap: 12px;
		white-space: nowrap;
	}

	/*
	 * Two identical keyframes toggled by `data-tick-phase` (even/odd `tick.seq`)
	 * so consecutive ticks in the same direction replay the directional wash and
	 * ink tint without unmounting `NumberFlow`'s rolling digit reels (#500).
	 * Kept active under `prefers-reduced-motion` (colour only, zero motion) while
	 * `NumberFlow` disables its vertical reel transition for instant swaps.
	 */
	@keyframes headline-tick-a {
		from {
			background-color: var(--tick-wash);
			color: var(--tick-ink);
			text-shadow: 0 0 18px var(--tick-wash);
		}

		to {
			background-color: transparent;
			color: var(--ink-body);
			text-shadow: 0 0 0 transparent;
		}
	}

	@keyframes headline-tick-b {
		from {
			background-color: var(--tick-wash);
			color: var(--tick-ink);
			text-shadow: 0 0 18px var(--tick-wash);
		}

		to {
			background-color: transparent;
			color: var(--ink-body);
			text-shadow: 0 0 0 transparent;
		}
	}

	.last {
		display: inline-flex;
		align-items: baseline;
		font-family: var(--font-display);
		font-size: var(--text-price);
		font-weight: 500;
		line-height: 1;
		letter-spacing: -0.01em;
		color: var(--ink-body);
		border-radius: var(--r-tag);
		/* Layout-neutral padding matching `.tick-flash` so directional wash
		   reaches past the digits without shifting neighbouring elements. */
		padding: 2px 4px;
		margin: -2px -4px;
	}

	.last[data-tick='up'] {
		--tick-wash: var(--up-wash);
		--tick-ink: var(--up-text);
	}

	.last[data-tick='down'] {
		--tick-wash: var(--down-wash);
		--tick-ink: var(--down-text);
	}

	.last[data-tick][data-tick-phase='0'] {
		animation: headline-tick-a var(--dur-tick) var(--ease);
	}

	.last[data-tick][data-tick-phase='1'] {
		animation: headline-tick-b var(--dur-tick) var(--ease);
	}

	/* The pill and the points are one unit: never parted across a line. */
	.change {
		display: inline-flex;
		align-items: baseline;
		gap: 0.5em;
		font-family: var(--font-num);
		font-size: var(--text-control);
		white-space: nowrap;
		color: var(--ink-tertiary);
	}

	.pill {
		display: inline-flex;
		align-items: center;
		min-height: 1.86em;
		padding: 0 8px;
		border-radius: var(--r-chip);
		font-weight: 500;
	}

	[data-dir='up'] {
		color: var(--up-text);
	}

	[data-dir='down'] {
		color: var(--down-text);
	}

	[data-dir='up'] .pill {
		background: var(--up-pill);
	}

	[data-dir='down'] .pill {
		background: var(--down-pill);
	}

	/* The print reads as a price, not a footnote (owner, 10 November 2026): the
	   price in the body ink and the move in --up / --down by its sign, through
	   the same `[data-dir]` rule and the same `direction` the headline's move
	   uses. Only the icon keeps the muted ink. A move with no basis is a dash,
	   its direction flat, so it takes no colour. */
	.after-hours {
		font-family: var(--font-num);
		font-size: var(--text-small);
		color: var(--ink-label);
		white-space: nowrap;
	}

	.after-last {
		color: var(--ink-body);
	}

	/* The icon sits on the text's line: 1em, a touch below the baseline so its
	   body centres on the digits, in the text's own colour. */
	.session-mark {
		display: inline-block;
		vertical-align: -0.14em;
		line-height: 0;
		margin-right: 0.3em;
		color: inherit;
	}

	.time {
		font-family: var(--font-num);
	}

	/* The icon and the time it labels never part across a wrapped line; the
	   line itself may break between the two stamps. */
	.after-stamp {
		white-space: nowrap;
	}

	/* Chrome: the label ink, never --up/--down or the accent — it says how
	   current the price is, not which way it went. */
	.as-of {
		font-size: var(--text-caption);
		color: var(--ink-label);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}

	.strip {
		margin: 0;
		padding-top: 8px;
		border-top: 1px solid var(--ink-line-faint);
		display: flex;
		align-items: stretch;
		flex-wrap: nowrap;
		min-width: 0;
	}

	.stat {
		flex: 1 1 auto;
		min-width: 0;
		padding-inline: 10px;
	}

	.stat:first-child {
		padding-left: 0;
	}

	.stat:last-child {
		padding-right: 0;
	}

	.stat + .stat {
		border-left: 1px solid var(--ink-line-faint);
	}

	.stat.is-range {
		flex: 1.6 1 104px;
		max-width: 220px;
	}

	.k,
	.v {
		display: block;
		white-space: nowrap;
	}

	.k {
		line-height: 1.2;
	}

	.v {
		margin: 2px 0 0;
		font-family: var(--font-num);
		font-size: var(--text-small);
		line-height: 1.3;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.v.none {
		color: var(--ink-label);
	}

	/*
	 * A projected date (#403): the date gives way (to "Feb …") before the
	 * qualifier does, and the qualifier is muted and small, beside it.
	 */
	.dated {
		display: flex;
		align-items: baseline;
		gap: 4px;
	}

	.dated .date {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.est {
		flex: none;
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	/*
	 * The 52-week range: the low, a track with the price's place on it, the
	 * high. The marker's left edge runs from the track's start to 3px short
	 * of its end, so at 0 and at 1 it stays on the track.
	 */
	.range {
		display: flex;
		align-items: center;
		gap: 5px;
		font-size: var(--text-small);
		line-height: 1.3;
	}

	.track {
		position: relative;
		flex: 1 1 0;
		min-width: 24px;
		height: 3px;
		border-radius: var(--r-bar);
		background: var(--ink-line-strong);
	}

	.marker {
		position: absolute;
		left: calc(var(--at) * (100% - 3px));
		top: -3px;
		width: 3px;
		height: 9px;
		border-radius: 1px;
		background: var(--ink-body);
	}

	/* Tighten cell gutters at 1280px where both rails leave ~660px for the centre pane. */
	@media (max-width: 1360px) {
		.stat {
			padding-inline: 7px;
		}

		.stat:first-child {
			padding-left: 0;
		}

		.stat:last-child {
			padding-right: 0;
		}
	}

	/*
	 * 768–1023: identity and price share the top row, the identity giving way
	 * first — the name ends in an ellipsis, then the tag — and the strip folds
	 * into a full-width 4×2 grid under a hairline. Nothing is dropped.
	 */
	@media (max-width: 1023px) {
		.quote {
			padding: 12px 16px;
			gap: 10px;
		}

		.ident {
			flex: 1 1 0;
			max-width: none;
		}

		.name {
			flex: 0 20 auto;
			min-width: 4ch;
		}

		.strip {
			display: grid;
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.35fr) minmax(0, 1.3fr);
			gap: 10px 16px;
			padding-top: 10px;
		}

		.stat,
		.stat.is-range {
			padding-inline: 0;
			max-width: none;
		}

		.stat + .stat {
			border-left: none;
		}

		.v,
		.range {
			font-size: var(--text-row);
		}
	}

	/*
	 * Below 768, the phone board: the symbol, one line of name
	 * and industry, the price and its pill, the as-of line. The grid is not
	 * drawn: its session cells are Overview's Session block there, market cap
	 * and the 52-week range are in Key statistics, and the earnings date is
	 * on the Earnings tab, as before.
	 */
	@media (max-width: 767px) {
		.quote {
			/* One beat above the symbol and one under the as-of line, the beat
			   Signal Read's card keeps below it, and no rule along the foot:
			   the card's surface is the edge between the two, and a hairline
			   over it was two separators stacked. Spaced tighter than the board
			   (6 / 12 / 14) so the drawer's tabs still start above y=645 with
			   an extended print and its stamp. */
			padding: var(--phone-gap) var(--phone-gutter);
			box-shadow: none;
			gap: 0;
		}

		.top {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto;
			align-items: center;
			gap: 6px 12px;
		}

		.ident {
			grid-column: 1;
			grid-row: 1;
			flex: none;
			max-width: none;
			gap: 12px;
		}

		.header-action {
			grid-column: 2;
			grid-row: 1;
			margin-left: 0;
			align-self: center;
		}

		.price {
			grid-column: 1 / -1;
			grid-row: 2;
			gap: 2px;
		}

		.after-hours,
		.as-of {
			line-height: 1.2;
		}

		.line {
			gap: 8px;
		}

		.sub {
			margin-top: 2px;
			line-height: 1.15;
			display: block;
			overflow: hidden;
			text-overflow: ellipsis;
		}

		/* One line of words: "NVIDIA Corporation · Semiconductors". */
		.tag {
			padding: 0;
			box-shadow: none;
			font-size: inherit;
			max-width: none;
		}

		.tag::before {
			content: ' · ';
		}

		.price-line {
			flex-wrap: wrap;
			column-gap: 10px;
			row-gap: 4px;
		}

		/* Two stamps may share the line at 390px: let it wrap. */
		.as-of {
			white-space: normal;
		}

		.strip {
			display: none;
		}
	}
</style>
