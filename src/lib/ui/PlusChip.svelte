<script lang="ts">
	/**
	 * The PLUS mark beside a locked nav item or drawer tab (#359), or, as a
	 * dot, on the phone's tab bar, where a word does not fit under the icon.
	 *
	 * No product knowledge: it does not know which features are locked or who
	 * is reading. The caller draws it only where `state/plus` says the reader
	 * lacks the feature, so an entitled reader — and every reader while
	 * billing is off — sees none.
	 *
	 * The chip's word is read out with the item it sits in ("Earnings Plus").
	 * The dot has no word, so it carries none for a screen reader either: the
	 * tab it sits on says so in its own label.
	 */
	interface Props {
		/** `chip` (the default) or `dot`. A data attribute, so CSS owns the size. */
		form?: 'chip' | 'dot';
		label?: string;
	}

	let { form = 'chip', label = 'Plus' }: Props = $props();
</script>

{#if form === 'dot'}
	<span class="plus" data-form="dot" aria-hidden="true"></span>
{:else}
	<span class="plus" data-form="chip">{label}</span>
{/if}

<style>
	.plus[data-form='chip'] {
		display: inline-flex;
		align-items: center;
		flex: none;
		padding: 0 4px;
		border: 1px solid var(--plus-chip-edge);
		border-radius: var(--r-pill);
		color: var(--plus-chip-ink);
		font-family: var(--font-ui);
		font-size: var(--text-tag);
		font-weight: 600;
		line-height: 1.45;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		white-space: nowrap;
	}

	.plus[data-form='dot'] {
		display: block;
		width: 6px;
		height: 6px;
		border-radius: var(--r-round);
		background: var(--plus-dot);
	}
</style>
