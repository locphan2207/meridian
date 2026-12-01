<script lang="ts">
	import { tick } from 'svelte';
	import { memberSince } from '$lib/domain/accountPage';
	import { session } from '$lib/state/session.svelte';
	import EmailRow from './EmailRow.svelte';
	import SectionFrame from './SectionFrame.svelte';
	import SettingRow from './SettingRow.svelte';

	/**
	 * Profile (design §3): the name, edited inline; the email; member since.
	 *
	 * The name's edit is a field in the row: Enter saves (`PATCH /api/me`), Esc
	 * cancels. A save that fails keeps what was typed and says "Not saved. Try
	 * again." — or the server's own words when it refused the name itself.
	 */
	let { status, onretry }: { status: 'loading' | 'failed' | 'ready'; onretry: () => void } = $props();

	const user = $derived(session.user);

	let editing = $state(false);
	let draft = $state('');
	let saving = $state(false);
	let failure = $state('');
	let field = $state<HTMLInputElement>();
	let editButton = $state<HTMLButtonElement>();

	async function edit() {
		draft = user?.displayName ?? '';
		failure = '';
		editing = true;
		await tick();
		field?.focus();
		field?.select();
	}

	async function cancel() {
		editing = false;
		failure = '';
		await tick();
		editButton?.focus();
	}

	async function save() {
		if (saving) return;
		saving = true;
		failure = '';
		const error = await session.rename(draft);
		saving = false;
		if (error) {
			failure = error.status === 422 ? error.error : 'Not saved. Try again.';
			return;
		}
		await cancel();
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			void save();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			void cancel();
		}
	}
</script>

<SectionFrame id="profile" title="Profile" {status} rows={3} {onretry}>
	{#if user}
		<SettingRow label="Name" id="name-label" value={editing ? undefined : (user.displayName ?? 'Not set')}>
			{#snippet control()}
				{#if !editing}
					<button class="action" bind:this={editButton} onclick={edit} aria-describedby="name-label"
						>Edit</button
					>
				{/if}
			{/snippet}
			{#if editing}
				<div class="edit">
					<input
						bind:this={field}
						bind:value={draft}
						class="input"
						type="text"
						autocomplete="name"
						aria-labelledby="name-label"
						aria-invalid={failure ? 'true' : undefined}
						aria-describedby={failure ? 'name-failure' : undefined}
						maxlength="80"
						{onkeydown}
					/>
					<div class="buttons">
						<button class="action quiet" onclick={cancel}>Cancel</button>
						<button class="action" onclick={save} disabled={saving}>Save</button>
					</div>
				</div>
				{#if failure}
					<p class="failure" id="name-failure" role="alert">{failure}</p>
				{/if}
			{/if}
		</SettingRow>

		<EmailRow {user} />

		<SettingRow label="Member since" value={memberSince(user.createdAt)} />
	{/if}
</SectionFrame>

<style>
	.edit {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
	}

	.buttons {
		display: flex;
		gap: 8px;
	}

	.failure {
		margin: 8px 0 0;
		font-size: var(--text-caption);
		color: var(--ink-body);
	}
</style>
