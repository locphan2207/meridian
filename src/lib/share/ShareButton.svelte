<script lang="ts">
	import type { Snippet } from 'svelte';
	import { metrics } from '$lib/state/metrics.svelte';
	import SharePanel from './SharePanel.svelte';

	/**
	 * Share: the button, and the panel it opens under itself (#268).
	 *
	 * The one entry to every share card. The caller places it — the terminal
	 * puts it in Signal Read's top-right corner (#269) — and hands it the card
	 * as a snippet, which is drawn only while the panel is open, so a card's
	 * layout costs nothing until someone asks to share.
	 *
	 * Closed by the button again, by Escape (focus back on the button), or by a
	 * press anywhere outside it and the panel. Not modal: the terminal stays
	 * live behind it, and the card in it follows the figures as they move.
	 */
	interface Props {
		/** The panel's name and heading: "Share AAPL". */
		title: string;
		/** What Copy link copies: the page the card is of. */
		link: string;
		/** The card's inputs are in; Copy image waits for it. */
		ready?: boolean;
		/** Bindable, so the page can load what only the card reads while it is open. */
		open?: boolean;
		/** The card: one `<svg data-share-card viewBox="0 0 1600 900">`. */
		card: Snippet;
		/** A second sentence for the panel's size line, about what this card is. */
		note?: string;
		/** Nothing to share right now (the map while Replay plays, #271): the button is off and no panel shows. */
		disabled?: boolean;
		/**
		 * There is no card, and why (#270 — a section with nothing to draw):
		 * the button is `aria-disabled` with this as its title, and no panel
		 * opens. Not `disabled`, so it keeps its focus and the reason is read.
		 */
		unavailable?: string;
	}

	let { title, link, ready = true, open = $bindable(false), card, note, disabled = false, unavailable }: Props = $props();

	const id = $props.id();
	/** Open, and there is a card to show. */
	const shown = $derived(open && !disabled && !unavailable);
	let root = $state<HTMLElement>();
	let button = $state<HTMLButtonElement>();

	/*
	 * `aria-disabled` rather than `disabled`, so the button keeps its focus
	 * and its title — the reason — is still read and still shown on hover.
	 */
	function toggle() {
		if (unavailable) return;
		open = !open;
		if (open && !disabled) metrics.track('share.open');
	}

	function onkeydown(e: KeyboardEvent) {
		if (shown && e.key === 'Escape') {
			open = false;
			button?.focus();
		}
	}

	function onpointerdown(e: PointerEvent) {
		if (open && root && !root.contains(e.target as Node)) open = false;
	}
</script>

<svelte:window {onkeydown} />
<svelte:document {onpointerdown} />

<div class="share" bind:this={root}>
	<button
		type="button"
		class="button target"
		bind:this={button}
		aria-expanded={shown}
		aria-controls={shown ? `${id}-panel` : undefined}
		{disabled}
		aria-haspopup="dialog"
		aria-disabled={unavailable ? 'true' : undefined}
		title={unavailable ?? title}
		aria-label={title}
		onclick={toggle}
	>
		<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<path d="M7 9V1.5M4 4l3-2.5L10 4M2.5 8v3.5h9V8" />
		</svg>
	</button>
	{#if shown}
		<SharePanel id="{id}-panel" {title} {link} {ready} {card} {note} />
	{/if}
</div>

<style>
	.share {
		position: relative;
	}

	/* The glyph alone at every width (owner, 19 November 2026): a quiet icon in
	   the line of chrome it sits in, no chip, still `--target` to press. A tint
	   on hover and while its panel is open. The name is the `aria-label`. */
	.button {
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 6px;
		border-radius: var(--r-control);
		color: var(--ink-label);
	}

	.button:hover:not(:disabled):not([aria-disabled='true']),
	.button[aria-expanded='true'] {
		background: var(--ink-hover);
		color: var(--ink-body);
	}

	/* No card to share: the glyph faint — the title says why. */
	.button:disabled,
	.button[aria-disabled='true'] {
		color: var(--ink-tertiary);
		cursor: default;
	}
</style>
