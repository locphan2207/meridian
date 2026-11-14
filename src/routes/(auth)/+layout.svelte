<script lang="ts">
	import type { Snippet } from 'svelte';
	import { SECTOR_COUNT } from '$lib/data/api';
	import { CHECK_COUNT } from '$lib/domain/checkNames';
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
	 * The sector count is read from the constant the map is drawn with. The
	 * listings figure was 250, the screener's old population; the screener now
	 * searches every common-stock listing, so the claim is "all" rather than a
	 * count that moves with every IPO and delisting. The check count was a literal 7
	 * after the board grew to eleven; it now counts the table the meter is labelled from
	 * (`CHECK_COUNT`), which a test pins to `checksFor`.
	 */
	const PROOF = [
		{ n: 'All', k: 'US common stocks' },
		{ n: String(SECTOR_COUNT), k: 'sectors' },
		{ n: String(CHECK_COUNT), k: 'checks per name' }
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
			<Logo size={22} wordmarkSize={17} />

			<div class="pitch">
				<h1>A terminal that tells you what it thinks.</h1>
				<p>
					Eleven checks per name, one sentence, and a market map that fits on a single screen.
					No dashboards to assemble.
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
		font-family: var(--font-num);
		font-size: calc(23px * var(--type-scale) + var(--type-lift));
		font-weight: 600;
	}

	.k {
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.08em;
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
