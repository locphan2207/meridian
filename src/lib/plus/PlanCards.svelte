<script lang="ts">
	/**
	 * The plans page's two cards (#363, canvas screen 1): Free, and Plus
	 * outlined in the accent. Every figure is Stripe's, through
	 * `ApiPlusTerms.prices`; with none the figure is left out, never guessed.
	 * Which button each card carries is `planCtas` in `domain/plusPlans.ts` —
	 * the card takes it, never the session.
	 */
	import Check from 'phosphor-svelte/lib/Check';
	import Lock from 'phosphor-svelte/lib/Lock';
	import type { ApiPlusTerms } from '$lib/data/api';
	import { PER, priceNote, type CardAction, type Period, type PlanCtas } from '$lib/domain/plusPlans';
	import { formatPrice } from '$lib/domain/upgrade';

	interface Props {
		prices: ApiPlusTerms['prices'];
		period: Period;
		/** The buttons for this reader; absent while the session is still unknown. */
		ctas?: PlanCtas;
		/** The upgrade sheet, for a `sheet` button. */
		onsheet: () => void;
	}

	let { prices, period, ctas, onsheet }: Props = $props();

	const free = $derived(prices ? formatPrice({ amount: 0, currency: prices.month.currency }) : undefined);
	const figure = $derived(prices ? formatPrice(prices[period]) : undefined);
	const note = $derived(priceNote(period, prices));

	const FREE_ITEMS = [
		'Live quotes, the chart from 1D to 5Y',
		'Signal Read — eleven checks, one sentence',
		'The market map and its replay',
		'The screener over every listing',
		'Option chain, news, chatter, fear & greed',
		'Two watchlists of up to 50 names'
	];

	const PLUS_ITEMS: { name: string; line: string }[] = [
		{ name: 'Earnings', line: 'How the tape took each print, and the filed income statement as a flow' },
		{ name: 'Ownership', line: "The 13F register and insiders' Form 4s, plan sales told from decisions" },
		{ name: 'Macro', line: "The Fed's schedule, the target range, the release calendar, the curve" },
		{ name: 'Congress', line: 'Every House trade as filed, member pages, their latest holdings' },
		{ name: 'Notes', line: 'A private timeline on every name, up to 100 notes each' },
		{ name: 'Ten watchlists', line: 'Up from two, each up to 50 names' }
	];
</script>

{#snippet button(a: CardAction, kind: 'primary' | 'secondary')}
	{#if a.kind === 'link'}
		<a class="btn {kind}" href={a.href}>{a.label}</a>
	{:else if a.kind === 'sheet'}
		<button type="button" class="btn {kind}" onclick={onsheet}>{a.label}</button>
	{:else}
		<span class="btn {kind} current">{a.label}</span>
	{/if}
{/snippet}

<section class="cards" aria-label="Plans">
	<article class="card" aria-labelledby="plan-free">
		<div class="head">
			<h2 id="plan-free" class="name">Free</h2>
			{#if free}
				<div class="figure"><span class="amount">{free}</span><span class="per">forever</span></div>
			{/if}
			<p class="note">Everything Meridian does today, except the six Plus features.</p>
		</div>
		<ul class="items">
			{#each FREE_ITEMS as item (item)}
				<li><span class="tick"><Check size="1em" weight="bold" aria-hidden="true" /></span>{item}</li>
			{/each}
		</ul>
		{#if ctas?.free}
			<div class="act">{@render button(ctas.free, 'secondary')}</div>
		{/if}
	</article>

	<article class="card plus" aria-labelledby="plan-plus">
		<div class="head">
			<h2 id="plan-plus" class="name">
				Plus{#if ctas?.plusCurrent}<span class="badge">Your current plan</span>{/if}
			</h2>
			{#if figure}
				<div class="figure">
					<span class="amount">{figure}</span>
					<span class="per">{PER[period]}</span>
				</div>
			{/if}
			<p class="note">{note}</p>
			{#if ctas?.offer}
				<p class="offer"><b>{ctas.offer.lead}</b> <span>{ctas.offer.text}</span></p>
			{/if}
		</div>
		<ul class="items features">
			{#each PLUS_ITEMS as item (item.name)}
				<li>
					<span class="tick"><Check size="1em" weight="bold" aria-hidden="true" /></span>
					<span><b>{item.name}</b><br /><span class="line">{item.line}</span></span>
				</li>
			{/each}
		</ul>
		{#if ctas}
			<div class="act">
				{@render button(ctas.plus, 'primary')}
				{#if ctas.foot}
					<p class="foot"><Lock size="1em" aria-hidden="true" />{ctas.foot}</p>
				{/if}
			</div>
		{/if}
	</article>
</section>

<style>
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
		gap: 16px;
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: 20px;
		padding: 28px;
		border-radius: var(--r-tile);
		background: var(--panel-chrome);
		box-shadow: inset 0 0 0 1px var(--seam);
		min-width: 0;
	}

	.card.plus {
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--plus-chip-edge);
	}

	.head {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.name {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 10px;
		margin: 0;
		font-family: var(--font-num);
		font-size: var(--text-label);
		font-weight: 600;
		color: var(--ink-secondary);
	}

	.badge {
		padding: 2px 6px;
		border-radius: var(--r-tag);
		background: var(--accent-chip);
		box-shadow: inset 0 0 0 1px var(--showcase-chip-edge);
		color: var(--ink-secondary);
		font-family: var(--font-num);
		font-size: var(--text-tag);
	}

	.figure {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 8px;
	}

	.amount {
		font-family: var(--font-num);
		font-size: var(--text-price);
		line-height: 1.1;
		color: var(--ink-body);
	}

	.per {
		color: var(--ink-label);
		font-size: var(--text-control);
	}

	.note {
		margin: 0;
		font-size: var(--text-control);
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	.offer {
		margin: 6px 0 0;
		padding: 10px 12px;
		border-radius: var(--r-control);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--plus-chip-edge);
		font-size: var(--text-control);
		line-height: 1.5;
		color: var(--ink-body);
	}

	.offer b {
		font-weight: 600;
	}

	.offer span {
		color: var(--ink-secondary);
	}

	.items {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin: 0;
		padding: 0;
		list-style: none;
		font-size: var(--text-control);
		line-height: 1.4;
		color: var(--ink-body);
	}

	.items.features {
		gap: 14px;
	}

	.items li {
		display: flex;
		gap: 10px;
	}

	.items b {
		font-weight: 600;
	}

	.tick {
		flex: none;
		display: inline-flex;
		margin-top: 2px;
		color: var(--ink-mark);
	}

	.line {
		color: var(--ink-tertiary);
	}

	.act {
		margin-top: auto;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.btn {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		padding: 0 18px;
		border-radius: var(--r-control);
		font-size: var(--text-control);
		font-weight: 500;
		text-align: center;
		text-decoration: none;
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

	.btn.secondary {
		color: var(--ink-body);
		box-shadow: inset 0 0 0 1px var(--ink-line-strong);
	}

	a.btn.secondary:hover {
		background: var(--surface-hover);
		box-shadow: inset 0 0 0 1px var(--ink-secondary);
	}

	/* The plan the reader is on: a box with nothing to press. */
	.btn.current {
		color: var(--ink-secondary);
		box-shadow: inset 0 0 0 1px var(--ink-line);
	}

	.btn:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.foot {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		margin: 0;
		font-size: var(--text-caption);
		color: var(--ink-label);
		text-align: center;
	}

	@media (max-width: 767px) {
		.card {
			padding: 20px;
		}
	}
</style>
