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
								<a class="name linked" href="/terminal/{r.a.symbol}"
									><span class="ticker">{r.a.symbol}</span> {r.name ?? r.a.asset}</a
								>
							{:else}
								<span class="name">{r.name ?? '—'}</span>
							{/if}
							{#if r.a.account}<span class="account">{r.a.account}</span>{/if}
						</span>
						<span class="owner" class:unstated={!r.a.owner} title={r.a.owner ? undefined : `${NOT_STATED}: the form makes the label optional`}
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
		color: var(--ink-tertiary);
		line-height: 1.5;
		padding: 0 8px;
	}

	.line a,
	.linked:hover .ticker {
		color: var(--accent-text);
	}

	.note {
		font-size: var(--text-small);
		color: var(--ink-secondary);
		padding: 0 8px;
	}

	.state {
		margin-top: 6px;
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

	.head,
	.row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto 120px;
		gap: 16px;
		align-items: center;
		padding: 9px 8px;
		border-bottom: 1px solid var(--ink-rule-faint);
	}

	.head {
		padding-top: 6px;
		font-size: var(--text-caption);
		color: var(--ink-label);
		border-bottom-color: var(--ink-rule);
	}

	.row:hover {
		background: var(--accent-hover);
	}

	.num {
		font-family: var(--font-num);
		text-align: right;
	}

	.asset {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}

	.name {
		font-size: var(--text-ui);
		color: var(--ink-body);
		overflow-wrap: anywhere;
		text-decoration: none;
	}

	.ticker {
		font-weight: 600;
		letter-spacing: 0.02em;
		margin-right: 4px;
	}

	.account {
		font-size: var(--text-caption);
		color: var(--ink-tertiary);
		overflow-wrap: anywhere;
	}

	.owner {
		font-family: var(--font-num);
		font-size: var(--text-tag);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		padding: 2px 6px;
		border-radius: var(--r-pill);
		background: var(--ink-hover);
		color: var(--ink-secondary);
		white-space: nowrap;
		justify-self: start;
	}

	.owner.unstated {
		background: none;
		border: 1px dashed var(--ink-border-soft);
		color: var(--ink-tertiary);
	}

	.value {
		font-family: var(--font-num);
		font-size: var(--text-figure);
		color: var(--ink-value);
		white-space: nowrap;
	}

	/* A phone: the value column narrows to its content and the gaps tighten. */
	@media (max-width: 767px) {
		.head,
		.row {
			grid-template-columns: minmax(0, 1fr) auto auto;
			gap: 10px;
			padding-left: 16px;
			padding-right: 16px;
		}

		.line,
		.note {
			padding: 0 16px;
		}

		.state {
			margin-left: 16px;
			margin-right: 16px;
		}
	}
</style>
