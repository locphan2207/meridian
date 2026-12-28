<script lang="ts">
	import type { Snippet } from 'svelte';
	import Moon from 'phosphor-svelte/lib/Moon';
	import Sun from 'phosphor-svelte/lib/Sun';
	import { isRegularSession, sessionWord } from '$lib/domain/session';
	import { themeToggleLabel } from '$lib/domain/theme';
	import { tape } from '$lib/state/tape.svelte';
	import { theme } from '$lib/state/theme.svelte';
	import AccountMenu from './AccountMenu.svelte';

	interface Props {
		/**
		 * The top bar's search field, drawn between the session and the account
		 * from 768 up (#203). Below 768 the bar keeps it beside the lockup and
		 * passes nothing.
		 */
		search?: Snippet;
	}

	let { search }: Props = $props();

	/**
	 * The session, in the exchange's own word ("Open", "Closed", "Pre Market"),
	 * from the universe snapshot.
	 *
	 * That is all the top bar says about the data now. It used to carry a
	 * `DELAYED PX` chip, a countdown to the browser's next poll and the time on
	 * New York's clock, and all three read as if they applied to every price on
	 * screen, when the 20-second cadence is true of the price store's fast tier
	 * only — the 1,000 largest listings, the S&P 500, the funds and the open
	 * terminal — and the other ~4,300 listings are repriced every five minutes.
	 * The owner had them removed (November 2026): how current a price is, and
	 * how often it is repriced, is now said beside the price it describes — the
	 * terminal header's line (`domain/priceStamp.ts`), on the reader's own
	 * clock, and the watchlist rail's slow-row time. A feed that stops answering
	 * is still disclosed by the stale banner (`StaleBanner.svelte`), which the
	 * live feed raises through `state/feed.svelte.ts` independently of this.
	 *
	 * It carried the market's last-close date beside the session word until the
	 * owner removed it (8 November 2026): on a weekend "Closed · Fri, Nov 7"
	 * read as today's date, and a reader took it for wrong. The session word
	 * and its dot are all the bar says, on one line at every width.
	 */
	// The session now, not the session the tape's prices were read in: the
	// store rests on the last close overnight, so its rows still say `post` in
	// the next morning's pre-market (`sessionNow` in `domain/session.ts`).
	const session = $derived(sessionWord(tape.overview?.status, tape.overview?.sessionNow));
	const marketOpen = $derived(isRegularSession(tape.overview?.status, tape.overview?.sessionNow));
	const toggleLabel = $derived(themeToggleLabel(theme.mode));
</script>

<div class="cluster">
	{#if session}
		<span class="session" title={session} aria-label="Market session: {session}"
			><span class="dot" class:closed={!marketOpen}></span><span class="session-word">{session}</span></span
		>
	{/if}

	<button
		type="button"
		class="theme-toggle target"
		aria-label={toggleLabel}
		aria-pressed={theme.light}
		title={toggleLabel}
		onclick={() => theme.toggle()}
	>
		{#if theme.light}
			<Moon size={15} aria-hidden="true" />
		{:else}
			<Sun size={15} aria-hidden="true" />
		{/if}
	</button>

	{@render search?.()}

	<!-- The avatar, and the account menu it opens. -->
	<AccountMenu />
</div>

<style>
	/* `margin-left: auto` holds it to the right edge where the bar's spacer
	   is dropped (below 768, `TopBar`). */
	.cluster {
		margin-left: auto;
		display: flex;
		align-items: center;
		gap: 12px;
		font-size: var(--text-row);
		color: var(--ink-label);
	}

	.session {
		display: flex;
		align-items: center;
		gap: 4px;
		white-space: nowrap;
	}

	.dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--up);
		display: block;
	}

	/* The session dot is green only when the exchange is actually open. It was
	   always green, because the label was always "Open". */
	.dot.closed {
		background: var(--ink-mark);
	}

	/* Theme toggle (#495): quiet chrome icon button matching TopBar's rail
	   toggle on desktop (24px) and clearing 44px touch targets below 1024. */
	.theme-toggle {
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border-radius: var(--r-control);
		color: var(--ink-tertiary);
		flex: none;
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.theme-toggle:hover {
		background: var(--surface-hover);
		color: var(--ink-body);
	}

	/* Below 1024 the gaps close up — from 768 since the signed-out control
	   became the words "Sign in", 22px wider than the circle (#189) — and
	   below 768 the bar's spacer goes too (`TopBar`). The session word is set
	   at the micro size from here down: "After-Hours" at the row size ran 16px
	   past a 768px bar with the search field and "Sign in" beside it. The
	   longest word the exchange sends is the one the bar is drawn for. */
	@media (max-width: 1023px) {
		.cluster {
			gap: 6px;
		}

		.session {
			font-size: var(--text-micro);
		}

		/* Keep the toggle compact (22px) so 768px fits "Overnight" + search +
		   "Sign in" on one row, and right-align its 44px `.target` hit area so
		   it reaches left over the non-interactive session label without
		   overlapping the 36px search magnifier or AccountMenu to its right. */
		.theme-toggle {
			width: 22px;
			height: 28px;
			z-index: 1;
		}

		.theme-toggle.target::after {
			left: auto;
			right: 0;
			transform: translateY(-50%);
		}
	}

	/* The session word holds a 44px row on a phone, as every control in the
	   bar does (#209), and the pair closes up again beside "Sign in". */
	@media (max-width: 767px) {
		.cluster {
			gap: 4px;
		}

		.session {
			min-height: var(--target);
		}

		.theme-toggle {
			height: var(--target);
		}
	}

	/* Sub-390px phones (e.g. 360px): keep the session status dot and collapse
	   its word so the theme toggle and "Sign in" sit on one unclipped row. */
	@media (max-width: 389px) {
		.session-word {
			display: none;
		}
	}
</style>
