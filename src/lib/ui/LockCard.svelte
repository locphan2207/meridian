<script lang="ts" module>
	/** A button on the card: a link when it goes somewhere, a button when it does something. */
	export interface LockCardAction {
		label: string;
		href?: string;
		onclick?: () => void;
	}
</script>

<script lang="ts">
	/**
	 * The one lock card (#359), wherever a Plus feature is: a PLUS eyebrow
	 * with a lock, a question about this name in the display face, one line
	 * on what the feature shows, a primary button and "What's in Plus" — and,
	 * beside them, the free slice the server cut, with the rest as locked
	 * tiles (`slice`).
	 *
	 * **The layout never changes; only the copy does.** No product knowledge
	 * comes in except as words and a snippet: the question, the line, the
	 * buttons' labels and targets, the offer's note. Which button a reader is
	 * offered is decided outside (`lockAction` in `domain/plusLock.ts`), so
	 * the card takes the state, never the session.
	 *
	 * How it sits is the width it is given, not a prop: a container query on
	 * the card's own box, so the same card in a drawer, across a whole view
	 * and on a phone needs no size argument. Narrow, everything stacks — the
	 * words, the slice, the offer's note, then the buttons at full width. From
	 * 720px with a slice, the words and buttons are one column and the slice
	 * the other (the drawer, canvas screen 4); without one, the buttons stand
	 * in a column to the right of the words (a whole view, screen 5).
	 */
	import type { Snippet } from 'svelte';
	import Lock from 'phosphor-svelte/lib/Lock';

	interface Props {
		/** The eyebrow's word. */
		eyebrow?: string;
		/** About this name, in the display face: "How did the tape take NVDA's prints?" */
		question: string;
		/** What the feature shows, in one line. */
		line: string;
		action: LockCardAction;
		/** "What's in Plus". */
		secondary?: LockCardAction;
		/** One line under the buttons with an eyebrow of its own — the launch offer's. */
		note?: { eyebrow: string; text: string };
		/** The free slice and the locked tiles. */
		slice?: Snippet;
		/** The question's level in the page's outline. */
		heading?: 'h2' | 'h3';
	}

	let { eyebrow = 'Plus', question, line, action, secondary, note, slice, heading = 'h2' }: Props = $props();

	const id = $props.id();
</script>

{#snippet button(a: LockCardAction, kind: 'primary' | 'secondary')}
	{#if a.href}
		<a class="btn {kind}" href={a.href} onclick={a.onclick}>{a.label}</a>
	{:else}
		<button type="button" class="btn {kind}" onclick={a.onclick}>{a.label}</button>
	{/if}
{/snippet}

<div class="host">
	<section class="lock" aria-labelledby="{id}-q" data-slice={slice ? '' : undefined}>
		<div class="words">
			<span class="eyebrow"><Lock size="1.1em" weight="bold" aria-hidden="true" />{eyebrow}</span>
			<svelte:element this={heading} id="{id}-q" class="question">{question}</svelte:element>
			<p class="line">{line}</p>
		</div>

		{#if slice}
			<div class="slice">{@render slice()}</div>
		{/if}

		<div class="act">
			<div class="buttons">
				{@render button(action, 'primary')}
				{#if secondary}{@render button(secondary, 'secondary')}{/if}
			</div>
			{#if note}
				<p class="note"><span class="note-eyebrow">{note.eyebrow}</span>{note.text}</p>
			{/if}
		</div>
	</section>
</div>

<style>
	.host {
		container-type: inline-size;
		min-width: 0;
	}

	/* Narrow: one column, the offer's note above full-width buttons (screen 8). */
	.lock {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-areas: 'words' 'slice' 'act';
		gap: 12px;
		padding: 20px;
		border-radius: var(--r-tile);
		background: var(--raised);
	}

	.words {
		grid-area: words;
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-width: 0;
	}

	.slice {
		grid-area: slice;
		min-width: 0;
	}

	.act {
		grid-area: act;
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
	}

	.eyebrow {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--accent-text);
		font-size: var(--text-label);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.question {
		margin: 0;
		font-family: var(--font-display);
		font-weight: 400;
		font-size: var(--text-read-earnings);
		line-height: 1.2;
		color: var(--ink-body);
		text-wrap: balance;
	}

	.line {
		margin: 0;
		font-size: var(--text-lead);
		line-height: 1.55;
		color: var(--ink-secondary);
	}

	.buttons {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.btn {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 48px;
		padding: 0 18px;
		border-radius: var(--r-control);
		font-size: var(--text-control);
		text-decoration: none;
		white-space: nowrap;
		transition:
			background var(--dur-hover) var(--ease),
			box-shadow var(--dur-hover) var(--ease);
	}

	.btn.primary {
		background: var(--accent);
		color: var(--desk);
		font-weight: 600;
	}

	.btn.primary:hover {
		background: var(--accent-text);
	}

	/* On the phone "What's in Plus" is a link under the button, not a second box. */
	.btn.secondary {
		min-height: 44px;
		color: var(--accent-text);
		font-weight: 500;
	}

	.btn.secondary:hover {
		color: var(--accent);
	}

	.btn:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.note {
		order: -1;
		margin: 0;
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	.note-eyebrow {
		display: block;
		color: var(--accent-text);
		font-size: var(--text-tag);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	/* From 480: the buttons side by side, the outlined secondary, the note under them. */
	@container (min-width: 480px) {
		.lock {
			padding: 28px;
			gap: 14px;
		}

		.words {
			gap: 14px;
		}

		.question {
			font-size: var(--text-page-title);
			line-height: 1.15;
		}

		.buttons {
			flex-direction: row;
			flex-wrap: wrap;
			gap: 10px;
		}

		.btn {
			min-height: 44px;
		}

		.btn.secondary {
			color: var(--ink-body);
			box-shadow: inset 0 0 0 1px var(--ink-border);
		}

		.btn.secondary:hover {
			color: var(--ink-body);
			background: var(--surface-hover);
		}

		.note {
			order: 0;
		}
	}

	/* A drawer's width with a slice (screen 4): words and buttons, then the slice beside them. */
	@container (min-width: 720px) {
		.lock[data-slice] {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			grid-template-areas: 'words slice' 'act slice';
			grid-template-rows: auto 1fr;
			column-gap: 36px;
			align-items: start;
		}

		/* A whole view, no slice in the card (screen 5): the buttons in a column on the right. */
		.lock:not([data-slice]) {
			grid-template-columns: minmax(0, 1fr) 220px;
			grid-template-areas: 'words act';
			column-gap: 40px;
			align-items: center;
		}

		.lock:not([data-slice]) .words {
			max-width: 640px;
			gap: 10px;
		}

		.lock:not([data-slice]) .buttons {
			flex-direction: column;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.btn {
			transition: none;
		}
	}
</style>
