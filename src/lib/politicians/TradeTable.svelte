<script lang="ts">
	import type { ApiCongressMember, ApiCongressTrade } from '$lib/data/api';
	import { FILING_LIMIT_DAYS, NOT_STATED, filedAfter, ownerLabel } from '$lib/domain/congress';
	import {
		amountLabel,
		assetName,
		filedSeatLabel,
		kindLabel,
		memberLine,
		seatLabel,
		tradeTone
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
			const asset = t.unread?.includes('asset') ? undefined : assetName(t.asset);
			const option = t.assetType === 'OP' && t.description ? `Option · ${t.description}` : undefined;
			return {
				t,
				name,
				line: memberLine({ party: m?.party, chamber: CHAMBER[t.chamber], seat }),
				// A matched member has a page; a filer on no current list does not.
				href: t.member ? `/politicians/${t.member}` : undefined,
				// One line that truncates; the whole name as filed rides in the title.
				assetLine: [asset ?? (t.symbol ? t.asset : undefined), option].filter(Boolean).join(' · '),
				assetTitle: [t.asset, option].filter(Boolean).join(' · '),
				traded: t.traded ? monthDay(t.traded) : undefined,
				days,
				late: days !== undefined && days > FILING_LIMIT_DAYS,
				tone: tradeTone(t.kind),
				owner: ownerLabel(t.owner),
				amount: t.unread?.includes('amount') ? undefined : amountLabel(t)
			};
		})
	);

	const skeletons = [0, 1, 2, 3, 4, 5, 6, 7];
</script>

<!--
	The feed's table: one row per trade as filed, newest filing first (#246).

	At desk width it is the feed board's six columns in 52px rows: the member
	(portrait, name, "R · House · OH-2", the whole cell a link to their page);
	the security (the ticker, then the name on one line that truncates, whole
	in its title); the dates; the trade as a mark, a word and the owner in
	plain small text; the amount as filed with its bar. Narrower than the
	columns need, the table scrolls sideways on purpose, inside its island.

	Below 768 each trade is the phone board's three lines: the member with the
	traded date and the filing delay at the right, the security, then the
	trade, the owner, the amount and the bar. The header row goes, because the
	lines read as a record rather than under a column. On a member's own page
	the member line is theirs on every row, so the security takes its place.
-->
{#snippet mark(tone: 'up' | 'down' | 'none')}
	<svg class="mark-icon" data-tone={tone} width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
		{#if tone === 'up'}
			<path d="M5 1 9.5 9h-9z" />
		{:else if tone === 'down'}
			<path d="M5 9 .5 1h9z" />
		{:else}
			<path d="M1 4.25h8v1.5H1z" />
		{/if}
	</svg>
{/snippet}

<div class="scroller" data-sideways>
<table class="trades" data-member={showMember ? undefined : 'hidden'}>
	<colgroup>
		{#if showMember}<col class="c-member" />{/if}
		<col class="c-security" />
		<col class="c-traded" />
		<col class="c-filed" />
		<col class="c-trade" />
		<col class="c-amount" />
	</colgroup>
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
				Trade · owner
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
									<span class="seat">{r.line}</span>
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
							<a class="ticker" href="/terminal/{r.t.symbol}">{r.t.symbol}</a>
							{#if r.assetLine}<span class="asset-name" title={r.assetTitle}>{r.assetLine}</span>{/if}
						{:else}
							<span class="asset-name plain" title={r.assetTitle}>{r.assetLine || '—'}</span>
						{/if}
					</td>

					<td class="traded">{r.traded ?? '—'}</td>

					<td class="filed num">
						<a href={r.t.url} target="_blank" rel="noopener" title="Filed {monthDay(r.t.filed)} — open the filing (PDF)">
							{#if r.days === undefined}
								—
							{:else}
								<span class="phone-only">filed after&nbsp;</span><span class:late={r.late}>{r.days}<span class="unit">&nbsp;d</span></span>{#if r.late}<span class="late-word"> late</span>{/if}
							{/if}
						</a>
					</td>

					<td class="trade">
						<span class="trade-line">
							{@render mark(r.tone)}
							<span class="side">{kindLabel(r.t.kind)}</span>
							<span class="owner">{r.owner}</span>
							{#if r.t.amendment}
								<span
									class="amended"
									title={r.t.amendment === 'matched'
										? 'From an amending filing; it replaces the row it amends'
										: 'From an amending filing that matched no single earlier row, so it stands on its own'}
									>Amended</span
								>
							{/if}
						</span>
					</td>

					<td class="amount num">
						<span class="amount-line">
							<span class="figure" title={r.t.amount}>{r.amount ?? '—'}</span>
							<AmountBar band={r.t.band} kind={r.t.kind} />
						</span>
					</td>
				</tr>
			{/each}
		{/if}
	</tbody>
</table>
</div>

<style>
	/* Narrower than the columns need (768 to about 1000, with the rail), the
	 * table scrolls inside its island rather than squeezing a column shut. */
	.scroller {
		overflow-x: auto;
	}

	.trades {
		width: 100%;
		min-width: 760px;
		table-layout: fixed;
		border-collapse: collapse;
		font-size: var(--text-row);
	}

	.trades[data-member='hidden'] {
		min-width: 600px;
	}

	.c-member {
		width: 23%;
	}

	.c-traded {
		width: 68px;
	}

	.c-filed {
		width: 96px;
	}

	.c-trade {
		width: 172px;
	}

	.c-amount {
		width: 160px;
	}

	th {
		font-family: var(--font-num);
		font-weight: 400;
		font-size: var(--text-label);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
		text-align: left;
		padding: 0 7px 8px;
		white-space: nowrap;
	}

	th:first-child,
	td:first-child {
		padding-left: 12px;
	}

	th:last-child,
	td:last-child {
		padding-right: 12px;
	}

	tbody tr {
		height: 52px;
	}

	td {
		padding: 6px 7px;
		border-top: 1px solid var(--ink-line-faint);
		vertical-align: middle;
		min-width: 0;
	}

	tbody tr:not(.skeleton-row):hover {
		background: var(--surface-hover);
	}

	.num {
		text-align: right;
	}

	/* The delay is right-aligned against the trade's left edge: a gutter
	 * between them, so the two heads never touch. */
	th.num:not(:last-child),
	td.filed {
		padding-right: 18px;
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
		min-height: 40px;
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

	.name,
	.seat,
	.asset-name {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.name {
		font-weight: 500;
		line-height: 1.2;
		color: var(--ink-body);
	}

	/* Plain, never coloured: the design settled on no party colours. */
	.seat {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	/* ---- Security ---- */

	.ticker {
		display: block;
		width: fit-content;
		font-weight: 600;
		line-height: 1.2;
		color: var(--accent-text);
	}

	.ticker:hover {
		text-decoration: underline;
	}

	.asset-name {
		display: block;
		margin-top: 2px;
		font-size: var(--text-caption);
		color: var(--ink-secondary);
	}

	.asset-name.plain {
		margin-top: 0;
		font-size: var(--text-row);
		color: var(--ink-value);
	}

	/* ---- Dates ---- */

	.traded,
	.filed {
		font-family: var(--font-num);
		font-size: var(--text-small);
		color: var(--ink-secondary);
		white-space: nowrap;
	}

	.filed a:hover {
		color: var(--accent-text);
	}

	.unit,
	.late-word {
		color: var(--ink-label);
	}

	/* Late carries a ring and the word, never only a colour. */
	.late {
		padding: 0 4px;
		border: 1px solid var(--ink-line-strong);
		border-radius: var(--r-round);
	}

	/* ---- Trade ---- */

	.trade-line {
		display: flex;
		align-items: center;
		gap: 7px;
		min-width: 0;
	}

	.mark-icon {
		flex: none;
	}

	/* Purchases and sales take the strong verdict pair — sentiment, not price moves. */
	.mark-icon[data-tone='up'] {
		fill: var(--verdict-bull-strong);
	}

	.mark-icon[data-tone='down'] {
		fill: var(--verdict-bear-strong);
	}

	.mark-icon[data-tone='none'] {
		fill: var(--ink-mark);
	}

	.side {
		font-weight: 500;
		white-space: nowrap;
	}

	/* The owner as stated, in plain small text — no box (#246). A blank is
	 * "Not stated", never "Self", and is drawn exactly like a stated one. */
	.owner {
		font-size: var(--text-caption);
		color: var(--ink-label);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
	}

	.amended {
		flex: none;
		font-size: var(--text-tag);
		padding: 1px 5px;
		border-radius: var(--r-tag);
		border: 1px solid var(--ink-line-strong);
		color: var(--ink-secondary);
	}

	/* ---- Amount ---- */

	.amount-line {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 10px;
		white-space: nowrap;
	}

	.figure {
		font-family: var(--font-num);
		color: var(--ink-value);
	}

	.phone-only {
		display: none;
	}

	/*
	 * Below 768: three lines per trade, the phone board's.
	 *
	 *   [mark] MEMBER                    TRADED
	 *          R · House · OH-2   filed after 9 d
	 *          TICKER Security name…
	 *          ▲ Buy  Joint          $1K–$15K ▂▃▄
	 *
	 * The table's own boxes become a grid; the header row is hidden.
	 */
	@media (max-width: 767px) {
		thead,
		colgroup {
			display: none;
		}

		.scroller {
			overflow: visible;
		}

		.trades,
		tbody {
			display: block;
			min-width: 0;
		}

		.trades[data-member='hidden'] {
			min-width: 0;
		}

		tbody tr {
			display: grid;
			height: auto;
			grid-template-columns: minmax(0, 1fr) auto;
			grid-template-areas:
				'member traded'
				'member filed'
				'security security'
				'trade amount';
			column-gap: 10px;
			padding: 12px 8px;
			border-top: 1px solid var(--ink-line-faint);
		}

		/* A member's own page: every row is theirs, so the security leads. */
		.trades[data-member='hidden'] tbody tr {
			grid-template-areas:
				'security traded'
				'security filed'
				'trade amount';
		}

		td,
		th:first-child,
		td:first-child,
		td:last-child,
		td.filed {
			padding: 0;
			border: 0;
			min-width: 0;
		}

		.member {
			grid-area: member;
		}

		.person {
			min-height: var(--target);
		}

		.name {
			font-size: var(--text-body);
		}

		.seat {
			font-size: var(--text-ui);
		}

		.security {
			grid-area: security;
			display: flex;
			align-items: baseline;
			gap: 6px;
			min-width: 0;
			margin-top: 6px;
			padding-left: 40px;
			font-size: var(--text-control);
		}

		.trades[data-member='hidden'] .security {
			flex-direction: column;
			gap: 2px;
			margin-top: 0;
			padding-left: 0;
			align-self: center;
		}

		/*
		 * A thumb's 44px on links drawn smaller (#209): each takes an inset
		 * `::after` over its neighbours that hold no control — the ticker
		 * reaches into the gap above it and the trade's line below; the
		 * filing's delay reaches up over the traded date, which is the
		 * filing's date to the reader anyway.
		 */
		.ticker {
			position: relative;
			display: inline;
			flex: none;
		}

		.ticker::after {
			content: '';
			position: absolute;
			left: 50%;
			top: -6px;
			bottom: -17px;
			width: max(100% + 12px, var(--target));
			transform: translateX(-50%);
		}

		.filed a {
			position: relative;
			display: inline-block;
		}

		.filed a::after {
			content: '';
			position: absolute;
			inset: -25px 0 -1px;
			min-width: var(--target);
		}

		.asset-name,
		.asset-name.plain {
			margin-top: 0;
			min-width: 0;
			font-size: var(--text-control);
		}

		.trades[data-member='hidden'] .asset-name {
			max-width: 100%;
			font-size: var(--text-ui);
		}

		.traded {
			grid-area: traded;
			align-self: end;
			text-align: right;
		}

		.filed {
			grid-area: filed;
			align-self: start;
		}

		.traded,
		.filed {
			font-size: var(--text-ui);
		}

		.trade {
			grid-area: trade;
			margin-top: 8px;
			padding-left: 40px;
			font-size: var(--text-control);
		}

		.trades[data-member='hidden'] .trade {
			padding-left: 0;
		}

		.trade-line {
			gap: 8px;
		}

		.owner {
			font-size: var(--text-ui);
		}

		.amount {
			grid-area: amount;
			margin-top: 8px;
			align-self: center;
		}

		.figure {
			font-size: var(--text-ui);
		}

		.amount-line {
			gap: 8px;
		}

		.phone-only {
			display: inline;
		}
	}
</style>
