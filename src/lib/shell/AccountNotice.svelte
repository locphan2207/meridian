<script lang="ts">
	import X from 'phosphor-svelte/lib/X';
	import { session } from '$lib/state/session.svelte';

	/**
	 * One sentence after the session was ended on purpose (design/account.md
	 * §7): "Your account is deleted. Everything in Meridian is still open to you
	 * without one." — on the signed-out terminal the delete lands on. It stays
	 * until dismissed or the next sign-in, and nothing about it moves.
	 */
</script>

{#if session.notice}
	<div class="notice" role="status">
		<span class="words">{session.notice}</span>
		<button class="dismiss target" aria-label="Dismiss" onclick={() => (session.notice = null)}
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
