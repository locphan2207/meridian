<script lang="ts">
	/**
	 * The brand images, for `npm run brand:images` (#424).
	 *
	 * `og` is the card a link to Meridian unfurls with, 1200 × 630: the mark,
	 * the wordmark and the sign-in page's line on `--desk`, with the mark's
	 * circle and meridian at the corner as the sign-in panel draws them. The
	 * brand only — no figure, no name, nothing that would be stale in a
	 * crawler's cache.
	 *
	 * `icon` is the favicon's tile (`static/favicon.svg`, its geometry
	 * copied) filling the viewport edge to edge, because iOS and Android cut
	 * their own corners; the script photographs it at 180, 192 and 512.
	 *
	 * The canvas is a fixed picture, so its geometry is in pixels; its colours
	 * and faces are the tokens.
	 */
	import { OG_IMAGE } from '$lib/domain/pageHead';
	import Logo from '$lib/ui/Logo.svelte';

	let { data } = $props();
</script>

<svelte:head>
	<title>Brand image · {data.image}</title>
</svelte:head>

{#if data.image === 'og'}
	<div class="card" data-brand-image="og" style:width="{OG_IMAGE.width}px" style:height="{OG_IMAGE.height}px">
		<svg class="orbit" aria-hidden="true" width="760" height="760" viewBox="0 0 760 760" fill="none">
			<circle cx="380" cy="380" r="379" />
			<path d="M0 380h760" />
		</svg>
		<Logo size={56} wordmarkSize={34} />
		<h1>A terminal that tells you what it thinks.</h1>
		<p class="site">meridianstock.app</p>
	</div>
{:else}
	<svg class="icon" data-brand-image="icon" viewBox="0 0 32 32" aria-label="Meridian">
		<rect width="32" height="32" />
		<circle cx="16" cy="16" r="10.5" fill="none" stroke-width="3" />
		<rect class="bar" x="7" y="14.5" width="18" height="3" />
	</svg>
{/if}

<style>
	:global(html),
	:global(body) {
		margin: 0;
		background: var(--desk);
		overflow: hidden;
	}

	.card {
		position: relative;
		overflow: clip;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		padding: 72px 80px 64px;
		background: var(--desk);
		color: var(--ink-body);
	}

	.orbit {
		position: absolute;
		right: -230px;
		top: -260px;
	}

	.orbit circle,
	.orbit path {
		stroke: var(--ink-rule-soft);
		stroke-width: 1.5;
	}

	h1 {
		position: relative;
		margin: auto 0 0;
		max-width: 900px;
		font-family: var(--font-display);
		font-size: 88px;
		font-weight: 400;
		line-height: 1.05;
		letter-spacing: -0.015em;
		text-wrap: balance;
	}

	.site {
		position: relative;
		margin: 28px 0 0;
		font-family: var(--font-ui);
		font-size: 22px;
		letter-spacing: 0.04em;
		color: var(--ink-caption);
	}

	.icon {
		display: block;
		width: 100vw;
		height: 100vh;
	}

	.icon > rect:first-child {
		fill: var(--panel);
	}

	.icon circle {
		stroke: var(--accent);
	}

	.icon .bar {
		fill: var(--accent);
	}
</style>
