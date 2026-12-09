<script lang="ts">
	import { isPreview, type ApiChamber, type ApiParty, type ApiPoliticiansWindow } from '$lib/data/api';
	import {
		WINDOW_DAYS,
		emptySentence,
		feedSentence,
		isSale,
		longDate,
		matchesMember,
		previewSentence
	} from '$lib/domain/congressFeed';
	import PlusLock from '$lib/plus/PlusLock.svelte';
	import ChamberNotice from '$lib/politicians/ChamberNotice.svelte';
	import Segmented from '$lib/politicians/Segmented.svelte';
	import SidePanel from '$lib/politicians/SidePanel.svelte';
	import TradeTable from '$lib/politicians/TradeTable.svelte';
	import { politicians, type SideFilter } from '$lib/state/politicians.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import ViewHeader from '$lib/ui/ViewHeader.svelte';
	import ViewScroll from '$lib/ui/ViewScroll.svelte';

	/**
	 * The Politicians view — the fifth workspace: the trades members of
	 * Congress disclosed lately, newest filing first.
	 *
	 * The page composes and derives; the components render. The window is the
	 * one choice that reaches the server (it decides which month packs are
	 * read); chamber, party, trade and the member search are `$derived` here
	 * from the window's rows.
	 *
	 * ## Each chamber degrades on its own
	 *
	 * `chambers` says, per chamber, whether it was read (`ok`), is not
	 * collected (`absent` — the Senate, whose disclosure site refuses automated reads,
	 * and a store nothing has run against), or could not be read (`failed`, in
	 * the store's own words, or a collection that has stopped). A failed House
	 * is a notice over the table, not the view's error: the Senate's standing,
	 * the filters and the disclosure stay. Only a request that never answered
	 * at all takes the feed's panel — and still not the header or the rail.
	 *
	 * Paper filings are not here (owner, 1 November 2026): they are not
	 * itemised, so the table, the counts and the sentence leave them out.
	 *
	 * ## Plus (#361)
	 *
	 * A reader without `congress` is answered the free slice: every row of the
	 * three newest filings in 90 days, whatever window was asked, and the
	 * chambers whole. It draws those rows under "Free preview", the window
	 * chips disabled, and the lock — never in place of the House's `absent`
	 * or `failed` standing, which shows as it does for everyone.
	 */

	const window = $derived(politicians.window);
	const view = $derived(politicians.get(window));
	const answer = $derived(politicians.answer(window));
	const slice = $derived(answer && isPreview(answer) ? answer : undefined);
	const pending = $derived(politicians.pending(window));
	const failure = $derived(politicians.failure(window));

	// The page starts the load; nothing below triggers a request. `load()` is
	// idempotent and TTL-gated, so this reruns freely — on a window change it
	// asks for the new window, once.
	$effect(() => {
		politicians.load(window);
	});

	const members = $derived(view?.members ?? {});
	const trades = $derived(view?.trades ?? []);
	const house = $derived((view ?? slice)?.chambers.house);
	const senate = $derived((view ?? slice)?.chambers.senate);
	const days = $derived(WINDOW_DAYS[window]);
	const span = $derived(`${days} days`);

	const filtered = $derived(
		trades.filter((t) => {
			if (politicians.chamber !== 'all' && t.chamber !== politicians.chamber) return false;
			const m = t.member ? members[t.member] : undefined;
			if (politicians.party !== 'all' && m?.party !== politicians.party) return false;
			if (politicians.side === 'purchase' && t.kind !== 'purchase') return false;
			if (politicians.side === 'sale' && !isSale(t.kind)) return false;
			return matchesMember(t, m, politicians.query);
		})
	);

	const nothingCollected = $derived(
		!!(view ?? slice) && house?.state === 'absent' && (senate?.state ?? 'absent') === 'absent'
	);

	const sentence = $derived.by(() => {
		if (view) {
			if (nothingCollected) return 'No congressional trades have been collected yet.';
			if (house?.state === 'failed' && !house.through && !trades.length) {
				return 'House filings could not be read, and the Senate’s are not collected.';
			}
			return feedSentence({ trades, members, since: view.since, chambers: view.chambers });
		}
		if (slice) {
			if (nothingCollected) return 'No congressional trades have been collected yet.';
			if (house?.state === 'failed' && !slice.trades.length) {
				return 'House filings could not be read, and the Senate’s are not collected.';
			}
			return previewSentence(slice.preview.total, new Set(slice.trades.map((t) => t.filing)).size);
		}
		if (failure) return 'Congressional trades are unavailable.';
		return 'Reading the latest disclosures…';
	});

	/** The Senate chosen while it is not collected: say so, rather than an empty table. */
	const senateAbsent = $derived(politicians.chamber === 'senate' && senate?.state === 'absent');

	const chamberOptions = $derived([
		{ value: 'all' as const, label: 'All' },
		{ value: 'house' as const, label: 'House' },
		{
			value: 'senate' as const,
			label: 'Senate',
			title: senate?.state === 'absent' ? (senate.message ?? 'Not collected') : undefined
		}
	]);
	const partyOptions: { value: ApiParty | 'all'; label: string; title?: string }[] = [
		{ value: 'all', label: 'All' },
		{ value: 'D', label: 'D', title: 'Democrats' },
		{ value: 'R', label: 'R', title: 'Republicans' },
		{ value: 'I', label: 'I', title: 'Independents' }
	];
	const sideOptions: { value: SideFilter; label: string }[] = [
		{ value: 'all', label: 'All' },
		{ value: 'purchase', label: 'Purchases' },
		{ value: 'sale', label: 'Sales' }
	];
	const windowOptions: { value: ApiPoliticiansWindow; label: string; title: string }[] = [
		{ value: '14D', label: '14D', title: 'Filed in the last 14 days' },
		{ value: '30D', label: '30D', title: 'Filed in the last 30 days' },
		{ value: '90D', label: '90D', title: 'Filed in the last 90 days' }
	];

	const empty = $derived(
		emptySentence({
			chamber: politicians.chamber === 'all' ? undefined : (politicians.chamber as ApiChamber),
			party: politicians.party === 'all' ? undefined : politicians.party,
			side: politicians.side === 'all' ? undefined : politicians.side,
			query: politicians.query,
			days
		})
	);
	const filtering = $derived(
		politicians.chamber !== 'all' ||
			politicians.party !== 'all' ||
			politicians.side !== 'all' ||
			politicians.query.trim() !== ''
	);

	function clearFilters() {
		politicians.chamber = 'all';
		politicians.party = 'all';
		politicians.side = 'all';
		politicians.query = '';
	}

	/**
	 * On a phone chamber and party share one menu button (#246): the window
	 * and the trade stay as segmented controls, the two filters a reader
	 * reaches for least open under the button. Its label carries what is
	 * picked, so a filtered feed never hides why it is short.
	 */
	let chamberMenu = $state(false);
	const chamberPartyPicked = $derived(
		[
			politicians.chamber === 'all' ? undefined : chamberOptions.find((o) => o.value === politicians.chamber)?.label,
			politicians.party === 'all' ? undefined : politicians.party
		]
			.filter(Boolean)
			.join(' · ')
	);

	const houseTitle = $derived(
		house?.state === 'failed'
			? house.through || trades.length
				? 'House collection has stopped'
				: `House filings could not be read${house.status ? ` · ${house.status}` : ''}`
			: ''
	);
</script>

{#snippet search()}
	<label class="search">
		<span class="search-label">Member</span>
		<input type="search" placeholder="Name, state or district" bind:value={politicians.query} autocomplete="off" />
	</label>
{/snippet}

<!-- The House's standing, drawn the same over the whole feed and the free slice. -->
{#snippet houseNotice()}
	{#if house?.state === 'failed'}
		<div class="notices">
			<ChamberNotice
				title={houseTitle}
				words={house.message}
				note={house.through
					? `The newest House filing stored is from ${longDate(house.through)}. The rows below are real filings; the feed is short of whatever came after.`
					: 'The Senate is unaffected.'}
				onretry={() => politicians.load(window, true)}
			/>
		</div>
	{/if}
{/snippet}

{#snippet notCollected()}
	<div class="state">
		<p class="state-line">Nothing collected yet.</p>
		<p class="state-note">
			{#if (view ?? slice)?.durable}
				The House’s periodic transaction reports are read twice a day; the first collection has not run.
			{:else}
				This build keeps filings in memory, not in a database, so the feed fills only once a collection has
				run in this process — and empties when it stops.
			{/if}
		</p>
	</div>
{/snippet}

{#snippet disclosure()}
	<p class="disclosure">
		From the Periodic Transaction Reports filed with the Clerk of the U.S. House of Representatives. Amounts are
		the ranges the filer ticked. Federal law (5 U.S.C. § 13107(c)) prohibits using these reports for any unlawful
		or commercial purpose other than news dissemination to the general public, to determine anyone’s credit
		rating, or to solicit money.
	</p>
{/snippet}

<!--
	One scroller on a phone, header and filters included — see `ViewScroll`.
	Nothing is pinned here: every control is one flick up the page.
-->
<ViewScroll>
	<!-- The headline island: the eyebrow, the sentence and the member search.
	     The filters sit on the table they filter, in the feed's island (#246). -->
	<section class="island query" aria-label="Politicians">
		<!-- The slice has nothing to search: three filings, and the search is the feed's. -->
		<ViewHeader
			eyebrow={slice ? 'Politicians · Congress · House' : `Politicians · Congress · last ${span}`}
			{sentence}
			action={slice ? undefined : search}
		/>
	</section>

	<div class="workspace">
		{#if !view && failure}
			<div class="feed island">
				<ErrorPanel
					title="Congressional trades are unavailable"
					detail={failure.message}
					onretry={() => politicians.load(window, true)}
				/>
			</div>
		{:else if slice}
			<!-- The free slice (#361): real rows, the window chips drawn and
			     disabled, then the lock. No side panel — most active and the
			     filing delay are the feed's. -->
			<div class="body">
				<main class="feed island">
					<div class="filters">
						<div class="window-filter">
							<Segmented
								label="Window"
								options={windowOptions}
								value={window}
								onpick={() => {}}
								disabled
								title="Every window is in Meridian Plus"
							/>
						</div>
						<span class="order">Newest filing first</span>
					</div>

					{@render houseNotice()}

					{#if nothingCollected}
						{@render notCollected()}
					{:else if slice.trades.length}
						<p class="free">Free preview · the three newest filings</p>
						<TradeTable trades={slice.trades} members={slice.members} pending={false} />
					{:else if house?.state !== 'failed'}
						<div class="state">
							<p class="state-line">No trades disclosed in the last 90 days.</p>
						</div>
					{/if}

					<div class="lock">
						<PlusLock
							feature="congress"
							question="What has the House been trading?"
							line="Every periodic transaction report in 14, 30 or 90 days, read from the Clerk’s PDFs — the most active members, the filing delay, and a page for each sitting member with their latest annual holdings."
						/>
					</div>

					{@render disclosure()}
				</main>
			</div>
		{:else}
			<div class="body">
				<main class="feed island">
					<div class="filters">
						<div class="chamber-party" id="chamber-party" class:open={chamberMenu}>
							<Segmented label="Chamber" options={chamberOptions} value={politicians.chamber} onpick={(v) => (politicians.chamber = v)} />
							<Segmented label="Party" options={partyOptions} value={politicians.party} onpick={(v) => (politicians.party = v)} />
						</div>
						<div class="trade-filter">
							<Segmented label="Trade" options={sideOptions} value={politicians.side} onpick={(v) => (politicians.side = v)} />
						</div>
						<div class="window-filter">
							<Segmented label="Window" options={windowOptions} value={window} onpick={(v) => (politicians.window = v)} />
						</div>
						<button
							type="button"
							class="menu"
							aria-expanded={chamberMenu}
							aria-controls="chamber-party"
							onclick={() => (chamberMenu = !chamberMenu)}
						>
							Chamber and party{#if chamberPartyPicked}<span class="picked">{chamberPartyPicked}</span>{/if}
							<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
						</button>
						<span class="order">Newest filing first</span>
					</div>

					{@render houseNotice()}

					{#if senateAbsent}
						<div class="state">
							<p class="state-line">The Senate’s disclosure site refuses automated reads, so Senate filings are not collected.</p>
							<p class="state-note">
								Its firewall refused this server’s agreement step, and Meridian does not pose as a browser to get
								past it. The feed is the House’s alone.
							</p>
						</div>
					{:else if nothingCollected}
						{@render notCollected()}
					{:else if !pending && view && !filtered.length && (filtering || house?.state !== 'failed')}
						<div class="state">
							<p class="state-line">{filtering ? empty : `No trades disclosed in the last ${days} days.`}</p>
							{#if filtering}
								<button type="button" class="clear" onclick={clearFilters}>Clear the filters</button>
							{:else if window !== '90D'}
								<button type="button" class="clear" onclick={() => (politicians.window = '90D')}>Widen to 90 days</button>
							{/if}
						</div>
					{:else if pending || filtered.length}
						<TradeTable trades={filtered} {members} {pending} />
					{/if}

					{@render disclosure()}
				</main>

				<!-- A House that could not be read leaves nothing to summarise: the
				     panel would draw two em dashes, which say "none", not "failed". -->
				{#if !(house?.state === 'failed' && !trades.length)}
					<div class="aside">
						<SidePanel {trades} {members} {span} {pending} />
					</div>
				{/if}
			</div>
		{/if}
	</div>
</ViewScroll>

<style>
	/* Never narrower than its placeholder: at 820 the sentence took all but
	 * a hundred pixels of the row. */
	.search {
		flex: 0 1 300px;
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 260px;
	}

	.search-label {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.search input {
		height: 40px;
		padding: 0 12px;
		background: var(--raised);
		border: 0;
		box-shadow: inset 0 0 0 1px var(--ink-border-faint);
		border-radius: var(--r-field);
		font-size: var(--text-control);
		color: var(--ink-body);
		min-width: 0;
	}

	.search input::placeholder {
		color: var(--ink-caption);
	}

	.query {
		flex: none;
		padding: 8px 8px 10px;
	}

	/* At the top of the table's island: chamber, party, trade, window, and
	 * the order at the right. The row wraps. */
	.filters {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		padding: 0 6px 12px;
	}

	.chamber-party {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.menu {
		display: none;
	}

	.order {
		margin-left: auto;
		font-size: var(--text-small);
		color: var(--ink-label);
	}

	.workspace {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
	}

	.body {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: var(--island-gap);
	}

	.feed {
		flex: 999 1 720px;
		min-width: 0;
		padding: 12px 10px 16px;
	}

	.aside {
		flex: 1 1 260px;
		min-width: 0;
	}

	.notices {
		padding: 0 6px 8px;
	}

	.state {
		margin: 4px 6px 16px;
		padding: 18px;
		background: var(--raised);
		border-radius: var(--r-tile);
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
	}

	.state p {
		margin: 0;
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

	.clear {
		margin-top: 4px;
		font-size: var(--text-row);
		padding: 5px 11px;
		border-radius: var(--r-control);
		border: 1px solid var(--accent);
		color: var(--accent-text);
		transition: background var(--dur-hover) var(--ease);
	}

	.clear:hover {
		background: var(--accent-hover);
	}

	/* Over the free slice's rows (#361): the canvas's eyebrow, in the accent's
	   text ink — chrome, not a direction. */
	.free {
		margin: 0;
		padding: 0 6px 8px;
		font-size: var(--text-label);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--accent-text);
	}

	.lock {
		padding: 12px 0 16px;
	}

	/* Word for word, at the caption step or larger, about 96 characters a line. */
	.disclosure {
		margin: 0;
		padding: 14px 12px 0;
		border-top: 1px solid var(--ink-rule-faint);
		font-size: var(--text-caption);
		color: var(--ink-secondary);
		line-height: 1.5;
		max-width: 96ch;
		text-wrap: pretty;
	}

	/*
	 * Below 768 the table is the phone board's list of three-line rows; the
	 * side column drops under it. Window and trade stay segmented; chamber
	 * and party fold into one menu button, open under the row when pressed.
	 * Every control is 44px or taller, and the search field 48px.
	 */
	@media (max-width: 767px) {
		.query {
			padding: 6px 0 8px;
		}

		.search {
			flex: 1 0 100%;
			min-width: 0;
		}

		.search-label {
			font-size: var(--text-ui);
		}

		.search input {
			height: 48px;
			padding: 0 14px;
			border-radius: var(--r-field);
			font-size: var(--text-input);
		}

		/* The view scrolls as one (`ViewScroll`); this is its content. */
		.workspace {
			flex: 1 0 auto;
			overflow: visible;
		}

		.feed {
			padding: 12px 8px 16px;
		}

		.filters {
			padding: 0 4px 12px;
		}

		.window-filter {
			order: 1;
		}

		.trade-filter {
			order: 2;
		}

		.menu {
			order: 3;
			display: flex;
			align-items: center;
			gap: 8px;
			min-height: 48px;
			padding: 0 14px;
			border-radius: var(--r-field);
			box-shadow: inset 0 0 0 1px var(--ink-border-faint);
			font-size: var(--text-control);
			color: var(--ink-body);
		}

		.menu[aria-expanded='true'] svg {
			transform: rotate(180deg);
		}

		.picked {
			font-family: var(--font-num);
			font-size: var(--text-ui);
			color: var(--ink-secondary);
		}

		.chamber-party {
			order: 4;
			flex: 1 0 100%;
			display: none;
		}

		.chamber-party.open {
			display: flex;
		}

		.order {
			order: 5;
			flex: 1 0 100%;
			margin: 4px 0 0 4px;
			font-size: var(--text-ui);
		}

		.disclosure {
			padding: 14px 8px 0;
			font-size: var(--text-ui);
		}
	}
</style>
