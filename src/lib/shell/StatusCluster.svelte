<script lang="ts">
	import { live } from '$lib/state/live.svelte';
	import { tape } from '$lib/state/tape.svelte';
	import { ticker } from '$lib/state/ticker.svelte';
	import AccountMenu from './AccountMenu.svelte';

	/**
	 * The one thing in this component that is an `$effect`, and it is category 1
	 * — synchronising an outside system, the clock. Two values here age on their
	 * own with nothing in the data to invalidate them, and `$derived` has no way
	 * to notice a second passing. `ticker.watch()` returns its own teardown, so
	 * the interval lives exactly as long as this cluster is mounted, and it is
	 * the app's only one: see `state/ticker.svelte.ts` for why the tick is shared
	 * rather than per-component.
	 */
	$effect(() => ticker.watch());

	/**
	 * The session, from the tape.
	 *
	 * This was the literal string `'Open · 15:41 ET'` — the time showing in the
	 * design prototype's screenshots, hard-coded because there was no feed to
	 * read a session from. The universe snapshot carries the exchange's own word
	 * for the session ("Open", "Closed", "Pre Market"), and the clock is the
	 * clock.
	 */
	/*
	 * Reads `ticker.now` rather than calling `new Date()` bare.
	 *
	 * It used to be bare, which made this `$derived` depend on nothing at all:
	 * Svelte computed it once at mount and never had a reason to recompute, so
	 * the ET clock beside the session label froze at the moment the page loaded
	 * and slid further from the truth the longer a terminal stayed open. A clock
	 * that is wrong is worse than no clock, and this one sits next to the word
	 * "Open".
	 */
	const clock = $derived(
		new Date(ticker.now).toLocaleTimeString('en-US', {
			hour: '2-digit',
			minute: '2-digit',
			hour12: false,
			timeZone: 'America/New_York'
		})
	);

	const session = $derived(tape.overview?.status ?? '');
	const sessionLabel = $derived(session ? `${session} · ${clock} ET` : `${clock} ET`);
	const marketOpen = $derived(session.toLowerCase() === 'open');

	/**
	 * The chip no longer discloses simulation, because there is none.
	 *
	 * It used to read `SIMULATED DATA`, narrowing to `SIM TARGETS` once
	 * fundamentals were fetched, and the design handoff was explicit that an
	 * equivalent disclosure had to stay "until real data is wired". It is wired:
	 * every figure on screen now comes from Cboe, Nasdaq, CNN or Stocktwits.
	 *
	 * What replaces it is the disclosure that is *true* of this data — how
	 * current it is. Prices are Nasdaq's, from the server's price store: the
	 * fast tier is repriced every 20 seconds and everything else every five
	 * minutes; Cboe's chains are delayed; and the browser polls every 20 seconds. None of that is a
	 * defect, and all of it changes how a reader should treat a number, which is
	 * exactly what a status chip is for.
	 */
	const label = $derived(
		live.status === 'streaming'
			? 'LIVE PX'
			: live.status === 'error'
				? 'FEED ERROR'
				: live.status === 'polling'
					? 'DELAYED PX'
					: 'CONNECTING'
	);

	/**
	 * The same disclosure in one word, for below 1024.
	 *
	 * The owner wants the wordmark in the top bar at every width, and at 360
	 * there is no room for it beside "DELAYED PX". The `PX` is what goes: on a
	 * terminal whose every figure is a price, the word that says how current
	 * they are is the disclosure, and the noun beside it is not. Each state
	 * keeps a word rather than a dot, because the chip is the one place the
	 * product says how far to trust its numbers, and a colour alone says
	 * nothing to the reader who has not learned the code:
	 *
	 * - `DELAYED` — polled every 20s and delayed at source, as before.
	 * - `LIVE` — prints are pushed.
	 * - `NO FEED` — the feed is not answering; what is on screen is the last
	 *   that arrived, which is what `FEED ERROR` meant to a reader.
	 * - `WAITING` — nothing has answered yet, so nothing on screen is current.
	 *
	 * Seven letters is the ceiling, and `check:ui` measures every one of these
	 * in the top bar at 360 rather than the one a run happens to see. The full
	 * label stays in the accessible name, so a screen reader hears the same
	 * words at every width.
	 */
	const brief = $derived(
		live.status === 'streaming'
			? 'LIVE'
			: live.status === 'error'
				? 'NO FEED'
				: live.status === 'polling'
					? 'DELAYED'
					: 'WAITING'
	);

	/**
	 * Seconds until the price feed's next refresh.
	 *
	 * Recomputed from a deadline on every tick rather than decremented, because
	 * a background tab has its timers throttled to a fraction of their rate: a
	 * counter would miss most of its ticks and greet the returning reader with a
	 * number that was never true, while this subtraction is correct however many
	 * ticks were dropped.
	 *
	 * `undefined` — no countdown drawn at all — exactly when `live.nextPollAt`
	 * is absent, which is every state where no refresh is scheduled: streaming
	 * (prints are pushed, so there is nothing to be due), idle, and connecting.
	 * A `0s` in those states would be a promise. It keeps counting under
	 * `'error'` and behind the stale banner, where the poll is still running and
	 * when the next attempt lands is the one thing worth knowing.
	 *
	 * Only this 20s poll is surfaced. `tape.svelte.ts` refreshes the universe
	 * snapshot on its own 60s timer; a second countdown beside this one would be
	 * chrome competing with chrome.
	 */
	const untilPoll = $derived(
		live.nextPollAt === undefined
			? undefined
			: Math.max(0, Math.ceil((live.nextPollAt - ticker.now) / 1000))
	);

	const SOURCES = 'Cboe, Nasdaq, CNN and Stocktwits — no API key, nothing simulated.';

	const detail = $derived(
		live.status === 'streaming'
			? `Prices stream live. Everything else is fetched from ${SOURCES}`
			: live.status === 'error'
				? `Feed unavailable${live.error ? ` — ${live.error}` : ''}. Values on screen are the last that arrived.`
				: live.status === 'polling'
					? `Prices are Nasdaq's: the 1,000 largest listings, the S&P 500, the index and sector funds and the open terminal refresh every 20s; prices outside that fast tier refresh every 5 minutes, and a watchlist row says when. Fundamentals, coverage, short interest and the option chain come from ${SOURCES}`
					: 'Connecting to the feed.'
	);
</script>

<div class="cluster">
	<span class="session">
		<span class="dot" class:closed={!marketOpen}></span>
		{sessionLabel}
	</span>

	<!-- Provenance, not a simulation warning. See the note above on why the
	     chip changed rather than disappearing. -->
	<span class="simulated" data-feed={live.status} title={detail}
		><span class="full">{label}</span><span class="brief" aria-hidden="true">{brief}</span></span
	>

	<!-- Chrome, so it takes the accent. --up/--down are reserved for price
	     direction and a refresh timer is not one. -->
	{#if untilPoll !== undefined}
		<span
			class="countdown"
			role="timer"
			aria-label="Time until the next price refresh"
			title="Next price refresh in {untilPoll}s">{untilPoll}s</span
		>
	{/if}

	<!-- The avatar, and the account menu it opens. -->
	<AccountMenu />
</div>

<style>
	.cluster {
		display: flex;
		align-items: center;
		gap: 14px;
		font-size: var(--text-row);
		color: var(--ink-label);
	}

	.session {
		display: flex;
		align-items: center;
		gap: 5px;
	}

	.dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--up);
		display: block;
	}

	.simulated {
		border: 1px solid var(--ink-border-soft);
		border-radius: var(--r-pill);
		padding: 1px 6px;
		letter-spacing: 0.08em;
		white-space: nowrap;
	}

	/* Live prices earn the up-colour; everything else keeps the neutral chip so
	   the disclosure never reads as a success state. */
	.simulated[data-feed='streaming'] {
		border-color: color-mix(in oklch, var(--up) 55%, transparent);
		color: var(--up);
	}

	.simulated[data-feed='error'] {
		border-color: color-mix(in oklch, var(--down) 55%, transparent);
		color: var(--down);
	}

	/* Fixed width so 10s → 9s doesn't reflow the cluster and shove the avatar
	   sideways once every ten seconds. `ch` against the tabular figures `body`
	   already sets, and 4ch is past the widest value this can hold — measured,
	   every string from `0s` to `20s` lays out at the same 25.27px — so the box
	   never resizes and the right-aligned number keeps the `s` still.

	   No animation at all: no pulse, no sweep, no ring. A figure that changes
	   once a second is already its own motion, animating a readout is what the
	   design forbids, and an arc redrawn in one-second steps would judder rather
	   than sweep. Nothing here to drop under `prefers-reduced-motion`, which is
	   the cheapest way to honour it. */
	.countdown {
		min-width: 4ch;
		text-align: right;
		color: var(--accent);
		font-size: var(--text-micro);
		letter-spacing: 0.06em;
		white-space: nowrap;
		flex: none;
	}

	/* Tight widths: drop the session clock, but never the
	   provenance disclosure. */
	@media (max-width: 1279px) {
		.cluster {
			gap: 10px;
		}

		.session {
			display: none;
		}
	}

	.brief {
		display: none;
	}

	/*
	 * Below 1024 the chip says it in one word (see `brief`), so the wordmark
	 * fits beside it. The full label is still in the chip, hidden the way a
	 * screen reader can still reach, and the short word is `aria-hidden` so it
	 * is not read twice.
	 */
	@media (max-width: 1023px) {
		.cluster {
			gap: 8px;
		}

		/* The countdown is what goes first when the bar runs short. It is the
		 * one item in the bar that is a convenience rather than navigation, the
		 * name or the disclosure, and the chip's title still says the quotes
		 * refresh every 20s. Below 1024 since the fifth view (Politicians,
		 * November 2026): at 768 the bar was 51px over with it. */
		.countdown {
			display: none;
		}

		.simulated {
			position: relative;
			padding: 1px 5px;
		}

		.full {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}

		.brief {
			display: inline;
		}
	}

	@media (max-width: 767px) {
		.simulated {
			font-size: var(--text-micro);
			white-space: nowrap;
		}
	}

	/* The session dot is green only when the exchange is actually open. It was
	   always green, because the label was always "Open". */
	.dot.closed {
		background: var(--ink-tertiary);
	}
</style>
