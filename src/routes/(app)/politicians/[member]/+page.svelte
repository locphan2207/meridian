<script lang="ts">
	import { page } from '$app/state';
	import { ownerLabel } from '$lib/domain/congress';
	import { longDate, seatLabel } from '$lib/domain/congressFeed';
	import { memberSentence, memberStats, mostTraded, paperLine } from '$lib/domain/congressMember';
	import { monthDay } from '$lib/domain/format';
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
	 */

	const id = $derived(page.params.member ?? '');
	const view = $derived(politicians.member(id));
	const pending = $derived(politicians.memberPending(id));
	const settled = $derived(politicians.memberSettled(id));
	const failure = $derived(politicians.memberFailure(id));

	// The page starts the load; `loadMember` is idempotent and TTL-gated.
	$effect(() => {
		politicians.loadMember(id);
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

	const tab = $derived(politicians.record);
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

	const retry = () => politicians.loadMember(id, true);
	const FILING_STATE = { read: '', partial: 'partly read', paper: 'on paper', missing: 'PDF not found' } as const;
</script>

<div class="workspace">
	{#if !view && failure}
		<div class="island">
			<ErrorPanel title="This member’s page is unavailable" detail={failure.message} onretry={retry} />
		</div>
	{:else if !view && settled && !pending}
		<div class="island">
		<section class="absent">
			<a class="back target" href="/politicians">
				<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"
					><path d="m15 18-6-6 6-6"></path></svg
				>All trades</a
			>
			<p class="state-line">No member page for {id}.</p>
			<p class="state-note">
				A page is kept for each sitting member of the House, by bioguide ID. A former member’s trades are in the feed as
				filed, without a page.
			</p>
		</section>
		</div>
	{:else}
		<section class="head island">
			<a class="back target" href="/politicians">
				<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"
					><path d="m15 18-6-6 6-6"></path></svg
				>All trades</a
			>
			<div class="who">
				{#if member}
					<MemberMark name={member.name} id={member.id} size="header" />
				{:else}
					<Skeleton width="64px" height="64px" radius="var(--r-round)" />
				{/if}
				<div class="copy">
					{#if member && view}
						<p class="eyebrow">
							<span class="party" title={PARTY[member.party]}>{member.party}</span>House · {seat}
						</p>
						<h1 class="name">{member.name}</h1>
						<p class="sentence">{sentence}</p>
					{:else}
						<Skeleton width="180px" height="10px" />
						<Skeleton width="220px" height="26px" />
						<Skeleton width="80%" height="18px" />
					{/if}
				</div>
			</div>

			<dl class="tiles">
				{#snippet tile(label: string, value: string | undefined)}
					<div class="tile">
						<dt>{label}</dt>
						<dd>
							{#if !view}<Skeleton width="48px" height="18px" />{:else}{value ?? '—'}{/if}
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

		<div class="body island">
			<main class="main">
				{#if nothing}
					<div class="state">
						<p class="state-line">Nothing collected yet.</p>
						<p class="state-note">
							{#if view?.durable}
								The House’s reports are read twice a day; the first collection has not run.
							{:else}
								This build keeps filings in memory, not in a database, so a member’s record fills only once a collection
								has run in this process.
							{/if}
						</p>
					</div>
				{:else}
					<section class="block" aria-labelledby="timeline-head">
						<div class="block-head">
							<h2 id="timeline-head" class="eyebrow">Trades by date traded{since ? ` · since ${since}` : ''}</h2>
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
								Holdings are the latest annual Financial Disclosure Report’s Schedule A. None has been collected for this
								member yet.
							</p>
						</div>
					{/if}
				{/if}

				<p class="disclosure">
					From the reports filed with the Clerk of the U.S. House of Representatives. Amounts are the ranges the filer
					ticked; owners are as stated, and a blank is “{ownerLabel(undefined)}”. Portrait from Wikimedia Commons.
					Federal law (5 U.S.C. § 13107(c)) prohibits using these reports for any unlawful or commercial purpose other
					than news dissemination to the general public, to determine anyone’s credit rating, or to solicit money.
				</p>
			</main>

			{#if view && !nothing}
				<aside class="aside">
					<section class="card" aria-labelledby="most-head">
						<h2 id="most-head" class="eyebrow">Most traded · 6M</h2>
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

					<section class="card" id="filings" aria-labelledby="filings-head">
						<h2 id="filings-head" class="eyebrow">Filings · 6M</h2>
						{#if recordFailed}
							<p class="none">—</p>
						{:else if !filings.length}
							<p class="none">No reports filed in the last six months.</p>
						{:else}
							<ol class="list filings">
								{#each [...filings].reverse() as f (f.id)}
									<li>
										<a class="filing" href={f.url} target="_blank" rel="noopener">
											<span>{monthDay(f.filed)} {f.filed.slice(0, 4)}</span>
											<span class="filing-state">
												{FILING_STATE[f.state] || `${f.rows?.read ?? '—'} ${f.rows?.read === 1 ? 'row' : 'rows'}`} ↗
											</span>
										</a>
									</li>
								{/each}
							</ol>
							{#if paper.length}<p class="rest">{paperLine(filings)}.</p>{/if}
						{/if}
						<a class="clerk" href="https://disclosures-clerk.house.gov/FinancialDisclosure" target="_blank" rel="noopener"
							>Original filings at the House Clerk ↗</a
						>
					</section>
				</aside>
			{/if}
		</div>
	{/if}
</div>

<style>
	/* The view's regions are islands on the desk (#193): the member, any
	   notice, and the record. */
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
		gap: 4px;
		width: max-content;
		font-size: var(--text-caption);
		color: var(--accent-text);
	}

	.head {
		padding: 16px 24px 18px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.who {
		display: flex;
		gap: 18px;
		align-items: center;
	}

	.copy {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.eyebrow {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
		font-weight: 400;
	}

	/* Plain, never coloured: the design settled on no party colours. */
	.party {
		display: inline-block;
		margin-right: 6px;
		padding: 0 4px;
		border: 1px solid var(--ink-border);
		border-radius: var(--r-pill);
		color: var(--ink-secondary);
	}

	.name {
		font-family: var(--font-display);
		font-weight: 400;
		font-size: var(--text-page-title);
	}

	.sentence {
		font-family: var(--font-display);
		font-size: var(--text-hero-stat);
		line-height: 1.35;
		color: var(--ink-secondary);
		max-width: 80ch;
	}

	.tiles {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		gap: 10px;
	}

	.tile {
		background: var(--raised);
		border-radius: var(--r-tile);
		padding: 12px 14px;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.tile dt {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.tile dd {
		font-family: var(--font-num);
		font-size: var(--text-hero-stat);
	}

	.notices {
		padding: 12px 24px;
	}

	.body {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
	}

	.main {
		flex: 999 1 700px;
		min-width: 0;
		padding: 18px 8px 24px 24px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.aside {
		flex: 1 1 280px;
		min-width: 0;
		padding: 18px 24px 24px 16px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.block {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.block-head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 8px;
	}

	.hint,
	.caption {
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	.switch {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
	}

	.empty,
	.none {
		color: var(--ink-tertiary);
		font-size: var(--text-row);
	}

	.paper {
		font-size: var(--text-row);
		color: var(--ink-tertiary);
		padding: 0 8px;
	}

	.paper a,
	.clerk,
	.filing:hover .filing-state {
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

	.absent {
		margin: 16px;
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

	.disclosure {
		font-size: var(--text-caption);
		color: var(--ink-caption);
		line-height: 1.5;
		max-width: 96ch;
		padding: 0 8px;
	}

	.card {
		background: var(--raised);
		border-radius: var(--r-tile);
		padding: 14px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.issuer {
		display: grid;
		grid-template-columns: minmax(0, 72px) minmax(0, 1fr) 24px;
		gap: 10px;
		align-items: center;
	}

	.sym {
		font-size: var(--text-figure);
		font-weight: 600;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	a.issuer:hover .sym {
		color: var(--accent-text);
	}

	.meter {
		position: relative;
		height: 6px;
		border-radius: var(--r-round);
		background: var(--ink-hover);
	}

	.fill {
		position: absolute;
		inset: 0 auto 0 0;
		width: calc(var(--share) * 100%);
		border-radius: var(--r-round);
		background: var(--ink-secondary);
	}

	.count {
		font-family: var(--font-num);
		font-size: var(--text-small);
		color: var(--ink-secondary);
		text-align: right;
	}

	.rest {
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	.filings {
		gap: 0;
	}

	.filing {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		padding: 6px 0;
		border-bottom: 1px solid var(--ink-rule-faint);
		font-size: var(--text-row);
	}

	.filing-state {
		color: var(--ink-tertiary);
		white-space: nowrap;
	}

	.clerk {
		font-size: var(--text-small);
	}

	/* A phone: the header stacks tighter, and the record runs edge to edge
	 * as the feed's list does. */
	@media (max-width: 767px) {
		.head {
			padding: 14px 16px 16px;
		}

		.who {
			align-items: flex-start;
			gap: 14px;
		}

		.tiles {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.notices {
			padding: 12px 16px;
		}

		.main {
			padding: 16px 0 16px;
		}

		.block,
		.switch,
		.state {
			margin: 0 16px;
		}

		.paper,
		.disclosure {
			padding: 0 16px;
		}

		.aside {
			padding: 0 16px 24px;
		}
	}
</style>
