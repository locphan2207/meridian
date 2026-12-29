<script lang="ts">
	import type { Snippet } from 'svelte';
	import { metrics } from '$lib/state/metrics.svelte';
	import { canCopyImages, copyImage, copyText, type CopyOutcome } from './clipboard';
	import { CARD_HEIGHT, CARD_WIDTH, cardPng } from './raster';

	/**
	 * The share panel (#268): the card's preview, **Copy image** and **Copy
	 * link**, and one line saying what the image is. The same for every card;
	 * opened by `ShareButton`, which owns it.
	 *
	 * The preview *is* the card — the snippet's `<svg data-share-card>` at the
	 * panel's width, scaled by its own viewBox — and Copy image copies that
	 * element (`cardPng`), so what the reader sees is what is pasted.
	 *
	 * Each button says what happened in its own label, for two seconds, then
	 * reads as it did: "Image copied", "Link copied". A browser without image
	 * writes is told so on the button before it is pressed, and one that
	 * refuses is told so after; neither offers a download.
	 */
	interface Props {
		/** The dialog's name and heading: "Share AAPL". */
		title: string;
		/** What Copy link copies. */
		link: string;
		/** The card's inputs are in; until then Copy image waits. */
		ready: boolean;
		card: Snippet;
		id: string;
		/** A second sentence after the size line, about what this card is. */
		note?: string;
	}

	let { title, link, ready, card, id, note }: Props = $props();

	const DONE_MS = 2000;

	let preview = $state<HTMLElement>();
	let image = $state<CopyOutcome | 'copying' | undefined>(canCopyImages() ? undefined : 'refused');
	let linked = $state<CopyOutcome | undefined>();

	const imageLabel = $derived(
		image === 'copying'
			? 'Copying…'
			: image === 'copied'
				? 'Image copied'
				: image === 'refused'
					? 'Your browser can’t copy images'
					: image === 'failed'
						? 'The image could not be drawn'
						: 'Copy image'
	);
	const linkLabel = $derived(
		linked === 'copied' ? 'Link copied' : linked === 'refused' ? 'Your browser can’t copy links' : 'Copy link'
	);

	let imageTimer: ReturnType<typeof setTimeout> | undefined;
	let linkTimer: ReturnType<typeof setTimeout> | undefined;

	async function onImage() {
		const svg = preview?.querySelector<SVGSVGElement>('svg[data-share-card]');
		if (!svg || image === 'copying') return;
		metrics.track('share.copy_image');
		clearTimeout(imageTimer);
		image = 'copying';
		// Called inside the click, and handed over as a promise: see `clipboard.ts`.
		const outcome = await copyImage(cardPng(svg));
		image = outcome;
		if (outcome === 'copied' || outcome === 'failed') {
			imageTimer = setTimeout(() => (image = undefined), DONE_MS);
		}
	}

	async function onLink() {
		metrics.track('share.copy_link');
		clearTimeout(linkTimer);
		linked = await copyText(link);
		if (linked === 'copied') linkTimer = setTimeout(() => (linked = undefined), DONE_MS);
	}

	$effect(() => () => {
		clearTimeout(imageTimer);
		clearTimeout(linkTimer);
	});
</script>

<div class="panel" role="dialog" aria-labelledby="{id}-title" {id} tabindex="-1">
	<h2 class="title" id="{id}-title">{title}</h2>
	<div class="preview" bind:this={preview}>
		{@render card()}
	</div>
	<div class="actions">
		<button
			type="button"
			class="action primary target"
			disabled={!ready || image === 'refused' || image === 'copying'}
			onclick={onImage}
			aria-live="polite"
		>
			{#if image !== 'refused'}
				<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true">
					<rect x="4.5" y="4.5" width="8" height="8" rx="1.5" />
					<path d="M9.5 4.5V3A1.5 1.5 0 0 0 8 1.5H3A1.5 1.5 0 0 0 1.5 3v5A1.5 1.5 0 0 0 3 9.5h1.5" />
				</svg>
			{/if}
			{imageLabel}
		</button>
		<button type="button" class="action target" onclick={onLink} aria-live="polite">
			<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true">
				<path d="M6 8a2.5 2.5 0 0 0 3.5 0l2-2a2.5 2.5 0 0 0-3.5-3.5l-.6.6M8 6a2.5 2.5 0 0 0-3.5 0l-2 2A2.5 2.5 0 0 0 6 11.5l.6-.6" />
			</svg>
			{linkLabel}
		</button>
	</div>
	<p class="note">The image is {CARD_WIDTH} × {CARD_HEIGHT}, the size X shows in full.{note ? ` ${note}` : ''}</p>
</div>

<style>
	/*
	 * Glass, as the search panel is (#248): it floats over the terminal and
	 * nothing is read through it. The raised surface at 78%, a 24px blur, an
	 * inner hairline and a soft shadow; where `backdrop-filter` is missing or
	 * transparency is reduced, plain `--raised`. Under the button, its right
	 * edge on the button's, 420px wide — a 392px preview inside 14px of
	 * padding. Nothing animates: it is there, or it is not.
	 */
	.panel {
		position: absolute;
		z-index: 30;
		top: calc(100% + 8px);
		right: 0;
		width: 420px;
		padding: 14px;
		border-radius: var(--r-share);
		background: var(--raised);
		box-shadow: var(--search-shadow);
		color: var(--ink-body);
		font-family: var(--font-ui);
		font-size: var(--text-ui);
		line-height: 1.35;
		text-align: left;
		cursor: auto;
	}

	@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
		@media not (prefers-reduced-transparency: reduce) {
			.panel {
				background: var(--search-fill);
				backdrop-filter: var(--search-blur);
				-webkit-backdrop-filter: var(--search-blur);
			}
		}
	}

	.panel:focus {
		outline: none;
	}

	.title {
		margin: 0 2px 10px;
		font-size: var(--text-control);
		font-weight: 600;
	}

	/* 16:9 at any width, because the card's own viewBox is; a hairline round it. */
	.preview {
		overflow: hidden;
		border-radius: var(--r-tile);
		box-shadow: 0 0 0 1px var(--ink-line);
		line-height: 0;
	}

	.preview :global(svg[data-share-card]) {
		display: block;
		width: 100%;
		height: auto;
	}

	.actions {
		display: flex;
		gap: 8px;
		margin-top: 12px;
	}

	.action {
		flex: 1 1 0;
		min-width: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 38px;
		padding: 0 10px;
		border-radius: var(--r-field);
		box-shadow: inset 0 0 0 1px var(--ink-line);
		font-size: var(--text-ui);
		font-weight: 500;
		white-space: nowrap;
	}

	.action:hover:not(:disabled) {
		background: var(--ink-hover);
	}

	.action.primary {
		background: var(--ink-body);
		color: var(--desk);
		box-shadow: none;
		font-weight: 600;
	}

	.action.primary:hover:not(:disabled) {
		background: var(--ink-value);
	}

	/* Disabled while the card is still loading, or for good where the
	   browser cannot write images — then the label is the reason. */
	.action.primary:disabled {
		background: var(--ink-hover);
		color: var(--ink-secondary);
		cursor: default;
	}

	.note {
		margin: 10px 2px 0;
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	/*
	 * On a phone the panel is a sheet across the screen above the tab bar,
	 * not a card hung off the button: 420px does not fit 390, and the
	 * preview is worth the width. The two labels share a line until a
	 * refusal's longer words need two.
	 */
	@media (max-width: 767px) {
		.panel {
			position: fixed;
			top: auto;
			left: var(--dock-inset);
			right: var(--dock-inset);
			bottom: var(--dock-clear);
			width: auto;
		}

		.actions {
			flex-wrap: wrap;
		}

		.action {
			flex-basis: 140px;
		}
	}
</style>
