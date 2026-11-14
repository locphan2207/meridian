<script lang="ts">
	import type { ApiCongressMember, ApiCongressTrade } from '$lib/data/api';
	import { FILING_LIMIT_DAYS, NOT_STATED, filedAfter, ownerLabel } from '$lib/domain/congress';
	import {
		amountLabel,
		assetName,
		filedSeatLabel,
		kindLabel,
		seatLabel
	} from '$lib/domain/congressFeed';
	import { monthDay } from '$lib/domain/format';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import AmountBar from './AmountBar.svelte';
	import MemberMark from './MemberMark.svelte';

	interface Props {
		trades: ApiCongressTrade[];
		members: Record<string, ApiCongressMember>;
		pending: boolean;
		/** False on a member's own page, where every row is theirs and the column would repeat them. */
		showMember?: boolean;
	}

	let { trades, members, pending, showMember = true }: Props = $props();

	const CHAMBER = { house: 'House', senate: 'Senate' } as const;

	/** Everything a row draws, derived once per trade so the markup only reads. */
	const rows = $derived(
		trades.map((t) => {
			const m = t.member ? members[t.member] : undefined;
			const name = m?.name ?? t.filer;
			const seat = m ? seatLabel(m.state, m.district) : filedSeatLabel(t.seat);
			const days = t.traded ? filedAfter(t.traded, t.filed) : undefined;
			return {
				t,
				name,
				party: m?.party,
				seat: [CHAMBER[t.chamber], seat].filter(Boolean).join(' · '),
				// A matched member has a page; a filer on no current list does not.
				href: t.member ? `/politicians/${t.member}` : undefined,
				asset: t.unread?.includes('asset') ? undefined : assetName(t.asset),
				option: t.assetType === 'OP',
				traded: t.traded ? monthDay(t.traded) : undefined,
				days,
				late: days !== undefined && days > FILING_LIMIT_DAYS,
				owner: ownerLabel(t.owner),
				amount: t.unread?.includes('amount') ? undefined : amountLabel(t)
			};
		})
	);

	const skeletons = [0, 1, 2, 3, 4, 5, 6, 7];
</script>

<!--
	The feed's table: one row per trade as filed, newest filing first.

	At desk width it is the design board's six columns. Below 768 each row
	takes the phone board's two lines (design/README.md, "What a dense row does
	when it runs out of width", answer 2: every column is load-bearing and the
	row is a record) — the security, the trade and the amount, then the member,
	the trade date and the delay. The header row goes, because the second line
	reads as prose; the member's mark and the amount bar are what give way.
-->
<table class="trades" data-member={showMember ? undefined : 'hidden'}>
	<thead>
		<tr>
			{#if showMember}<th scope="col">Member</th>{/if}
			<th scope="col">Security</th>
			<th scope="col">Traded</th>
			<th scope="col" class="num" title="Days from the trade to its filing. The STOCK Act allows {FILING_LIMIT_DAYS}.">
				Filed after
			</th>
			<th
				scope="col"
				title="Buy, sell, partial sale or exchange, and whose asset it was. The form makes the owner optional, so a blank is “{NOT_STATED}”, never “Self”."
			>
				Trade
			</th>
			<th scope="col" class="num" title="The range the filer ticked. The law asks for a range, never the amount.">
				Amount, as filed
			</th>
		</tr>
	</thead>
	<tbody>
		{#if pending}
			{#each skeletons as i (i)}
				<tr class="skeleton-row" aria-hidden="true">
					{#if showMember}<td class="member"><Skeleton width="150px" height="12px" /></td>{/if}
					<td class="security"><Skeleton width="120px" height="12px" /></td>
					<td class="traded"><Skeleton width="44px" height="12px" /></td>
					<td class="filed num"><Skeleton width="30px" height="12px" /></td>
					<td class="trade"><Skeleton width="80px" height="12px" /></td>
					<td class="amount num"><Skeleton width="110px" height="12px" /></td>
				</tr>
			{/each}
		{:else}
			{#each rows as r (r.t.id)}
				<tr>
					{#if showMember}
					<td class="member">
						{#snippet who()}
							<MemberMark name={r.name} id={r.t.member} />
							<span class="who">
								<span class="name">{r.name}</span>
								<span class="seat">
									{#if r.party}<span class="party" title="Party, as the Clerk lists it">{r.party}</span>{/if}<span
										class="seat-text">{r.seat}</span
									>
								</span>
							</span>
						{/snippet}
						{#if r.href}
							<a class="person" href={r.href}>{@render who()}</a>
						{:else}
							<span class="person" title="Not on the House’s current list: shown as filed">{@render who()}</span>
						{/if}
					</td>
					{/if}

					<td class="security">
						{#if r.t.symbol}
							<a class="asset" href="/terminal/{r.t.symbol}">
								<span class="ticker">{r.t.symbol}</span>
								<span class="asset-name">{r.asset ?? r.t.asset}</span>
							</a>
						{:else if r.asset}
							<span class="asset">
								<span class="asset-name plain">{r.asset}</span>
							</span>
						{:else}
							<span class="asset"><span class="asset-name plain">—</span></span>
						{/if}
						{#if r.option && r.t.description}
							<span class="detail">Option · {r.t.description}</span>
						{/if}
					</td>

					<td class="traded">{r.traded ?? '—'}</td>

					<td class="filed num">
						<a href={r.t.url} target="_blank" rel="noopener" title="Filed {monthDay(r.t.filed)} — open the filing (PDF)">
							{#if r.days === undefined}
								—
							{:else}
								<span class="phone-only">filed&nbsp;</span><span class:late={r.late}>{r.days}<span class="unit">&nbsp;d</span></span>{#if r.late}<span class="late-word"> late</span>{/if}
							{/if}
						</a>
					</td>

					<td class="trade">
						<span class="side">{kindLabel(r.t.kind)}</span>
						<span class="owner" class:unstated={!r.t.owner}>{r.owner}</span>
						{#if r.t.amendment}
							<span
								class="amended"
								title={r.t.amendment === 'matched'
									? 'From an amending filing; it replaces the row it amends'
									: 'From an amending filing that matched no single earlier row, so it stands on its own'}
								>Amended</span
							>
						{/if}
					</td>

					<td class="amount num">
						<span class="figure" title={r.t.amount}>{r.amount ?? '—'}</span>
						<span class="band"><AmountBar band={r.t.band} kind={r.t.kind} /></span>
					</td>
				</tr>
			{/each}
		{/if}
	</tbody>
</table>

<style>
	.trades {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--text-row);
	}

	th {
		font-weight: 500;
		font-size: var(--text-caption);
		color: var(--ink-label);
		text-align: left;
		padding: 10px 8px;
		border-bottom: 1px solid var(--ink-rule);
		white-space: nowrap;
	}

	td {
		padding: 9px 8px;
		border-bottom: 1px solid var(--ink-rule-faint);
		vertical-align: middle;
	}

	tbody tr:not(.skeleton-row):hover {
		background: var(--accent-hover);
	}

	.num {
		font-family: var(--font-num);
		text-align: right;
	}

	a {
		color: inherit;
		text-decoration: none;
	}

	/* ---- Member ---- */

	.person {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}

	a.person:hover .name {
		color: var(--accent-text);
	}


	.who {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.name {
		font-size: var(--text-ui);
		font-weight: 500;
		color: var(--ink-body);
	}

	.seat {
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-label);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		white-space: nowrap;
	}

	/* Plain, never coloured: the design settled on no party colours. */
	.party {
		display: inline-block;
		min-width: 13px;
		margin-right: 5px;
		padding: 0 2px;
		text-align: center;
		border: 1px solid var(--ink-border);
		border-radius: var(--r-pill);
		font-size: var(--text-tag);
		color: var(--ink-secondary);
	}

	/* ---- Security ---- */

	.asset {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}

	.ticker {
		font-size: var(--text-figure);
		font-weight: 600;
		letter-spacing: 0.02em;
		color: var(--ink-body);
	}

	a.asset:hover .ticker {
		color: var(--accent-text);
	}

	.asset-name {
		font-size: var(--text-caption);
		color: var(--ink-tertiary);
	}

	.asset-name.plain {
		font-size: var(--text-row);
		color: var(--ink-value);
	}

	.detail {
		display: block;
		margin-top: 2px;
		font-size: var(--text-label);
		color: var(--ink-caption);
	}

	/* ---- Dates ---- */

	.traded,
	.filed {
		color: var(--ink-value);
		white-space: nowrap;
	}

	.filed a:hover {
		color: var(--accent-text);
	}

	.unit,
	.late-word {
		color: var(--ink-caption);
	}

	/* Late carries a ring and the word, never only a colour. */
	.late {
		padding: 0 4px;
		border: 1px solid var(--ink-border);
		border-radius: var(--r-round);
	}

	/* ---- Trade ---- */

	/* The trade, its owner and an amendment mark each hold together, and the
	 * cell breaks between them when the column is tight — from 768 to 1279,
	 * with a long asset beside it, it is. */
	.side,
	.owner,
	.amended,
	.figure,
	.band {
		white-space: nowrap;
	}

	.side {
		font-size: var(--text-figure);
		margin-right: 6px;
	}

	.owner,
	.amended {
		font-family: var(--font-num);
		display: inline-block;
		font-size: var(--text-tag);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		padding: 2px 6px;
		border-radius: var(--r-pill);
		background: var(--ink-hover);
		color: var(--ink-secondary);
	}

	.owner.unstated {
		background: none;
		border: 1px dashed var(--ink-border-soft);
		color: var(--ink-tertiary);
	}

	.amended {
		margin-left: 4px;
		background: none;
		border: 1px solid var(--ink-border-soft);
	}

	/* ---- Amount ---- */

	.traded {
		font-family: var(--font-num);
	}

	.figure {
		font-family: var(--font-num);
		font-size: var(--text-figure);
		color: var(--ink-value);
	}

	.phone-only {
		display: none;
	}

	.band {
		display: inline-flex;
		margin-left: 10px;
		vertical-align: middle;
	}

	/*
	 * Below 768: two lines per trade, the phone board's.
	 *
	 *   SECURITY ··········· TRADE · OWNER   AMOUNT
	 *   [R] MEMBER · SEAT ·········· TRADED · FILED
	 *
	 * The table's own boxes become a grid; the header row is hidden, because
	 * the second line reads as a sentence rather than under a column.
	 */
	@media (max-width: 767px) {
		thead {
			display: none;
		}

		.trades,
		tbody {
			display: block;
		}

		/* The feed's .feed and the member page's wrapper give the table no side
		 * padding on a phone, so the row carries the gutter itself. */
		tr {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto auto;
			grid-template-areas:
				'security trade amount'
				'member traded filed';
			column-gap: 10px;
			row-gap: 5px;
			padding: 11px 16px;
			border-bottom: 1px solid var(--ink-rule-faint);
		}

		/* A member's own page: no member line, so the dates sit under the trade. */
		.trades[data-member='hidden'] tr {
			grid-template-areas:
				'security trade amount'
				'. traded filed';
		}

		td {
			padding: 0;
			border: 0;
			min-width: 0;
		}

		.member {
			grid-area: member;
		}

		.security {
			grid-area: security;
		}

		.traded {
			grid-area: traded;
			text-align: right;
		}

		.filed {
			grid-area: filed;
		}

		.trade {
			grid-area: trade;
		}

		.amount {
			grid-area: amount;
		}

		td.member .person :global(.mark),
		.band,
		.asset-name:not(.plain),
		.detail {
			display: none;
		}

		.who {
			flex-direction: row;
			align-items: baseline;
			gap: 6px;
		}

		.name,
		.asset-name.plain {
			overflow: hidden;
			white-space: nowrap;
			text-overflow: ellipsis;
		}

		.name {
			font-weight: 400;
			color: var(--ink-value);
		}

		/* The chamber and seat give way to the name; the badge stays, before it. */
		.seat {
			order: -1;
		}

		.seat-text {
			display: none;
		}

		.party {
			margin: 0;
		}

		.ticker {
			font-size: var(--text-body);
		}

		.traded,
		.filed {
			font-size: var(--text-caption);
			color: var(--ink-tertiary);
		}

		.phone-only {
			display: inline;
		}
	}
</style>
