<script lang="ts">
	import EnvelopeSimple from 'phosphor-svelte/lib/EnvelopeSimple';
	import type { ApiUser } from '$lib/data/api';
	import { canResend, VERIFY_RESEND_MS, verifySentLine } from '$lib/domain/accountEmail';
	import { session } from '$lib/state/session.svelte';

	/**
	 * "Confirm your email", at the top of Security while the address is
	 * unconfirmed, and nowhere else in the app (design §4; Decision 3: an
	 * unconfirmed account works fully, so this is a quiet note, not a gate).
	 *
	 * The date is the store's record of the last send (`verifySentAt`), or no
	 * date at all. Send again calls `POST /api/me/email/verify`, which answers
	 * 204 even when it refused inside the minute; the button rests for that
	 * minute after a press so it does not offer what the server will not do.
	 */
	let { user }: { user: ApiUser } = $props();

	let sending = $state(false);
	let resting = $state(false);
	let failure = $state('');

	async function sendAgain() {
		if (sending || resting) return;
		sending = true;
		failure = '';
		const error = await session.sendVerification();
		sending = false;
		if (error) {
			failure = error.status === 429 ? error.error : 'Not sent. Try again.';
			return;
		}
		resting = true;
		setTimeout(() => (resting = false), VERIFY_RESEND_MS);
	}

	const ready = $derived(!resting && canResend(user.verifySentAt));
</script>

<div class="banner" role="note" aria-labelledby="verify-title">
	<span class="icon" aria-hidden="true"><EnvelopeSimple size={16} /></span>
	<div class="words">
		<p>
			<strong id="verify-title">Confirm your email.</strong>
			{verifySentLine(user.email, user.verifySentAt)} Without it, a reset mail may not reach you.
		</p>
		{#if failure}
			<p class="failure" role="alert">{failure}</p>
		{/if}
	</div>
	<button class="action" onclick={sendAgain} disabled={sending || !ready}
		>{resting ? 'Sent' : 'Send again'}</button
	>
</div>

<style>
	.banner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 12px;
		margin-bottom: 6px;
		padding: 12px 14px;
		border-radius: var(--r-field);
		background: var(--raised);
	}

	.icon {
		display: inline-flex;
		align-self: flex-start;
		margin-top: 2px;
		color: var(--ink-label);
	}

	.words {
		flex: 1 1 220px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	p {
		margin: 0;
		font-size: var(--text-ui);
		color: var(--ink-body);
		overflow-wrap: anywhere;
	}

	strong {
		font-weight: inherit;
		color: var(--ink-body);
	}

	.failure {
		font-size: var(--text-caption);
	}
</style>
