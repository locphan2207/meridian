<script lang="ts">
	import { tick } from 'svelte';
	import PasswordHint from '$lib/auth/PasswordHint.svelte';
	import type { ApiUser } from '$lib/data/api';
	import { passwordMeetsRule, reauthDue } from '$lib/domain/account';
	import { passwordLine } from '$lib/domain/accountPage';
	import { session } from '$lib/state/session.svelte';
	import SettingRow from './SettingRow.svelte';

	/**
	 * Security's Password row (design §4, "Password"; #327).
	 *
	 * The value line is Identity Platform's `passwordUpdatedAt` on the
	 * reader's calendar — "Changed Oct 31, 2026", "Never changed", or a dash
	 * when it did not say (`passwordLine`). Change opens a form in the row,
	 * never a dialog: the current password only when re-auth is due
	 * (`reauthDue`, Decision 7), the new one with the sign-up hint, Save.
	 * Esc or Cancel closes it.
	 *
	 * The answers it can get, and what each says:
	 * - a wrong current password: "That password is incorrect", on the field,
	 *   and nothing more — the server's 401 is the sign-in failure's;
	 * - a new password the rule refuses: the server's words, on that field;
	 * - too many attempts: the throttle's own words;
	 * - anything else: "Not saved. Try again.", with what was typed kept.
	 *
	 * Done closes the form and says "Password changed. Every other session
	 * has been signed out." (Decision 8); the value line has moved by then,
	 * from the account read again.
	 */
	let { user }: { user: ApiUser } = $props();

	const id = $props.id();

	let editing = $state(false);
	/** Whether the form asks for the current password — fixed when it opens, or on a 401. */
	let askCurrent = $state(false);
	let current = $state('');
	let next = $state('');
	let saving = $state(false);
	let currentError = $state('');
	let nextError = $state('');
	let failure = $state('');
	let done = $state('');

	let changeButton = $state<HTMLButtonElement>();
	let currentField = $state<HTMLInputElement>();
	let nextField = $state<HTMLInputElement>();

	const value = $derived(passwordLine(user.passwordUpdatedAt, user.createdAt));

	function clearErrors() {
		currentError = '';
		nextError = '';
		failure = '';
	}

	async function open() {
		askCurrent = reauthDue(user.authAt, Date.now());
		current = '';
		next = '';
		clearErrors();
		done = '';
		editing = true;
		await tick();
		(askCurrent ? currentField : nextField)?.focus();
	}

	async function close() {
		editing = false;
		current = '';
		next = '';
		clearErrors();
		await tick();
		changeButton?.focus();
	}

	async function focusCurrent() {
		await tick();
		currentField?.focus();
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (saving) return;
		clearErrors();

		// The form may have stayed open past the ten minutes; the server would
		// refuse it, so ask here first rather than spend an attempt.
		if (!askCurrent && reauthDue(user.authAt, Date.now())) askCurrent = true;
		if (askCurrent && !current) {
			currentError = 'Enter your current password.';
			void focusCurrent();
			return;
		}
		if (!passwordMeetsRule(next)) {
			nextError = 'Use at least 10 characters, one of them not a letter';
			nextField?.focus();
			return;
		}

		saving = true;
		const error = await session.changePassword(askCurrent ? { current, next } : { next });
		saving = false;

		if (!error) {
			await close();
			done = 'Password changed. Every other session has been signed out.';
			return;
		}

		if (error.status === 401 && error.field === 'current') {
			askCurrent = true;
			currentError = 'That password is incorrect';
			void focusCurrent();
		} else if (error.status === 422 && error.field === 'next') {
			nextError = error.error;
			nextField?.focus();
		} else if (error.status === 429 || error.code === 'session_failed') {
			failure = error.error;
		} else {
			failure = 'Not saved. Try again.';
		}
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			void close();
		}
	}
</script>

<SettingRow label="Password" id="{id}-label" value={editing ? undefined : value}>
	{#snippet control()}
		{#if !editing}
			<button class="action" bind:this={changeButton} onclick={open} aria-describedby="{id}-label"
				>Change</button
			>
		{/if}
	{/snippet}
	{#if editing}
		<form class="change" onsubmit={save} aria-labelledby="{id}-label" novalidate>
			<!-- The account's address, for a password manager to file the new password under. -->
			<input type="email" autocomplete="username" value={user.email} hidden readonly />

			{#if askCurrent}
				<div class="field">
					<label for="{id}-current">Current password</label>
					<input
						bind:this={currentField}
						bind:value={current}
						id="{id}-current"
						class="input"
						type="password"
						autocomplete="current-password"
						{onkeydown}
						aria-invalid={currentError ? 'true' : undefined}
						aria-describedby={currentError ? `${id}-current-error` : `${id}-current-why`}
					/>
					{#if currentError}
						<p class="error" id="{id}-current-error" role="alert">{currentError}</p>
					{:else}
						<p class="why" id="{id}-current-why">
							You signed in over ten minutes ago, so this asks for it again.
						</p>
					{/if}
				</div>
			{/if}

			<div class="field">
				<label for="{id}-next">New password</label>
				<input
					bind:this={nextField}
					bind:value={next}
					id="{id}-next"
					class="input"
					type="password"
					autocomplete="new-password"
					{onkeydown}
					aria-invalid={nextError ? 'true' : undefined}
					aria-describedby={nextError ? `${id}-next-error` : `${id}-next-hint`}
				/>
				{#if nextError}
					<p class="error" id="{id}-next-error" role="alert">{nextError}</p>
				{/if}
				<PasswordHint id="{id}-next-hint" password={next} />
			</div>

			{#if failure}
				<p class="error" role="alert">{failure}</p>
			{/if}

			<div class="buttons">
				<button type="button" class="action quiet" onclick={close} {onkeydown}>Cancel</button>
				<button type="submit" class="action" disabled={saving} {onkeydown}>{saving ? 'Saving…' : 'Save'}</button>
			</div>
		</form>
	{:else if done}
		<p class="done" role="status">{done}</p>
	{/if}
</SettingRow>

<style>
	.change {
		display: flex;
		flex-direction: column;
		gap: 14px;
		max-width: 420px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	/*
	 * The page's field grows along a row (`flex: 1 1 220px`); in this column
	 * that basis would be its height. One class more than the page's rule.
	 */
	.change .field .input {
		flex: none;
	}

	label {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.why,
	.error,
	.done {
		margin: 0;
		font-size: var(--text-caption);
	}

	.why {
		color: var(--ink-caption-dim);
	}

	.error,
	.done {
		color: var(--ink-body);
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
</style>
