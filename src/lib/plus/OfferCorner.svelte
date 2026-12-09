<script lang="ts">
	/**
	 * The launch offer's corner card (#366; canvas screen 11, `PromoCorner`).
	 *
	 * Bottom-right, non-modal: no dimming, no focus trap, no animation — it is
	 * simply there. Drawn from `offer.corner` (`cornerCardDue` in
	 * `domain/offer.ts`): signed out, while `terms.offer` runs, after the
	 * visitor opens a second stock in this browser, never as a page loads and
	 * never while a lock card is on screen. Once per browser; closing it is
	 * remembered, and so is a sign-up (`state/auth`).
	 *
	 * Mounted once in the app layout, which also tells `offer` each stock the
	 * terminal opens.
	 */
	import X from 'phosphor-svelte/lib/X';
	import { page } from '$app/state';
	import { trialHref } from '$lib/domain/plusLock';
	import { returnFrom } from '$lib/domain/upgrade';
	import { offer } from '$lib/state/offer.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { terminal } from '$lib/state/terminal.svelte';

	const href = $derived(trialHref(returnFrom(page.url.pathname, selection.symbol, terminal.tab)));

	// Job 1: the first time the card is drawn is written to the browser, so
	// it is shown once per browser.
	$effect(() => {
		if (offer.corner) offer.markShown();
	});
</script>

{#if offer.corner}
	<section class="corner" aria-labelledby="offer-corner-h">
		<div class="head">
			<div class="words">
				<span class="eyebrow">Launch offer</span>
				<h2 id="offer-corner-h">3 months of Plus, free with an account</h2>
			</div>
			<button type="button" class="close" aria-label="Dismiss the offer" onclick={() => offer.dismissCorner()}>
				<X size="14" aria-hidden="true" />
			</button>
		</div>
		<p class="line">Earnings, Ownership, Macro, Congress, Notes and ten watchlists. No card — it ends by itself.</p>
		<a class="create" {href}>Create account</a>
	</section>
{/if}

<style>
	.corner {
		position: fixed;
		right: 24px;
		bottom: 24px;
		z-index: 20;
		width: 360px;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 20px;
		border-radius: var(--r-glass);
		background: var(--overlay);
		box-shadow: var(--overlay-shadow);
		color: var(--ink-body);
	}

	/* The phone: the frame's gutter either side, above the tab bar. */
	@media (max-width: 767px) {
		.corner {
			left: 16px;
			right: 16px;
			bottom: calc(var(--dock-clear) + 12px);
			width: auto;
		}
	}

	.head {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 12px;
	}

	.words {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.eyebrow {
		color: var(--accent-text);
		font-size: var(--text-label);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-read-earnings);
		font-weight: 400;
		line-height: 1.2;
		text-wrap: balance;
	}

	.close {
		flex: none;
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		margin: -10px -10px 0 0;
		padding: 0;
		border: 0;
		border-radius: var(--r-control);
		background: transparent;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.close:hover {
		background: var(--surface-hover);
		color: var(--ink-body);
	}

	.close:focus-visible,
	.create:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.line {
		margin: 0;
		font-size: var(--text-control);
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	.create {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		border-radius: var(--r-control);
		background: var(--accent);
		color: var(--desk);
		font-size: var(--text-control);
		font-weight: 600;
		text-decoration: none;
		transition: background var(--dur-hover) var(--ease);
	}

	.create:hover {
		background: var(--accent-text);
	}
</style>
