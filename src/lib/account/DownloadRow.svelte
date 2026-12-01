<script lang="ts">
	import { accountExport } from '$lib/state/accountExport.svelte';
	import { session } from '$lib/state/session.svelte';
	import SettingRow from './SettingRow.svelte';

	/**
	 * Your data's Download row (design/account.md §7, Decision 10, #326).
	 *
	 * Download saves `meridian-account-YYYY-MM-DD.json` from `GET /api/me/export`
	 * and then says what it held, counted from the file itself: "meridian-account-
	 * 2026-11-29.json · your profile, preferences, 2 lists and 7 notes". The CSV
	 * per list is offered under that line, one link a list, built from the same
	 * file (`state/accountExport.svelte.ts` says why they are not saved with it).
	 *
	 * The avatar menu's "Download your data" runs the same download, so a
	 * download started there is reported here too. A failure says so in place
	 * and keeps the server's own words under it.
	 */
	const mine = $derived(accountExport.owner === session.user?.uid);
	const done = $derived(mine ? accountExport.done : undefined);
	const csvs = $derived(mine ? accountExport.csvs : []);
	const failure = $derived(accountExport.failure);
</script>

<SettingRow
	label="Download your data"
	value="Your profile, preferences, lists and notes as one JSON file, and a CSV of each list."
>
	{#snippet control()}
		<button
			class="action"
			disabled={accountExport.busy}
			onclick={() => void accountExport.download()}>Download</button
		>
	{/snippet}
	{#if failure}
		<div class="outcome" role="alert">
			<p>Not downloaded. Try again.</p>
			{#if failure.error}
				<p class="quiet">{failure.error}</p>
			{/if}
		</div>
	{:else if done}
		<div class="outcome" role="status">
			<p class="done">{done}</p>
			{#if csvs.length > 0}
				<p class="csvs">
					<span class="quiet">{csvs.length === 1 ? 'Its list as CSV:' : 'Each list as CSV:'}</span>
					{#each csvs as csv (csv.fileName)}
						<button class="link" onclick={() => accountExport.saveCsv(csv)}>{csv.fileName}</button>
					{/each}
				</p>
			{/if}
		</div>
	{/if}
</SettingRow>

<style>
	.outcome {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: var(--text-caption);
		color: var(--ink-body);
	}

	p {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.quiet {
		color: var(--ink-label);
	}

	.csvs {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		column-gap: 12px;
	}

	.link {
		display: inline-flex;
		align-items: center;
		min-height: var(--target);
		min-width: 0;
		text-align: left;
		overflow-wrap: anywhere;
		color: var(--accent-text);
	}

	.link:hover {
		text-decoration: underline;
	}
</style>
