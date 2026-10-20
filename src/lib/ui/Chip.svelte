<script lang="ts">
	interface Props {
		label: string;
		active?: boolean;
		onclick?: () => void;
	}

	let { label, active = false, onclick }: Props = $props();
</script>

<button class="chip" class:active {onclick} aria-pressed={active}>{label}</button>

<style>
	.chip {
		font-size: var(--text-small);
		padding: 3px 9px;
		border-radius: var(--r-chip);
		white-space: nowrap;
		color: var(--ink-tertiary);
		border: 1px solid var(--ink-rule);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.chip:hover:not(.active) {
		color: var(--ink-body);
	}

	.chip.active {
		background: var(--accent-chip-active);
		color: var(--accent-text);
		border-color: transparent;
	}
</style>
