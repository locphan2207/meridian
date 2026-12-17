<script lang="ts">
	/**
	 * Deleting a note asks in place, in the note's own footer — never a dialog
	 * over the terminal (`design/notes.md`, section 6). Keep takes focus when
	 * it is drawn, so a stray Enter keeps the note, and Esc keeps it too. A
	 * failed delete says "Not deleted. Try again." and leaves Delete to press
	 * again. The owner dims the note above it and owns the call.
	 *
	 * No red: the gain and loss colours mean gain and loss, and the one place
	 * a note's surfaces carry them is its "since" figure (`NoteMeta`).
	 */
	let {
		pending = false,
		failed = false,
		onkeep,
		ondelete
	}: {
		/** The delete is out. */
		pending?: boolean;
		/** The last delete failed; the note is still there. */
		failed?: boolean;
		onkeep: () => void;
		ondelete: () => void;
	} = $props();

	const id = $props.id();
	let keep = $state<HTMLButtonElement>();

	$effect(() => {
		// Synchronising an outside system: Keep is focused once, as the confirm appears.
		keep?.focus();
	});

	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		event.stopPropagation();
		onkeep();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="confirm" role="group" aria-labelledby="{id}-ask" {onkeydown}>
	<p class="ask" id="{id}-ask">Delete this note? This can't be undone.</p>
	<span class="buttons">
		<button type="button" class="keep" bind:this={keep} disabled={pending} onclick={onkeep}>Keep</button>
		<button type="button" class="delete" disabled={pending} aria-describedby={failed ? `${id}-failed` : undefined} onclick={ondelete}
			>{pending ? 'Deleting…' : 'Delete'}</button
		>
	</span>
	{#if failed}
		<p class="failure" id="{id}-failed" role="alert">Not deleted. Try again.</p>
	{/if}
</div>

<style>
	.confirm {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 12px;
		padding: 6px 8px 6px 12px;
		border-radius: var(--r-field);
		background: var(--raised);
		font-size: var(--text-ui);
		color: var(--ink-value);
	}

	p {
		margin: 0;
	}

	.ask {
		flex: 1 1 200px;
		min-width: 0;
	}

	.buttons {
		display: inline-flex;
		gap: 8px;
		margin-left: auto;
	}

	button {
		min-height: var(--target);
		padding: 0 12px;
		border-radius: var(--r-control);
		font-size: var(--text-ui);
		white-space: nowrap;
	}

	.keep {
		background: var(--accent-chip);
		color: var(--accent-text);
	}

	.delete {
		color: var(--ink-body);
		box-shadow: inset 0 0 0 1px var(--ink-line-strong);
	}

	.delete:hover:not(:disabled) {
		background: var(--ink-hover);
	}

	button:disabled {
		opacity: 0.6;
	}

	.failure {
		flex-basis: 100%;
		color: var(--ink-body);
	}
</style>
