<script lang="ts">
	import Bell from 'phosphor-svelte/lib/Bell';
	import { live } from '$lib/state/live.svelte';

	// Fixed in the prototype — the whole feed is simulated, so there is no live
	// clock to read. Replace with real session state when a feed is wired in.
	const sessionLabel = 'Open · 15:41 ET';

	/**
	 * The disclosure has to survive the feed going live, because the feed never
	 * covers everything. It has narrowed once already: fundamentals, analyst
	 * coverage, the earnings date and per-symbol news are now fetched, so the
	 * chip no longer claims all data is simulated.
	 *
	 * What is left is a shorter and more specific list — price targets, the
	 * crowd figures, short interest and the whole option chain — and the chip
	 * names that rather than the whole screen. It disappears only when nothing
	 * on screen is simulated, which on this vendor's free tier it never is.
	 */
	const label = $derived(
		live.status === 'streaming'
			? 'LIVE PX · SIM TARGETS'
			: live.status === 'polling'
				? 'DELAYED PX · SIM TARGETS'
				: 'SIMULATED DATA'
	);

	const SIMULATED = 'Price targets, crowd sentiment, short interest and the option chain are simulated — no free-tier endpoint carries them.';

	const detail = $derived(
		live.status === 'streaming'
			? `Prices stream live; fundamentals, analyst coverage and news are fetched. ${SIMULATED}`
			: live.status === 'polling'
				? `Prices refresh every 30s; fundamentals, analyst coverage and news are fetched. ${SIMULATED}`
				: live.status === 'error'
					? `Feed unavailable${live.error ? ` — ${live.error}` : ''}. Showing simulated data.`
					: 'Every figure on screen is simulated. Set VITE_FINNHUB_KEY to enable live prices, fundamentals, analyst coverage and news.'
	);
</script>

<div class="cluster">
	<span class="session">
		<span class="dot"></span>
		{sessionLabel}
	</span>

	<!-- Required disclosure. Narrows as fields go live; never disappears while
	     anything on screen is still simulated. -->
	<span class="simulated" data-feed={live.status} title={detail}>{label}</span>

	<button class="icon-btn" aria-label="Notifications">
		<Bell size={15} />
	</button>

	<button class="avatar" aria-label="Account"></button>
</div>

<style>
	.cluster {
		display: flex;
		align-items: center;
		gap: 14px;
		font-size: 11.5px;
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

	.icon-btn {
		display: grid;
		place-items: center;
		color: var(--ink-label);
		transition: color var(--dur-hover) var(--ease);
	}

	.icon-btn:hover {
		color: var(--ink-body);
	}

	.avatar {
		width: 22px;
		height: 22px;
		border-radius: 50%;
		background: var(--hairline);
		display: block;
		flex: none;
	}

	/* Tight widths: drop the session clock and bell, but never the
	   SIMULATED DATA disclosure. */
	@media (max-width: 1279px) {
		.cluster {
			gap: 10px;
		}

		.session {
			display: none;
		}
	}

	@media (max-width: 767px) {
		.icon-btn {
			display: none;
		}

		.simulated {
			font-size: var(--text-micro);
			white-space: nowrap;
		}
	}
</style>
