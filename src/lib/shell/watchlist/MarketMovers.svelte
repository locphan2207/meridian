<script lang="ts">
	import { movers } from '$lib/data/mock/db';
	import { pct } from '$lib/domain/format';

	const { gainers, losers } = movers(5);
</script>

<div class="movers">
	<div class="section-label heading">Market movers</div>

	<div class="cols">
		<div class="col">
			<span class="col-label" data-dir="up">GAINERS</span>
			{#each gainers as quote (quote.symbol)}
				<div class="line">
					<span>{quote.symbol}</span>
					<span data-dir="up">{pct(quote.pct)}</span>
				</div>
			{/each}
		</div>

		<div class="col">
			<span class="col-label" data-dir="down">LOSERS</span>
			{#each losers as quote (quote.symbol)}
				<div class="line">
					<span>{quote.symbol}</span>
					<span data-dir="down">{pct(quote.pct)}</span>
				</div>
			{/each}
		</div>
	</div>
</div>

<style>
	.movers {
		flex: none;
		border-top: 1px solid var(--ink-rule);
	}

	.heading {
		padding: 7px 10px 4px;
	}

	.cols {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0 8px;
		padding: 0 10px 9px;
	}

	.col {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.col-label {
		font-size: var(--text-micro);
		letter-spacing: 0.06em;
	}

	.line {
		display: flex;
		justify-content: space-between;
		font-size: 11px;
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
	}
</style>
