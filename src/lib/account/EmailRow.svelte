<script lang="ts">
	import type { ApiUser } from '$lib/data/api';
	import SettingRow from './SettingRow.svelte';

	/**
	 * Profile's Email row (design §3): the address, and "unconfirmed" beside it
	 * while Identity Platform has not seen it confirmed.
	 *
	 * Its Change control and the two-step inline flow (§4, "Email") are #328's
	 * and belong here; until then the row has no control, because a button that
	 * did nothing would be a lie on the screen.
	 */
	let { user }: { user: ApiUser } = $props();
</script>

<SettingRow label="Email">
	{#snippet value()}
		{user.email}{#if !user.emailVerified}<span class="tag">unconfirmed</span>{/if}
	{/snippet}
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
</style>
