<script lang="ts">
	import type { Snippet } from 'svelte';
	import { SECTOR_COUNT, UNIVERSE_SIZE } from '$lib/data/api';
	import Logo from '$lib/ui/Logo.svelte';

	let { children }: { children: Snippet } = $props();

	/*
	 * The first screen a reader sees, and every figure on it was wrong.
	 *
	 * These were hand-typed as 60 and 9 back when the app ran on a thirteen-name
	 * fixture and a shorter universe. Nothing referenced them, so they survived
	 * the migration to live sources unnoticed while the universe grew to 250
	 * names across the eleven GICS sectors — a claim understating the product by
	 * a factor of four, on the one page whose whole job is to be believed.
	 *
	 * Read from the same constants the server slices the universe with, so the
	 * next change to that number carries this copy with it rather than leaving
	 * it to be caught by eye. The check count stays a literal: it is the shape of
	 * the board itself — seven checks, named one by one in `domain/checks.ts` —
	 * rather than a limit anything is configured with.
	 */
	const PROOF = [
		{ n: String(UNIVERSE_SIZE), k: 'large caps' },
		{ n: String(SECTOR_COUNT), k: 'sectors' },
		{ n: '7', k: 'checks per name' }
	];
</script>

<!--
	The (auth) group has completely different chrome from (app): a 1120×700
	card with no frame, no top bar and no watchlist. That's exactly what route
	groups are for — same URL space, different shell.
-->
<div class="desk">
	<div class="card">
		<section class="editorial">
			<!-- The one place the mark draws itself: this is where it is being
			     introduced, and it is the only screen in the product a reader
			     arrives at before they have seen anything else. -->
			<Logo size={22} wordmarkSize={17} animate />

			<div class="pitch">
				<h1>A terminal that tells you what it thinks.</h1>
				<p>
					Seven checks per name, one sentence, and a market map that fits on a single screen. No
					dashboards to assemble.
				</p>
			</div>

			<div class="proof">
				{#each PROOF as stat (stat.k)}
					<div class="stat">
						<span class="n">{stat.n}</span>
						<span class="k">{stat.k}</span>
					</div>
				{/each}
			</div>
		</section>

		<section class="form">
			{@render children()}
		</section>
	</div>
</div>

<style>
	.desk {
		min-height: 100dvh;
		background: var(--desk);
		display: grid;
		place-items: center;
		padding: 24px;
	}

	.card {
		width: min(1120px, 100%);
		min-height: min(700px, calc(100dvh - 48px));
		background: var(--panel);
		border-radius: var(--r-frame);
		box-shadow: var(--frame-shadow);
		overflow: hidden;
		display: grid;
		grid-template-columns: 1fr 1fr;
	}

	.editorial {
		padding: 38px 40px;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		gap: 32px;
		background: linear-gradient(
			160deg,
			rgb(var(--accent-rgb) / 0.1),
			rgb(var(--accent-rgb) / 0.01) 48%,
			rgb(var(--accent-rgb) / 0)
		);
	}

	.pitch {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-auth-headline);
		font-weight: 400;
		line-height: 1.1;
		letter-spacing: -0.015em;
		text-wrap: pretty;
	}

	.pitch p {
		margin: 0;
		font-size: var(--text-body);
		line-height: 1.5;
		color: rgb(var(--ink) / 0.6);
		max-width: 400px;
		text-wrap: pretty;
	}

	.proof {
		display: flex;
		gap: 36px;
	}

	.stat {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.n {
		font-size: 22px;
		font-weight: 600;
	}

	.k {
		font-size: var(--text-label);
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.form {
		padding: 38px 44px;
		display: flex;
		flex-direction: column;
		justify-content: center;
		border-left: 1px solid var(--ink-rule-soft);
	}

	/* Single column below 768: the editorial panel is decoration, not content. */
	@media (max-width: 767px) {
		.card {
			grid-template-columns: 1fr;
		}

		.editorial {
			display: none;
		}

		.form {
			border-left: none;
			padding: 32px 24px;
		}
	}
</style>
