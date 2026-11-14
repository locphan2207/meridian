<script lang="ts">
	import Moon from 'phosphor-svelte/lib/Moon';
	import SunHorizon from 'phosphor-svelte/lib/SunHorizon';
	import { extendedAsOf, extendedStamp, priceStamp, stampParts } from '$lib/domain/priceStamp';
	import { tape } from '$lib/state/tape.svelte';
	import type { QuoteView } from '$lib/domain/quote';
	import type { SymbolView } from '$lib/data/view';
	import type { Tick } from '$lib/state/live.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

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
	}

	// Formatted upstream by the page rather than derived here, so the header has
	// no opinion about where its numbers come from and stays testable as markup.
	let { view, quote: q, companyPending = false, tick, afterTick, afterPollMs }: Props = $props();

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

	const cellPending = (from: 'snapshot' | 'company'): boolean =>
		from === 'company' ? companyPending : pending;
</script>

<!-- A stamp's time in the measure's face, its words in the UI's (#198). -->
{#snippet stampText(st: { text: string; time?: string })}
	{@const p = stampParts(st)}{p.before}{#if p.time}<span class="time">{p.time}</span>{/if}{p.after}
{/snippet}

<!-- The session an extended print belongs to, as an icon in place of the words
     "After hours" / "Pre-market" (owner, 7 November 2026): a moon after the
     close, a sunrise before the open. Not decoration: it is the label, so the
     image carries the words as its name and its hover title, and a screen
     reader still hears "After hours 342.88". The glyph is `currentColor`, 1em
     of the text beside it — never --up/--down or the accent. -->
{#snippet sessionMark(session: 'pre' | 'post')}
	{@const word = session === 'pre' ? 'Pre-market' : 'After hours'}
	<span class="session-mark" role="img" aria-label={word} title={word}>
		{#if session === 'pre'}
			<SunHorizon size="1em" aria-hidden="true" />
		{:else}
			<Moon size="1em" aria-hidden="true" />
		{/if}
	</span>
{/snippet}

<header class="quote island">
	<div class="ident">
		<div class="line">
			<!-- No symbol is the terminal waiting to learn which one to open. The
			     tag would otherwise print a dash there, for a name nobody has asked
			     about. A name with no industry and no sector draws no tag at all. -->
			{#if q.symbol}
				<span class="symbol">{q.symbol}</span>
				<span class="name">{q.name}</span>
				{#if q.tag}
					<span class="tag" title={q.tag}>{q.tag}</span>
				{/if}
			{:else}
				<Skeleton width="96px" height="var(--text-symbol)" radius="3px" />
			{/if}
		</div>

		<div class="price-line">
			{#if pending}
				<Skeleton width="128px" height="30px" radius="3px" />
				<Skeleton width="104px" height="13px" />
			{:else}
				<!-- Keyed on the tick's sequence so the flash replays on every
				     change, including two the same way running. See `.tick-flash`
				     in `global.css` for why the animation, and not a timer, owns
				     how long it lasts. -->
				{#key tick?.seq}
					<span class="last tick-flash" data-tick={tick?.dir}>{q.last}</span>
				{/key}
				<span class="change" data-dir={q.dir}>{q.changePct} ({q.change})</span>
			{/if}
			{#if after}
				<!-- The print flashes as the headline does when an answer moves
				     it — the same `.tick-flash`, keyed the same way. -->
				<span class="after-hours">
					{@render sessionMark(after.session)}
					{#key afterTick?.seq}<span class="after-last tick-flash" data-tick={afterTick?.dir}>{after.last}</span>{/key}
					<span class="after-move" data-dir={after.dir}>({after.changePct})</span>
				</span>
			{/if}
		</div>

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

	<div class="strip">
		{#each q.strip as stat (stat.k)}
			<div class="stat">
				<span class="k">{stat.k}</span>
				{#if cellPending(stat.from)}
					<Skeleton width="42px" height="10px" />
				{:else}
					<span class="v">{stat.v}</span>
				{/if}
			</div>
		{/each}
	</div>

</header>

<style>
	.quote {
		flex: none;
		padding: 10px 14px 9px;
		display: flex;
		align-items: flex-end;
		gap: 22px;
	}

	.ident {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.line {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.symbol {
		font-family: var(--font-display);
		font-size: var(--text-symbol);
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.name {
		font-size: var(--text-ui);
		color: var(--ink-tertiary);
	}

	/*
	 * The industry is longer than the sector it replaced ("Computer Software:
	 * Prepackaged Software"), so it is one line that ends in an ellipsis, the
	 * full label in its `title`, and never wraps the ticker row.
	 */
	.tag {
		font-size: var(--text-label);
		letter-spacing: 0.06em;
		border: 1px solid var(--ink-border-soft);
		border-radius: var(--r-pill);
		padding: 1px 5px;
		color: rgb(var(--ink) / 0.6);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
		max-width: 48ch;
	}

	.price-line {
		display: flex;
		align-items: baseline;
		gap: 9px;
	}

	.last {
		font-family: var(--font-display);
		font-size: var(--text-price);
		font-weight: 600;
		letter-spacing: -0.015em;
	}

	.change {
		font-family: var(--font-num);
		font-size: var(--text-control);
	}

	[data-dir='up'] {
		color: var(--up-text);
	}

	[data-dir='down'] {
		color: var(--down-text);
	}

	/* The print reads as a price, not a footnote (owner, 10 November 2026): the
	   price in the body ink and the move in --up / --down by its sign, through
	   the same `[data-dir]` rule and the same `direction` the headline's move
	   uses. Only the icon keeps the muted ink. A move with no basis is a dash,
	   its direction flat, so it takes no colour. */
	.after-hours {
		font-family: var(--font-num);
		font-size: var(--text-small);
		color: var(--ink-caption);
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
		font-size: var(--text-micro);
		letter-spacing: 0.02em;
		color: var(--ink-label);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}

	.strip {
		display: grid;
		grid-template-columns: repeat(4, auto);
		gap: 3px 22px;
		padding-bottom: 3px;
	}

	.stat {
		display: flex;
		gap: 6px;
		align-items: baseline;
	}

	.k {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-caption);
	}

	.v {
		font-family: var(--font-num);
		font-size: var(--text-row);
	}

	/* 1280–1599: the stat strip folds to two rows of four. */
	@media (max-width: 1599px) {
		.strip {
			grid-template-columns: repeat(4, auto);
			gap: 2px 14px;
		}
	}

	/*
	 * Below 1024, where the type is lifted (`--type-lift`), every line of the
	 * identity keeps its words whole on one line.
	 *
	 * The company name ends in an ellipsis rather than taking a second line. On
	 * the lifted type, "Apple Inc. Common Stock" beside the symbol and the
	 * industry tag no longer fits a 360px screen, and at 768 it took three lines
	 * beside a symbol that needed one; wrapped, it puts a block between the
	 * ticker and its price. The symbol and the tag are the identity; the name
	 * is the gloss on it, and it is the cell that gives way first. An industry
	 * can be long enough that the name alone cannot make room for it, so the
	 * tag gives way second, to its own ellipsis; the symbol never does.
	 *
	 * The move stays welded to the price, and the extended-hours print to its
	 * own label. `.price-line` is one flex row, so a narrow line broke it at
	 * whatever gap came first — between `+0.15%` and `(+0.46)`, splitting one
	 * reading across two lines. The break belongs before the second price, not
	 * inside either.
	 */
	@media (max-width: 1023px) {
		.ident,
		.line {
			min-width: 0;
			max-width: 100%;
		}

		.symbol {
			flex: none;
			white-space: nowrap;
		}

		.tag {
			flex: 0 1 auto;
		}

		/* Shrinks far faster than the tag, so the name gives way first; its
		   floor keeps a few letters of it beside the symbol. */
		.name {
			flex: 0 20 auto;
			min-width: 4ch;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		.price-line {
			flex-wrap: wrap;
			column-gap: 8px;
			row-gap: 2px;
		}

		.change,
		.after-hours {
			white-space: nowrap;
		}
	}

	/*
	 * 768–1023: the strip takes a row of its own.
	 *
	 * Identity and strip were one row drawn for 1280, and on the lifted type at
	 * 768 the identity broke over three lines and each stat label over two
	 * ("MKT / CAP"). So the identity takes the first row to itself, and the
	 * strip wraps under it at the full width as its two rows of four, each cell
	 * on one line. (An Alert button once shared the first row and ran 12px past
	 * the right edge; it has since been removed.) Nothing is dropped: unlike the phone, this width has room for every
	 * cell once they stop sharing a row with the price.
	 */
	@media (max-width: 1023px) and (min-width: 768px) {
		.quote {
			flex-wrap: wrap;
			row-gap: 10px;
		}

		.ident {
			flex: 1 1 0;
		}

		.strip {
			order: 1;
			flex-basis: 100%;
			grid-template-columns: repeat(4, max-content);
			justify-content: space-between;
		}

		.k,
		.v {
			white-space: nowrap;
		}
	}

	/* Below 768 only the quote itself survives. The strip's session cells are
	   Overview's Session block there; market cap and the 52-week range are in
	   Key statistics, and the earnings date is on the Earnings tab. */
	@media (max-width: 767px) {
		.quote {
			flex-wrap: wrap;
			gap: 10px;
		}

		.strip {
			display: none;
		}

		/* The extended-hours print takes its own line under the price rather
		 * than waiting to run out of room; its stamp is on the as-of line. */
		.after-hours {
			flex-basis: 100%;
		}

		/* Two stamps may share the line at 390px: let it wrap. */
		.as-of {
			white-space: normal;
		}
	}
</style>
