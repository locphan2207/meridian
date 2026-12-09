<script lang="ts" generics="T extends string">
	interface Option {
		value: T;
		label: string;
		/** Said on hover — what an option means, or why it has nothing behind it. */
		title?: string;
	}

	interface Props {
		/** The group's name, for a screen reader: "Chamber". */
		label: string;
		options: Option[];
		value: T;
		onpick: (value: T) => void;
		/** Drawn and not pressable — the window chips over the free slice (#361). */
		disabled?: boolean;
		/** Said on hover over the whole group while it is disabled. */
		title?: string;
	}

	let { label, options, value, onpick, disabled = false, title }: Props = $props();
</script>

<!--
	One pick-one filter: the toolbar's segmented control, as a labelled group of
	pressed/unpressed buttons. Four of them make the feed's filter row.
-->
<div class="segmented" class:disabled role="group" aria-label={label} title={disabled ? title : undefined}>
	{#each options as option (option.value)}
		<button
			type="button"
			class="segment"
			class:active={option.value === value}
			aria-pressed={option.value === value}
			title={disabled ? undefined : option.title}
			{disabled}
			onclick={() => onpick(option.value)}
		>
			{option.label}
		</button>
	{/each}
</div>

<style>
	/* The feed board's control (#246): a raised track with the island's ring,
	 * the picked segment a neutral wash in the body ink — it says which, it is
	 * not the accent's "press me". 28px at desk width, past the 24px floor. */
	.segmented {
		display: flex;
		gap: 2px;
		padding: 2px;
		background: var(--raised);
		box-shadow: var(--island-ring);
		border-radius: var(--r-field);
	}

	.segment {
		height: 28px;
		padding: 0 11px;
		font-size: var(--text-small);
		white-space: nowrap;
		border-radius: var(--r-chip);
		color: var(--ink-secondary);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.segmented.disabled {
		opacity: 0.5;
	}

	.segment:disabled {
		cursor: default;
	}

	.segment:hover:not(.active):not(:disabled) {
		color: var(--ink-body);
	}

	.segment.active {
		background: var(--ink-rule-faint);
		color: var(--ink-body);
		font-weight: 500;
	}

	/* A thumb's target on a phone: 44px, drawn at the size it is pressed at
	   (#209), and the phone board's 14px type. */
	@media (max-width: 767px) {
		.segment {
			height: auto;
			min-height: var(--target);
			min-width: var(--target);
			padding: 0 14px;
			font-size: var(--text-control);
		}
	}
</style>
