<script lang="ts">
	/**
	 * "Side by side" (#363, canvas screen 1): what each plan holds, the Free
	 * column naming the slice each lock shows (`domain/previews.ts`). Three
	 * columns never fit a phone with room to read, so the table scrolls inside
	 * its own box there — `data-sideways`, the deliberate kind — and nothing
	 * else on the page does.
	 */
	const ROWS: { feature: string; free: string; plus: string; muted?: boolean; num?: boolean }[] = [
		{ feature: 'Quotes, chart, Signal Read', free: 'Yes', plus: 'Yes' },
		{ feature: 'Market map, replay, screener', free: 'Yes', plus: 'Yes' },
		{ feature: 'Option chain, news, chatter history', free: 'Yes', plus: 'Yes' },
		{ feature: 'Earnings tab', free: 'Newest print', plus: 'Yes', muted: true },
		{ feature: 'Ownership tab', free: 'Top 5 holders', plus: 'Yes', muted: true },
		{ feature: 'Macro', free: 'Next decision', plus: 'Yes', muted: true },
		{ feature: 'Congress — feed and member pages', free: '3 newest filings', plus: 'Yes', muted: true },
		{ feature: 'Notes', free: '—', plus: 'Up to 100 a name', muted: true },
		{ feature: 'Watchlists', free: '2', plus: '10', num: true }
	];
</script>

<section class="side" aria-labelledby="plans-side">
	<h2 id="plans-side" class="title">Side by side</h2>
	<div class="scroll" data-sideways>
		<table>
			<thead>
				<tr>
					<th scope="col">Feature</th>
					<th scope="col" class="col">Free</th>
					<th scope="col" class="col plus">Plus</th>
				</tr>
			</thead>
			<tbody>
				{#each ROWS as row (row.feature)}
					<tr>
						<th scope="row">{row.feature}</th>
						<td class:muted={row.muted} class:num={row.num}>{row.free}</td>
						<td class:num={row.num}>{row.plus}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>

<style>
	.side {
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-width: 0;
	}

	.title {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-page-title);
		font-weight: 400;
	}

	.scroll {
		overflow-x: auto;
		min-width: 0;
	}

	table {
		width: 100%;
		min-width: 560px;
		border-collapse: collapse;
		font-size: var(--text-row);
	}

	thead th {
		padding: 10px 12px 10px 0;
		text-align: left;
		font-size: var(--text-label);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	thead th.col {
		width: 160px;
	}

	thead th.plus {
		width: 140px;
		color: var(--accent-text);
	}

	tbody tr {
		border-top: 1px solid var(--ink-rule-soft);
	}

	tbody tr:last-child {
		border-bottom: 1px solid var(--ink-rule-soft);
	}

	tbody th,
	td {
		padding: 12px 12px 12px 0;
		text-align: left;
		font-weight: 400;
		color: var(--ink-body);
	}

	td.muted {
		color: var(--ink-secondary);
	}

	td.num {
		font-family: var(--font-num);
	}
</style>
