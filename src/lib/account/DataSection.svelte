<script lang="ts">
	import { tick } from 'svelte';
	import { PRIMARY_LIST } from '$lib/data/api';
	import { confirmsEmail, erasedLine } from '$lib/domain/accountPage';
	import { session } from '$lib/state/session.svelte';
	import { watchlist } from '$lib/state/watchlist.svelte';
	import DownloadRow from './DownloadRow.svelte';
	import SectionFrame from './SectionFrame.svelte';
	import SettingRow from './SettingRow.svelte';

	/**
	 * Your data (design §7): the download (#326's row) and Delete account.
	 *
	 * Delete asks in place, never in a dialog over the page: what is erased,
	 * counted from what exists; that market data stays; a link to download
	 * first; and the account's email typed to confirm (Decision 9) — Delete
	 * stays disabled until it matches, trimmed and in any case
	 * (`confirmsEmail`). Keep my account takes focus, so a stray Enter keeps it.
	 *
	 * The count reads the rail for the primary list, because the rail is the
	 * render source of truth and the server's copy trails it by a debounce.
	 */
	interface Props {
		status: 'loading' | 'failed' | 'ready';
		onretry: () => void;
		leave: (go: () => Promise<string | undefined>) => Promise<void>;
	}

	let { status, onretry, leave }: Props = $props();

	const user = $derived(session.user);
	const lists = $derived(
		session.lists.map((l) => (l.id === PRIMARY_LIST ? { symbols: watchlist.symbols } : l))
	);

	let asking = $state(false);
	let typed = $state('');
	let deleting = $state(false);
	let failure = $state('');
	let keep = $state<HTMLButtonElement>();
	let ask = $state<HTMLButtonElement>();

	const matches = $derived(user ? confirmsEmail(typed, user.email) : false);

	async function askDelete() {
		typed = '';
		failure = '';
		asking = true;
		await tick();
		keep?.focus();
	}

	async function keepAccount() {
		asking = false;
		typed = '';
		failure = '';
		await tick();
		ask?.focus();
	}

	function remove() {
		if (!matches || deleting) return;
		deleting = true;
		failure = '';
		void leave(async () => {
			const error = await session.deleteAccount();
			deleting = false;
			if (error) {
				failure = `Not deleted. ${error.error}`;
				return undefined;
			}
			return '/terminal';
		});
	}
</script>

<SectionFrame id="data" title="Your data" {status} rows={1} {onretry}>
	{#if user}
		<DownloadRow />

		<SettingRow label="Delete account" value="Erases your account and everything in it.">
			{#snippet control()}
				{#if !asking}
					<button class="action" bind:this={ask} onclick={askDelete}>Delete account</button>
				{/if}
			{/snippet}
			{#if asking}
				<div class="confirm" role="group" aria-label="Delete your account">
					<p class="erased">This erases {erasedLine(lists)}.</p>
					<p class="quiet">Market data is not yours to delete and stays as it is.</p>
					<p><a class="link" href="#data">Download your data first</a></p>
					<label class="typed">
						<span>Type your email to confirm</span>
						<input
							class="input"
							type="email"
							autocomplete="off"
							spellcheck="false"
							bind:value={typed}
							onkeydown={(e) => {
								if (e.key === 'Enter') remove();
								else if (e.key === 'Escape') void keepAccount();
							}}
						/>
					</label>
					{#if failure}
						<p class="failure" role="alert">{failure}</p>
					{/if}
					<div class="buttons">
						<button class="action" bind:this={keep} onclick={keepAccount}>Keep my account</button>
						<button class="action quiet" disabled={!matches || deleting} onclick={remove}
							>Delete account</button
						>
					</div>
				</div>
			{/if}
		</SettingRow>
	{/if}
</SectionFrame>

<style>
	.confirm {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px 14px;
		border-radius: var(--r-field);
		background: var(--raised);
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	p {
		margin: 0;
	}

	.quiet {
		color: var(--ink-label);
	}

	.link {
		display: inline-flex;
		align-items: center;
		min-height: var(--target);
		color: var(--accent-text);
	}

	.typed {
		display: flex;
		flex-direction: column;
		gap: 6px;
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	/* In a column, the field's row basis would be its height. */
	.typed .input {
		flex: none;
	}

	.failure {
		font-size: var(--text-caption);
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
</style>
