<script lang="ts">
	import { preview, PORTAL_STAND_IN } from '$lib/state/preview.svelte';
	import X from 'phosphor-svelte/lib/X';
	import { isApiError } from '$lib/data/api';
	import { billingPortal } from '$lib/data/account';
	import { dismissedToday, reminderText, trialReminder } from '$lib/domain/offer';
	import { offer } from '$lib/state/offer.svelte';
	import { plus } from '$lib/state/plus.svelte';
	import { session } from '$lib/state/session.svelte';

	/**
	 * One sentence after the session was ended on purpose (design/account.md
	 * §7): "Your account is deleted. Everything in Meridian is still open to you
	 * without one." — on the signed-out terminal the delete lands on. It stays
	 * until dismissed or the next sign-in, and nothing about it moves.
	 *
	 * And the launch trial's reminder (#366), in-app only: from seven days
	 * before a no-card trial ends, "Your free Plus ends on {date}. Keep it for
	 * {month} a month or {year} a year." at Stripe's own prices, with **Keep
	 * Plus**. Dismissed, it is gone for the rest of the reader's day.
	 *
	 * Keep Plus opens Stripe's portal on adding a card — the same as Account ›
	 * Plan & billing's "Keep Plus after the trial" (design §4) — not the
	 * upgrade sheet: a trialing account already holds its subscription, and
	 * a second checkout is refused (409) so it is never billed twice.
	 */

	const reminder = $derived.by(() => {
		if (!session.signedIn) return undefined;
		const now = Date.now();
		const end = trialReminder(session.subscription, now);
		if (end === undefined || dismissedToday(offer.reminderDismissed, now)) return undefined;
		return reminderText(end, plus.terms?.prices);
	});

	let opening = $state(false);
	let failure = $state('');

	async function keep() {
		if (opening) return;
		// The owner's preview has no Stripe behind it: a page that says so.
		if (preview.active) {
			window.location.assign(PORTAL_STAND_IN);
			return;
		}
		opening = true;
		failure = '';
		const result = await billingPortal('payment_method_update');
		if (isApiError(result)) {
			opening = false;
			failure = result.error;
			return;
		}
		window.location.assign(result.url);
	}
</script>

{#if session.notice}
	<div class="notice" role="status">
		<span class="words">{session.notice}</span>
		<button class="dismiss target" aria-label="Dismiss" onclick={() => (session.notice = null)}
			><X size={14} /></button
		>
	</div>
{/if}

{#if reminder}
	<div class="notice reminder" role="status">
		<span class="words"
			>{reminder}{#if failure}<span class="failure"> {failure}</span>{/if}</span
		>
		<button class="keep target" disabled={opening} onclick={keep}>Keep Plus</button>
		<button class="dismiss target" aria-label="Dismiss until tomorrow" onclick={() => offer.dismissReminder()}
			><X size={14} /></button
		>
	</div>
{/if}

<style>
	.notice {
		flex: none;
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 34px;
		padding: 6px 14px;
		background: var(--panel);
		box-shadow: inset 0 -1px 0 var(--ink-rule-soft);
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	@media (min-width: 768px) {
		.notice {
			border-radius: var(--r-frame);
			box-shadow: var(--island-ring);
		}
	}

	.words {
		flex: 1;
		min-width: 0;
	}

	.failure {
		color: var(--ink-secondary);
	}

	.keep {
		flex: none;
		min-height: 32px;
		padding: 0 12px;
		border: 0;
		border-radius: var(--r-control);
		background: var(--accent);
		color: var(--desk);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
		transition: background var(--dur-hover) var(--ease);
	}

	.keep:hover {
		background: var(--accent-text);
	}

	.keep:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.keep:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.dismiss {
		flex: none;
		display: grid;
		place-items: center;
		color: var(--ink-secondary);
	}

	.dismiss:hover {
		color: var(--ink-body);
	}
</style>
