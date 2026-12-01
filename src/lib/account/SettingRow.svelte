<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * One setting (design/account.md §2): a label, a quiet line under it saying
	 * the current value, and one control at the right. `children`, when given,
	 * is drawn under the row across its whole width — an inline edit, an
	 * in-place confirm — so nothing opens over the page.
	 *
	 * Below 768 the control takes a line of its own when the row cannot hold
	 * it beside the label (a seven-range segmented control at 390), rather
	 * than pushing the row sideways.
	 */
	interface Props {
		label: string;
		/** The value line. A string, or a snippet for one with a tag in it. */
		value?: string | Snippet;
		control?: Snippet;
		children?: Snippet;
		/** For `aria-labelledby` on a control that has no words of its own. */
		id?: string;
	}

	let { label, value, control, children, id }: Props = $props();
</script>

<div class="row">
	<div class="head">
		<div class="words">
			<span class="label" {id}>{label}</span>
			{#if typeof value === 'string'}
				<span class="value">{value}</span>
			{:else if value}
				<span class="value">{@render value()}</span>
			{/if}
		</div>
		{#if control}
			<div class="control">{@render control()}</div>
		{/if}
	</div>
	{#if children}
		<div class="below">{@render children()}</div>
	{/if}
</div>

<style>
	.row {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px 0;
		border-top: 1px solid var(--ink-rule-soft);
	}

	.row:first-of-type {
		border-top: none;
	}

	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px 24px;
	}

	.words {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
		flex: 1 1 220px;
	}

	.label {
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	.value {
		font-size: var(--text-caption);
		color: var(--ink-label);
		overflow-wrap: anywhere;
	}

	.control {
		flex: none;
		display: flex;
		align-items: center;
		gap: 8px;
		max-width: 100%;
	}

	.below {
		min-width: 0;
	}
</style>
