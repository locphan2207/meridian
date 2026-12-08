<script lang="ts">
	/**
	 * A part of a panel behind the Plus lock (#359): outlined, a lock and a
	 * label — "Print 2", "Income flow". Never a figure, never a blur over a
	 * fake one (lock rule 2): what is locked is drawn as locked, and the free
	 * slice beside it is real.
	 *
	 * No product knowledge: the label comes in. The tile takes the height its
	 * row gives it; a grid of them is the caller's.
	 */
	import Lock from 'phosphor-svelte/lib/Lock';

	interface Props {
		label: string;
	}

	let { label }: Props = $props();
</script>

<div class="tile" role="img" aria-label="{label}, locked">
	<Lock size="1em" aria-hidden="true" />
	<span>{label}</span>
</div>

<style>
	.tile {
		min-width: 0;
		min-height: 64px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		padding: 8px;
		border-radius: var(--r-control);
		box-shadow: inset 0 0 0 1px var(--ink-rule);
		color: var(--ink-label);
		font-size: var(--text-label);
		text-align: center;
	}

	span {
		max-width: 100%;
		overflow-wrap: anywhere;
	}

	@media (max-width: 767px) {
		.tile {
			min-height: 48px;
		}
	}
</style>
