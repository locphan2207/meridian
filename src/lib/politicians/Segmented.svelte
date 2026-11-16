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
	}

	let { label, options, value, onpick }: Props = $props();
</script>

<!--
	One pick-one filter: the toolbar's segmented control, as a labelled group of
	pressed/unpressed buttons. Four of them make the feed's filter row.
-->
<div class="segmented" role="group" aria-label={label}>
	{#each options as option (option.value)}
		<button
			type="button"
			class="segment"
			class:active={option.value === value}
			aria-pressed={option.value === value}
			title={option.title}
			onclick={() => onpick(option.value)}
		>
			{option.label}
		</button>
	{/each}
</div>

<style>
	.segmented {
		display: flex;
		gap: 1px;
		padding: 2px;
		background: var(--raised);
		border-radius: var(--r-control);
	}

	.segment {
		font-size: var(--text-small);
		padding: 4px 10px;
		border-radius: var(--r-chip);
		color: var(--ink-secondary);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.segment:hover:not(.active) {
		color: var(--ink-body);
	}

	.segment.active {
		background: var(--accent-segment);
		color: var(--accent-text);
	}

	/* A thumb's target on a phone: 44px, drawn at the size it is pressed at
	   (#209; it was 32, the first board's). */
	@media (max-width: 767px) {
		.segment {
			min-height: var(--target);
			min-width: var(--target);
			padding: 0 12px;
		}
	}
</style>
