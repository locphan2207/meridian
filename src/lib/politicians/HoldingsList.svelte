<script lang="ts">
	import type { ApiCongressHoldings } from '$lib/data/api';
	import { NOT_STATED, ownerLabel } from '$lib/domain/congress';
	import { assetName } from '$lib/domain/congressFeed';
	import { holdingsLine, valueLabel } from '$lib/domain/congressMember';

	interface Props {
		holdings: ApiCongressHoldings;
	}

	let { holdings }: Props = $props();

	const line = $derived(holdingsLine(holdings));
	const rows = $derived(
		(holdings.assets ?? []).map((a, i) => ({
			key: i,
			a,
			name: a.unread?.includes('asset') ? undefined : assetName(a.asset),
			owner: a.unread?.includes('owner') ? '—' : ownerLabel(a.owner),
			value: a.unread?.includes('value') ? '—' : valueLabel(a)
		}))
	);
	const electronic = $derived(holdings.state === 'read' || holdings.state === 'partial');
</script>

<!--
	The member's latest annual report, Schedule A, as filed: each asset, whose
	it is (a blank is "Not stated", never "Self"), and the value range ticked
	— Schedule A's thirteen steps, printed short, the label as filed in the
	title. A linked ticker opens the terminal; anything else is plain text.
	The line above says which report it is and that it is a year behind:
	later trades are never added to it, because a band plus a band is not a
	position. A paper report is a link, never transcribed.
-->
<div class="holdings">
	<p class="line">
		{line}
		<a href={holdings.url} target="_blank" rel="noopener"
			>{holdings.state === 'paper' ? 'Filed on paper — view PDF' : 'View the report (PDF)'} ↗</a
		>
	</p>

	{#if electronic}
		{#if holdings.state === 'partial' && holdings.rows}
			<p class="note">
				{holdings.rows.read} of {holdings.rows.expected} assets could be read — see the report for the rest.
			</p>
		{/if}

		{#if holdings.scheduleA === 'none-disclosed'}
			<p class="state">The report lists no assets: “None disclosed.”</p>
		{:else if holdings.scheduleA === 'not-found' || !rows.length}
			<p class="state">No Schedule A table could be found in the report — see the PDF.</p>
		{:else}
			<ul class="list">
				<li class="head" aria-hidden="true">
					<span>Asset</span><span>Owner</span><span class="num">Value, as filed</span>
				</li>
				{#each rows as r (r.key)}
					<li class="row">
						<span class="asset">
							{#if r.a.symbol}
								<a class="ticker" href="/terminal/{r.a.symbol}">{r.a.symbol}</a>
							{/if}
							<span class="name" class:plain={!r.a.symbol} title={r.a.asset}>{r.name ?? (r.a.symbol ? r.a.asset : '—')}</span>
							{#if r.a.account}<span class="account" title={r.a.account}>{r.a.account}</span>{/if}
						</span>
						<span class="owner" title={r.a.owner ? undefined : `${NOT_STATED}: the form makes the label optional`}
							>{r.owner}</span
						>
						<span class="value num" title={r.a.value || undefined}>{r.value}</span>
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</div>

<style>
	.holdings {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	p {
		margin: 0;
	}

	.line {
		font-size: var(--text-row);
		color: var(--ink-secondary);
		line-height: 1.5;
		padding: 0 12px;
	}

	.line a {
		color: var(--accent-text);
	}

	.note {
		font-size: var(--text-small);
		color: var(--ink-secondary);
		padding: 0 12px;
	}

	.state {
		margin: 6px 6px 0;
		padding: 18px;
		background: var(--raised);
		border-radius: var(--r-tile);
		font-family: var(--font-display);
		font-size: var(--text-hero-stat);
	}

	.list {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	/* The feed's row (#247): the ticker over a name on one line, the owner
	 * as plain small text — a blank is "Not stated", never "Self" — and the
	 * value as filed, in the mono. */
	.head,
	.row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 140px 150px;
		gap: 14px;
		align-items: center;
		padding: 0 12px;
	}

	.head {
		padding-bottom: 8px;
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.row {
		min-height: 52px;
		padding-top: 6px;
		padding-bottom: 6px;
		border-top: 1px solid var(--ink-line-faint);
		font-size: var(--text-row);
	}

	.row:hover {
		background: var(--surface-hover);
	}

	.num {
		text-align: right;
	}

	.asset {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.ticker {
		width: fit-content;
		font-weight: 600;
		line-height: 1.2;
		color: var(--accent-text);
		text-decoration: none;
	}

	.ticker:hover {
		text-decoration: underline;
	}

	.name,
	.account {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.name {
		margin-top: 2px;
		font-size: var(--text-caption);
		color: var(--ink-secondary);
	}

	.name.plain {
		margin-top: 0;
		font-size: var(--text-row);
		color: var(--ink-value);
	}

	.account {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.owner {
		font-size: var(--text-caption);
		color: var(--ink-label);
		white-space: nowrap;
	}

	.value {
		font-family: var(--font-num);
		color: var(--ink-value);
		white-space: nowrap;
	}

	/* A phone: two lines — the asset, then the owner and the value — and the
	 * ticker a thumb's 44px over neighbours that hold no control. */
	@media (max-width: 767px) {
		.head {
			display: none;
		}

		.row {
			grid-template-columns: minmax(0, 1fr) auto;
			grid-template-areas:
				'asset asset'
				'owner value';
			gap: 6px 10px;
			padding: 12px 8px;
		}

		.asset {
			grid-area: asset;
			flex-direction: row;
			flex-wrap: wrap;
			align-items: baseline;
			column-gap: 6px;
			font-size: var(--text-control);
		}

		.ticker {
			position: relative;
		}

		.ticker::after {
			content: '';
			position: absolute;
			left: 50%;
			top: -12px;
			bottom: -10px;
			width: max(100% + 12px, var(--target));
			transform: translateX(-50%);
		}

		.name,
		.name.plain {
			flex: 1 1 0;
			margin-top: 0;
			font-size: var(--text-control);
		}

		.account {
			flex: 1 0 100%;
		}

		.owner {
			grid-area: owner;
			font-size: var(--text-ui);
		}

		.value {
			grid-area: value;
			font-size: var(--text-ui);
		}

		.line,
		.note {
			padding: 0 8px;
		}

		.state {
			margin-left: 8px;
			margin-right: 8px;
		}
	}
</style>
