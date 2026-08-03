<script lang="ts">
	import { quoteView } from '$lib/domain/quote';

	let { symbol }: { symbol: string } = $props();

	const q = $derived(quoteView(symbol));
</script>

<header class="quote">
	<div class="ident">
		<div class="line">
			<span class="symbol">{q.symbol}</span>
			<span class="name">{q.name}</span>
			<span class="sector">{q.sector}</span>
		</div>

		<div class="price-line">
			<span class="last">{q.last}</span>
			<span class="change" data-dir={q.dir}>{q.change} ({q.changePct})</span>
			<span class="after-hours">After hours {q.afterHours}</span>
		</div>
	</div>

	<div class="strip">
		{#each q.strip as stat (stat.k)}
			<div class="stat">
				<span class="k">{stat.k}</span>
				<span class="v">{stat.v}</span>
			</div>
		{/each}
	</div>

	<div class="spacer"></div>

	<div class="actions">
		<button class="btn primary">Trade</button>
		<button class="btn">Alert</button>
	</div>
</header>

<style>
	.quote {
		flex: none;
		padding: 10px 14px 9px;
		border-bottom: 1px solid var(--ink-rule);
		display: flex;
		align-items: flex-end;
		gap: 22px;
	}

	.ident {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.line {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.symbol {
		font-family: var(--font-display);
		font-size: var(--text-symbol);
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.name {
		font-size: var(--text-ui);
		color: var(--ink-tertiary);
	}

	.sector {
		font-size: var(--text-label);
		letter-spacing: 0.06em;
		border: 1px solid var(--ink-border-soft);
		border-radius: var(--r-pill);
		padding: 1px 5px;
		color: rgb(var(--ink) / 0.6);
		white-space: nowrap;
	}

	.price-line {
		display: flex;
		align-items: baseline;
		gap: 9px;
	}

	.last {
		font-family: var(--font-display);
		font-size: var(--text-price);
		font-weight: 600;
		letter-spacing: -0.015em;
	}

	.change {
		font-size: var(--text-control);
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
	}

	.after-hours {
		font-size: 11px;
		color: rgb(var(--ink) / 0.4);
	}

	.strip {
		display: grid;
		grid-template-columns: repeat(4, auto);
		gap: 3px 22px;
		padding-bottom: 3px;
	}

	.stat {
		display: flex;
		gap: 6px;
		align-items: baseline;
	}

	.k {
		font-size: var(--text-micro);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: rgb(var(--ink) / 0.4);
	}

	.v {
		font-size: var(--text-row);
	}

	.spacer {
		flex: 1;
	}

	.actions {
		display: flex;
		gap: 6px;
		padding-bottom: 3px;
	}

	.btn {
		font-size: var(--text-ui);
		font-weight: 500;
		padding: 5px 12px;
		border-radius: var(--r-control);
		border: 1px solid var(--ink-border-soft);
		white-space: nowrap;
		transition: background var(--dur-hover) var(--ease);
	}

	.btn:hover {
		background: rgb(var(--ink) / 0.11);
	}

	.btn.primary {
		border-color: var(--accent);
		color: var(--accent);
	}

	.btn.primary:hover {
		background: var(--accent-selected);
	}

	/* 1280–1599: the stat strip folds to two rows of four. */
	@media (max-width: 1599px) {
		.strip {
			grid-template-columns: repeat(4, auto);
			gap: 2px 14px;
		}
	}

	/* Below 768 only the quote itself survives; stats live in the drawer. */
	@media (max-width: 767px) {
		.quote {
			flex-wrap: wrap;
			gap: 10px;
		}

		.strip,
		.actions {
			display: none;
		}
	}
</style>
