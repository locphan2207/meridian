<script lang="ts">
	import Bell from 'phosphor-svelte/lib/Bell';
	import { goto } from '$app/navigation';
	import { live } from '$lib/state/live.svelte';
	import { tape } from '$lib/state/tape.svelte';
	import { session as account } from '$lib/state/session.svelte';

	/**
	 * The avatar, which is now the account control.
	 *
	 * Signed out it goes to the sign-in screen; signed in it shows initials and
	 * signs out. It stays empty while the session is still `unknown` rather than
	 * drawing the signed-out state first — flashing the wrong identity for the
	 * half second before `/api/me` answers is exactly what that third state
	 * exists to prevent.
	 */
	const initials = $derived(account.user?.initials ?? '');
	const accountLabel = $derived(
		account.signedIn ? `Signed in as ${account.user?.email ?? ''} — sign out` : 'Sign in'
	);

	async function useAccount() {
		if (account.signedIn) await account.signOut();
		else await goto('/signin');
	}

	/**
	 * The session, from the tape.
	 *
	 * This was the literal string `'Open · 15:41 ET'` — the time showing in the
	 * design prototype's screenshots, hard-coded because there was no feed to
	 * read a session from. The universe snapshot carries the exchange's own word
	 * for the session ("Open", "Closed", "Pre Market"), and the clock is the
	 * clock.
	 */
	const clock = $derived(
		new Date().toLocaleTimeString('en-US', {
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
	 * current it is. Cboe's chains and quotes are delayed, Nasdaq's are a last
	 * sale, and without a streaming key the browser polls. None of that is a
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

	const SOURCES = 'Cboe, Nasdaq, CNN and Stocktwits — no API key, nothing simulated.';

	const detail = $derived(
		live.status === 'streaming'
			? `Prices stream live. Everything else is fetched from ${SOURCES}`
			: live.status === 'error'
				? `Feed unavailable${live.error ? ` — ${live.error}` : ''}. Values on screen are the last that arrived.`
				: live.status === 'polling'
					? `Quotes refresh every 20s and are delayed at source. Fundamentals, coverage, short interest and the option chain come from ${SOURCES}`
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
	<span class="simulated" data-feed={live.status} title={detail}>{label}</span>

	<button class="icon-btn" aria-label="Notifications">
		<Bell size={15} />
	</button>

	<button
		class="avatar"
		class:named={account.signedIn}
		aria-label={accountLabel}
		title={accountLabel}
		onclick={useAccount}>{account.settled ? initials : ''}</button
	>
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

	.avatar.named {
		background: var(--accent);
		color: var(--desk);
		font-size: 10px;
		font-weight: 600;
		letter-spacing: 0.02em;
	}

	.avatar {
		width: 22px;
		height: 22px;
		border-radius: 50%;
		background: var(--hairline);
		/* Grid rather than block: it holds initials now, and they centre. */
		display: grid;
		place-items: center;
		flex: none;
		transition: background var(--dur-hover) var(--ease);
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

	/* The session dot is green only when the exchange is actually open. It was
	   always green, because the label was always "Open". */
	.dot.closed {
		background: var(--ink-tertiary);
	}
</style>
