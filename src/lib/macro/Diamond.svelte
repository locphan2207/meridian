<script lang="ts">
	/**
	 * The projections mark (#241): a small diamond, then the words beside it.
	 *
	 * It replaced the asterisk on the meeting list and the boxed chips under
	 * Next decision. `ink` (body ink, never cyan) on the next meeting, which is the one the reader
	 * is looking toward; `muted` on every other, where it is a legend entry and
	 * not a call to attention. Decorative unless `label` is given — the words
	 * beside it carry the meaning — and the footnote, where it stands for those
	 * words, gives it one.
	 */
	interface Props {
		tone?: 'ink' | 'muted';
		label?: string;
	}

	let { tone = 'muted', label }: Props = $props();
</script>

{#if label}
	<svg class="diamond {tone}" width="9" height="9" viewBox="0 0 9 9" role="img" aria-label={label}>
		<path d="M4.5 0 9 4.5 4.5 9 0 4.5z" />
	</svg>
{:else}
	<svg class="diamond {tone}" width="9" height="9" viewBox="0 0 9 9" aria-hidden="true">
		<path d="M4.5 0 9 4.5 4.5 9 0 4.5z" />
	</svg>
{/if}

<style>
	.diamond {
		flex: none;
		display: inline-block;
	}

	.ink {
		fill: var(--ink-body);
	}

	.muted {
		fill: var(--ink-mark-faint);
	}
</style>
