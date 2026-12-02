<script lang="ts">
	import { tick } from 'svelte';
	import type { ApiUser } from '$lib/data/api';
	import { reauthDue } from '$lib/domain/account';
	import { changeSentLine } from '$lib/domain/accountEmail';
	import { session } from '$lib/state/session.svelte';
	import SettingRow from './SettingRow.svelte';

	/**
	 * Profile's Email row (design §3, §4 "Email"): the address, "unconfirmed"
	 * beside it while it is, and Change — two steps inline, never a dialog.
	 *
	 * 1. The new address, and the current password when the session's sign-in
	 *    is over ten minutes old (`reauthDue`, Decision 7). Send confirmation.
	 * 2. "If that address can receive it, a link is on its way …" — the same
	 *    line for a free address and a taken one, because the server's answer
	 *    is the same 204 for both. The address on the row does not change
	 *    until the link is followed.
	 *
	 * A refusal keeps what was typed and says the server's own words on the
	 * field it names: a malformed address (422), a wrong password (401), the
	 * throttle (429). A password asked for late — the ten minutes ran out with
	 * the form open — is answered by drawing the password field.
	 */
	let { user }: { user: ApiUser } = $props();

	let step = $state<'idle' | 'form' | 'sent'>('idle');
	let next = $state('');
	let current = $state('');
	let askPassword = $state(false);
	let sending = $state(false);
	let failure = $state<{ field?: string; words: string } | null>(null);
	/** The address the change was asked from, for step two's sentence. */
	let from = $state('');

	let emailField = $state<HTMLInputElement>();
	let passwordField = $state<HTMLInputElement>();
	let changeButton = $state<HTMLButtonElement>();
	let sentLine = $state<HTMLParagraphElement>();

	async function open() {
		next = '';
		current = '';
		failure = null;
		askPassword = reauthDue(user.authAt, Date.now());
		step = 'form';
		await tick();
		emailField?.focus();
	}

	async function close() {
		step = 'idle';
		current = '';
		failure = null;
		await tick();
		changeButton?.focus();
	}

	async function send(event: SubmitEvent) {
		event.preventDefault();
		if (sending) return;
		sending = true;
		failure = null;
		const error = await session.changeEmail(next, askPassword ? current : undefined);
		sending = false;

		if (!error) {
			from = user.email;
			current = '';
			step = 'sent';
			await tick();
			sentLine?.focus();
			return;
		}

		if (error.status === 401 && error.field === 'current') {
			const late = !askPassword;
			askPassword = true;
			failure = late ? null : { field: 'current', words: error.error };
			await tick();
			passwordField?.focus();
			return;
		}
		if (error.status === 422 || error.status === 429) {
			failure = { field: error.field, words: error.error };
			return;
		}
		failure = { words: 'Not sent. Try again.' };
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			void close();
		}
	}
</script>

<SettingRow label="Email" id="email-label">
	{#snippet value()}
		{user.email}{#if !user.emailVerified}<span class="tag">unconfirmed</span>{/if}
	{/snippet}
	{#snippet control()}
		{#if step === 'idle'}
			<button class="action" bind:this={changeButton} onclick={open} aria-describedby="email-label"
				>Change</button
			>
		{/if}
	{/snippet}
	{#if step === 'form'}
		<form class="change" onsubmit={send} novalidate>
			<label class="field">
				<span>New email</span>
				<input
					bind:this={emailField}
					bind:value={next}
					class="input"
					type="email"
					autocomplete="email"
					spellcheck="false"
					maxlength="254"
					aria-invalid={failure?.field === 'email' ? 'true' : undefined}
					aria-describedby={failure?.field === 'email' ? 'email-failure' : undefined}
					{onkeydown}
				/>
			</label>
			{#if failure?.field === 'email'}
				<p class="failure" id="email-failure" role="alert">{failure.words}</p>
			{/if}
			{#if askPassword}
				<label class="field">
					<span>Current password</span>
					<input
						bind:this={passwordField}
						bind:value={current}
						class="input"
						type="password"
						autocomplete="current-password"
						aria-invalid={failure?.field === 'current' ? 'true' : undefined}
						aria-describedby={failure?.field === 'current' ? 'current-failure' : undefined}
						{onkeydown}
					/>
				</label>
				{#if failure?.field === 'current'}
					<p class="failure" id="current-failure" role="alert">{failure.words}</p>
				{/if}
			{/if}
			{#if failure && failure.field !== 'email' && failure.field !== 'current'}
				<p class="failure" role="alert">{failure.words}</p>
			{/if}
			<div class="buttons">
				<button type="button" class="action quiet" onclick={close}>Cancel</button>
				<button type="submit" class="action" disabled={sending}>Send confirmation</button>
			</div>
		</form>
	{:else if step === 'sent'}
		<div class="sent">
			<p bind:this={sentLine} tabindex="-1" role="status">{changeSentLine(from)}</p>
			<div class="buttons">
				<button class="action" onclick={close}>Done</button>
			</div>
		</div>
	{/if}
</SettingRow>

<style>
	.tag {
		margin-left: 8px;
		padding: 1px 6px;
		border-radius: var(--r-chip);
		box-shadow: inset 0 0 0 1px var(--ink-border-faint);
		font-size: var(--text-tag);
		color: var(--ink-secondary);
		white-space: nowrap;
	}

	.change,
	.sent {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	/* A grid, not a flex column: the page's `.input` carries a row's flex
	   basis, which in a column would become its height. */
	.field {
		display: grid;
		gap: 6px;
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.sent p {
		margin: 0;
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	.sent p:focus {
		outline: none;
	}

	.failure {
		margin: 0;
		font-size: var(--text-caption);
		color: var(--ink-body);
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
</style>
