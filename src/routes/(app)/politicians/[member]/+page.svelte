<script lang="ts">
	import { page } from '$app/state';
	import { ownerLabel } from '$lib/domain/congress';
	import { longDate, seatLabel } from '$lib/domain/congressFeed';
	import { memberSentence, memberStats, mostTraded, paperLine } from '$lib/domain/congressMember';
	import { isRefusal } from '$lib/domain/failure';
	import { monthDay } from '$lib/domain/format';
	import type { ApiPolitician } from '$lib/data/api';
	import PlusLock from '$lib/plus/PlusLock.svelte';
	import PlusShot from '$lib/plus/PlusShot.svelte';
	import ChamberNotice from '$lib/politicians/ChamberNotice.svelte';
	import HoldingsList from '$lib/politicians/HoldingsList.svelte';
	import MemberMark from '$lib/politicians/MemberMark.svelte';
	import Segmented from '$lib/politicians/Segmented.svelte';
	import TradeTable from '$lib/politicians/TradeTable.svelte';
	import TradeTimeline from '$lib/politicians/TradeTimeline.svelte';
	import { politicians } from '$lib/state/politicians.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/**
	 * A member's page — `/politicians/P000197`: who they are, their six months
	 * of trades as a timeline and a table, the filings behind them, and their
	 * latest annual report's holdings.
	 *
	 * The page composes and derives; the components render. Two halves of the
	 * answer degrade apart (`server/congress.ts`, `politician`): the
	 * transactions are the member-year packs, the record (filings and
	 * holdings) the member document, and either failing is a notice over its
	 * own half in the store's words while the other stands. Only a request
	 * that never answered takes the page's panel; a 404 — a malformed ID, or
	 * no sitting member, which includes every former member (owner's
	 * decision) — is the absent state.
	 *
	 * No dollar total anywhere: amounts are the ranges as filed
	 * (`domain/congressMember.ts`), so the board's "Value as filed" tile is
	 * not built.
	 *
	 * **Plus** (#361). The route refuses a reader without `congress` with a
	 * `402` before its read, so the page draws the lock in its place — an old
	 * link, one posted to X included, lands on the lock and never on "No
	 * member page". A malformed or former member's ID is still the route's
	 * 404 first, and still the absent state. Under the lock is a product
	 * screenshot of a member page (owner, 11 December 2026: a picture of a
	 * made-up member, `PlusShot`) — never the member whose link this is.
	 *
	 * `sample` is the screenshot's made-up member, handed in by
	 * `/dev/plus-shots`; the router never passes it. With it the page reads no
	 * store, asks for nothing (initials, no portrait) and cites no Clerk.
	 */
	let { sample }: { sample?: ApiPolitician } = $props();

	const id = $derived(sample ? sample.member.id : (page.params.member ?? ''));
	const view = $derived(sample ?? politicians.member(id));
	const pending = $derived(!sample && politicians.memberPending(id));
	const settled = $derived(!!sample || politicians.memberSettled(id));
	const failure = $derived(sample ? undefined : politicians.memberFailure(id));
	const refused = $derived(!view && isRefusal(failure));

	// The page starts the load; `loadMember` is idempotent and TTL-gated.
	$effect(() => {
		if (!sample) politicians.loadMember(id);
	});

	const member = $derived(view?.member);
	const trades = $derived(view?.trades ?? []);
	const filings = $derived(view?.filings ?? []);
	const paper = $derived(filings.filter((f) => f.state === 'paper'));
	const stats = $derived(memberStats(trades, filings));
	const most = $derived(mostTraded(trades));
	const txFailed = $derived(view?.transactions.state === 'failed');
	const recordFailed = $derived(view?.record.state === 'failed');
	const nothing = $derived(view?.transactions.state === 'absent' && view.record.state === 'absent');

	const sentence = $derived(
		view && member
			? memberSentence({ name: member.name, trades, paper: paper.length, today: view.today, failed: txFailed })
			: ''
	);

	const tab = $derived(sample ? 'transactions' : politicians.record);
	const tabs: { value: 'transactions' | 'holdings'; label: string }[] = [
		{ value: 'transactions', label: 'Transactions' },
		{ value: 'holdings', label: 'Holdings' }
	];
	const caption = $derived.by(() => {
		if (!view) return '';
		if (tab === 'transactions') {
			return trades.length ? `${trades.length} ${trades.length === 1 ? 'trade' : 'trades'}, newest filing first` : '';
		}
		const h = view.holdings;
		return h ? `${h.year} annual report, filed ${monthDay(h.filed)} ${h.filed.slice(0, 4)}` : '';
	});

	const seat = $derived(member ? seatLabel(member.state, member.district) : '');
	const PARTY = { D: 'Democrat', R: 'Republican', I: 'Independent' } as const;
	const since = $derived(view ? `${longDate(view.since)}, ${view.since.slice(0, 4)}` : '');
	const timed = $derived(trades.some((t) => t.traded));
	const unread = $derived(filings.filter((f) => f.state === 'partial' && f.rows));

	/** Nothing itemised and paper filed: the count is unknown, not zero. */
	const uncounted = $derived(txFailed || (!trades.length && paper.length > 0));

	const BACK = '← All trades';
	const retry = () => politicians.loadMember(id, true);
	const FILING_STATE = { read: '', partial: 'partly read', paper: 'on paper', missing: 'PDF not found' } as const;
</script>

<!--
	The regions are islands on the desk (#193, #247): the member — back link,
	portrait, who, the sentence, four compact tiles — then the timeline and the
	record down the main column, and Most traded and the filings beside them.
	Below 768 the side column stacks under the record.
-->
<div class="workspace">
	{#if refused}
		<div class="island refused">
			<a class="back" href="/politicians">{BACK}</a>
			<PlusLock
				feature="congress"
				question="What has this member been trading?"
				line="A page for each sitting member of the House: six months of trades as a timeline and a table, the filings behind them, and the holdings on their latest annual report."
			/>
			<PlusShot
				shot="member"
				alt="A member page for a made-up member of the House: six months of trades as a timeline and a table, the most traded issuers and the filings."
			/>
		</div>
	{:else if !view && failure}
		<div class="island">
			<ErrorPanel title="This member’s page is unavailable" detail={failure.message} onretry={retry} />
		</div>
	{:else if !view && settled && !pending}
		<div class="island">
			<section class="absent">
				<a class="back" href="/politicians">{BACK}</a>
				<p class="state-line">No member page for {id}.</p>
				<p class="state-note">
					A page is kept for each sitting member of the House, by bioguide ID. A former member’s trades are in the feed as
					filed, without a page.
				</p>
			</section>
		</div>
	{:else}
		<section class="head island" aria-label="Member">
			<a class="back" href="/politicians">{BACK}</a>
			<div class="who">
				{#if member}
					<MemberMark name={member.name} id={member.id} size="header" />
				{:else}
					<Skeleton width="72px" height="72px" radius="var(--r-round)" />
				{/if}
				<div class="copy">
					{#if member && view}
						<p class="seat">{PARTY[member.party]} · House · {seat}</p>
						<h1 class="name">{member.name}</h1>
						<p class="sentence">{sentence}</p>
					{:else}
						<Skeleton width="180px" height="12px" />
						<Skeleton width="260px" height="32px" />
						<Skeleton width="80%" height="22px" />
					{/if}
				</div>
			</div>

			<dl class="tiles">
				{#snippet tile(label: string, value: string | undefined)}
					<div class="tile">
						<dt>{label}</dt>
						<dd>
							{#if !view}<Skeleton width="48px" height="20px" />{:else}{value ?? '—'}{/if}
						</dd>
					</div>
				{/snippet}
				{@render tile('Trades · 6M', uncounted ? undefined : String(stats.trades))}
				{@render tile('Filings · 6M', recordFailed ? undefined : String(stats.filings))}
				{@render tile('Issuers · 6M', uncounted ? undefined : String(stats.issuers))}
				{@render tile(
					'Last traded',
					stats.lastTraded ? `${monthDay(stats.lastTraded)} ${stats.lastTraded.slice(0, 4)}` : undefined
				)}
			</dl>
		</section>

		{#if view?.house.state === 'failed'}
			<div class="notices island">
				<ChamberNotice
					title="House collection has stopped"
					words={view.house.message}
					note="The record below is real; whatever was filed since is missing from it."
					onretry={retry}
				/>
			</div>
		{/if}

		<div class="body">
			<div class="main">
				{#if nothing}
					<div class="island pad">
						<div class="state">
							<p class="state-line">Nothing collected yet.</p>
							<p class="state-note">
								{#if view?.durable}
									The House’s reports are read twice a day; the first collection has not run.
								{:else}
									This build keeps filings in memory, not in a database, so a member’s record fills only once a
									collection has run in this process.
								{/if}
							</p>
						</div>
					</div>
				{:else}
					<section class="island timeline" aria-labelledby="timeline-head">
						<div class="block-head">
							<h2 id="timeline-head" class="title">
								Trades by date traded{#if since}{" "}<span class="span">· since {since}</span>{/if}
							</h2>
							<span class="hint">Height is the filed range · above the line bought, below sold</span>
						</div>
						{#if !view}
							<Skeleton width="100%" height="174px" radius="var(--r-tile)" />
						{:else if txFailed}
							<ChamberNotice
								title="Trades could not be read{view.transactions.status ? ` · ${view.transactions.status}` : ''}"
								words={view.transactions.message}
								note="The filings and holdings stand on their own."
								onretry={retry}
							/>
						{:else if timed}
							<TradeTimeline {trades} since={view.since} today={view.today} />
						{:else}
							<p class="empty">—</p>
						{/if}
					</section>
				{/if}

				<section class="island record" aria-label="Record">
					{#if !nothing}
						<div class="switch">
							<Segmented label="Record" options={tabs} value={tab} onpick={(v) => (politicians.record = v)} />
							{#if caption}<span class="caption">{caption}</span>{/if}
						</div>

						{#if tab === 'transactions'}
							{#if !view || pending}
								<TradeTable trades={[]} members={{}} pending={true} showMember={false} />
							{:else if !txFailed}
								{#if trades.length}
									<TradeTable {trades} members={member ? { [member.id]: member } : {}} pending={false} showMember={false} />
								{:else}
									<div class="state">
										<p class="state-line">No itemised trades in the last six months.</p>
									</div>
								{/if}
							{/if}
							{#if paper.length}
								<p class="paper">{paperLine(filings)} — <a href="#filings">view PDFs</a></p>
							{/if}
							{#each unread as f (f.id)}
								<p class="paper">
									{f.rows!.expected - f.rows!.read} of {f.rows!.expected} rows of the {monthDay(f.filed)} filing could not
									be read — <a href={f.url} target="_blank" rel="noopener">see the filing</a>
								</p>
							{/each}
						{:else if !view}
							<Skeleton width="100%" height="120px" />
						{:else if recordFailed}
							<ChamberNotice
								title="Holdings could not be read{view.record.status ? ` · ${view.record.status}` : ''}"
								words={view.record.message}
								note="The trades stand on their own."
								onretry={retry}
							/>
						{:else if view.holdings}
							<HoldingsList holdings={view.holdings} />
						{:else}
							<div class="state">
								<p class="state-line">No annual report read for {member?.name ?? id}.</p>
								<p class="state-note">
									Holdings are the latest annual Financial Disclosure Report’s Schedule A. None has been collected for
									this member yet.
								</p>
							</div>
						{/if}
					{/if}

					<!-- A screenshot cites no Clerk: its filings are nobody's. -->
					{#if !sample}
					<p class="disclosure">
						From the reports filed with the Clerk of the U.S. House of Representatives. Amounts are the ranges the filer
						ticked; owners are as stated, and a blank is “{ownerLabel(undefined)}”. Portrait from Wikimedia Commons.
						Federal law (5 U.S.C. § 13107(c)) prohibits using these reports for any unlawful or commercial purpose other
						than news dissemination to the general public, to determine anyone’s credit rating, or to solicit money.
					</p>
					{/if}
				</section>
			</div>

			{#if view && !nothing}
				<aside class="aside">
					<section class="card island" aria-labelledby="most-head">
						<h2 id="most-head" class="title">Most traded <span class="span">· 6M</span></h2>
						{#if txFailed || !most.top.length}
							<p class="none">—</p>
						{:else}
							<ol class="list">
								{#each most.top as i (i.key)}
									<li>
										{#snippet row()}
											<span class="sym">{i.symbol ?? i.name}</span>
											<span class="meter" aria-hidden="true"
												><span class="fill" style:--share={i.trades / most.top[0].trades}></span></span
											>
											<span class="count">{i.trades}</span>
										{/snippet}
										{#if i.symbol}
											<a class="issuer" href="/terminal/{i.symbol}" title={i.name}>{@render row()}</a>
										{:else}
											<span class="issuer" title={i.name}>{@render row()}</span>
										{/if}
									</li>
								{/each}
							</ol>
							{#if most.rest.issuers}
								<p class="rest">
									and {most.rest.trades} {most.rest.trades === 1 ? 'trade' : 'trades'} across {most.rest.issuers} other
									{most.rest.issuers === 1 ? 'issuer' : 'issuers'}
								</p>
							{/if}
						{/if}
					</section>

					<section class="card island" id="filings" aria-labelledby="filings-head">
						<h2 id="filings-head" class="title">Filings <span class="span">· 6M</span></h2>
						{#if recordFailed}
							<p class="none">—</p>
						{:else if !filings.length}
							<p class="none">No reports filed in the last six months.</p>
						{:else}
							<ol class="list filings">
								{#each [...filings].reverse() as f (f.id)}
									<li>
										<a class="filing" href={f.url} target="_blank" rel="noopener">
											<span class="filed">{monthDay(f.filed)} {f.filed.slice(0, 4)}</span>
											<span class="filing-state">
												{FILING_STATE[f.state] || `${f.rows?.read ?? '—'} ${f.rows?.read === 1 ? 'row' : 'rows'}`} ↗
											</span>
										</a>
									</li>
								{/each}
							</ol>
							{#if paper.length}<p class="rest">{paperLine(filings)}.</p>{/if}
						{/if}
						{#if !sample}
							<a class="clerk" href="https://disclosures-clerk.house.gov/FinancialDisclosure" target="_blank" rel="noopener"
								>Original filings at the House Clerk ↗</a
							>
						{/if}
					</section>
				</aside>
			{/if}
		</div>
	{/if}
</div>

<style>
	.workspace {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: var(--island-gap);
	}

	.workspace > :global(*) {
		flex: none;
	}

	/* The floating tab bar's room, so the last row scrolls clear of it (#209). */
	@media (max-width: 767px) {
		.workspace {
			padding-bottom: var(--dock-clear);
		}
	}

	p,
	h1,
	h2,
	dl,
	dd {
		margin: 0;
	}

	a {
		color: inherit;
		text-decoration: none;
	}

	.back {
		display: inline-flex;
		align-items: center;
		min-height: 32px;
		width: max-content;
		font-size: var(--text-ui);
		font-weight: 500;
		color: var(--accent-text);
	}

	/* ---- The member ---- */

	.head {
		padding: 16px 24px 22px;
	}

	.who {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 16px 20px;
		margin-top: 8px;
	}

	.copy {
		flex: 1 1 480px;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	/* Plain, never coloured: the design settled on no party colours. */
	.seat {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.name {
		margin-top: 4px;
		font-family: var(--font-display);
		font-weight: 500;
		font-size: var(--text-member-name);
		line-height: 1.18;
		letter-spacing: -0.005em;
	}

	.sentence {
		margin-top: 8px;
		max-width: 860px;
		font-family: var(--font-display);
		font-size: var(--text-member-read);
		line-height: 1.32;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	/* Compact raised cards with the figures in the mono. */
	.tiles {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 18px;
	}

	.tile {
		flex: 1 1 130px;
		padding: 12px 14px;
		background: var(--raised);
		border-radius: var(--r-tile);
		box-shadow: var(--island-ring);
	}

	.tile dt {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.tile dd {
		margin-top: 6px;
		font-family: var(--font-num);
		font-size: var(--text-tile-stat);
		line-height: 1;
		white-space: nowrap;
	}

	.notices {
		padding: 12px 24px;
	}

	/* ---- The record and the side column ---- */

	.body {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: var(--island-gap);
	}

	.main {
		flex: 4 1 620px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--island-gap);
	}

	.aside {
		flex: 1 1 280px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--island-gap);
	}

	.pad {
		padding: 16px;
	}

	.timeline {
		padding: 16px 20px 14px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.block-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 4px 12px;
	}

	.title {
		font-size: var(--text-ui);
		font-weight: 600;
	}

	.span {
		font-weight: 400;
		color: var(--ink-label);
	}

	.hint,
	.caption {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.record {
		padding: 12px 10px 16px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.switch {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px 12px;
		padding: 0 6px;
	}

	.empty,
	.none {
		color: var(--ink-tertiary);
		font-size: var(--text-row);
	}

	.paper {
		font-size: var(--text-row);
		color: var(--ink-tertiary);
		padding: 0 12px;
	}

	.paper a,
	.clerk,
	.filing-state {
		color: var(--accent-text);
	}

	.state,
	.absent {
		padding: 18px;
		background: var(--raised);
		border-radius: var(--r-tile);
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.record .state {
		margin: 0 6px;
	}

	.absent {
		margin: 16px;
	}

	/* The lock in the page's place (#361): the back link, the card, then a picture of a member page. */
	.refused {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 16px;
	}

	.state-line {
		font-family: var(--font-display);
		font-size: var(--text-hero-stat);
	}

	.state-note {
		font-size: var(--text-row);
		color: var(--ink-tertiary);
		max-width: 64ch;
		line-height: 1.5;
	}

	/* Word for word, at the caption step, about 96 characters a line. */
	.disclosure {
		padding: 14px 12px 0;
		border-top: 1px solid var(--ink-rule-faint);
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-secondary);
		max-width: 96ch;
		text-wrap: pretty;
	}

	.card {
		padding: 14px 16px 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
	}

	/* A neutral bar per issuer: how many of the member's trades, never a sum. */
	.issuer {
		display: grid;
		grid-template-columns: 52px minmax(0, 1fr) 24px;
		gap: 0 10px;
		align-items: center;
		min-height: 30px;
		font-size: var(--text-ui);
	}

	.sym {
		font-weight: 600;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	a.issuer .sym {
		color: var(--accent-text);
	}

	.meter {
		position: relative;
		height: 6px;
		border-radius: var(--r-bar);
		background: var(--ink-rule-soft);
	}

	.fill {
		position: absolute;
		inset: 0 auto 0 0;
		width: calc(var(--share) * 100%);
		border-radius: var(--r-bar);
		background: var(--ink-secondary);
	}

	.count {
		font-family: var(--font-num);
		text-align: right;
	}

	.rest {
		font-size: var(--text-caption);
		color: var(--ink-secondary);
	}

	.filing {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		min-height: 40px;
		border-top: 1px solid var(--ink-rule-faint);
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	.filed {
		font-family: var(--font-num);
	}

	.filing-state {
		white-space: nowrap;
	}

	.filing:hover .filed {
		color: var(--accent-text);
	}

	.clerk {
		display: block;
		margin-top: 2px;
		font-size: var(--text-ui);
		font-weight: 500;
	}

	/* A phone: the header tighter, the record edge to edge as the feed's
	 * list, the side column under it, and every link a thumb's 44px. */
	@media (max-width: 767px) {
		.head {
			padding: 8px 16px 18px;
		}

		.back {
			min-height: var(--target);
		}

		.who {
			flex-wrap: nowrap;
			gap: 14px;
			margin-top: 4px;
		}

		.copy {
			flex: 1 1 0;
		}

		.tiles {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.notices {
			padding: 12px 16px;
		}

		.timeline {
			padding: 16px;
		}

		.record {
			padding: 12px 8px 16px;
		}

		.switch {
			padding: 0 4px;
		}

		.paper {
			padding: 0 8px;
		}

		.disclosure {
			padding: 14px 8px 0;
			font-size: var(--text-ui);
		}

		.aside {
			padding-bottom: 8px;
		}

		.issuer,
		.filing,
		.clerk {
			min-height: var(--target);
		}

		.clerk {
			display: flex;
			align-items: center;
		}
	}
</style>
