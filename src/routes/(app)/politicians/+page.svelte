<script lang="ts">
	import { viewTitle } from '$lib/domain/pageHead';
	import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
	import type { ApiChamber, ApiParty, ApiPoliticiansWindow } from '$lib/data/api';
	import { WINDOW_DAYS, emptySentence, feedSentence, isSale, longDate, matchesMember } from '$lib/domain/congressFeed';
	import { isRefusal } from '$lib/domain/failure';
	import type { ApiPoliticians } from '$lib/data/api';
	import PlusShowcase from '$lib/plus/PlusShowcase.svelte';
	import ChamberNotice from '$lib/politicians/ChamberNotice.svelte';
	import Segmented from '$lib/politicians/Segmented.svelte';
	import SidePanel from '$lib/politicians/SidePanel.svelte';
	import TradeTable from '$lib/politicians/TradeTable.svelte';
	import { politicians, type SideFilter } from '$lib/state/politicians.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import ViewHeader from '$lib/ui/ViewHeader.svelte';
	import ViewScroll from '$lib/ui/ViewScroll.svelte';

	/**
	 * The Congress view — the fifth workspace: the trades members of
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
	 * ## Plus
	 *
	 * A reader without `congress` is refused `402` before the read, and the
	 * view is the Plus showcase, as on a member page (owner, 11 December
	 * 2026: what the feed is for and product shots of example data,
	 * `PlusShowcase`).
	 *
	 * `sample` is the screenshot's example feed — made-up members, handed in
	 * by `/dev/plus-shots`; the router never passes it. With it the page reads
	 * no store and no filter, asks for nothing and cites no Clerk.
	 */
	let { sample }: { sample?: ApiPoliticians } = $props();

	/** The window the reader asked for, which the load reads. */
	const asked = $derived(politicians.window);
	const view = $derived(sample ?? politicians.get(asked));
	const failure = $derived(sample ? undefined : politicians.failure(asked));
	const refused = $derived(!view && isRefusal(failure));
	/** The window drawn: the reader's, or the example's. */
	const window = $derived(sample ? sample.window : asked);
	const pending = $derived(!sample && politicians.pending(asked));

	// The page starts the load; nothing below triggers a request. `load()` is
	// idempotent and TTL-gated, so this reruns freely — on a window change it
	// asks for the new window, once.
	$effect(() => {
		if (!sample) politicians.load(asked);
	});

	const members = $derived(view?.members ?? {});
	const trades = $derived(view?.trades ?? []);
	const house = $derived(view?.chambers.house);
	const senate = $derived(view?.chambers.senate);
	const days = $derived(WINDOW_DAYS[window]);
	const span = $derived(`${days} days`);

	/** The reader's filters, or none for a screenshot. */
	const chamber = $derived(sample ? 'all' : politicians.chamber);
	const party = $derived(sample ? 'all' : politicians.party);
	const side = $derived(sample ? 'all' : politicians.side);
	const query = $derived(sample ? '' : politicians.query);

	const filtered = $derived(
		trades.filter((t) => {
			if (chamber !== 'all' && t.chamber !== chamber) return false;
			const m = t.member ? members[t.member] : undefined;
			if (party !== 'all' && m?.party !== party) return false;
			if (side === 'purchase' && t.kind !== 'purchase') return false;
			if (side === 'sale' && !isSale(t.kind)) return false;
			return matchesMember(t, m, query);
		})
	);

	const nothingCollected = $derived(
		!!view && house?.state === 'absent' && (senate?.state ?? 'absent') === 'absent'
	);

	const sentence = $derived.by(() => {
		if (view) {
			if (nothingCollected) return 'No congressional trades have been collected yet.';
			if (house?.state === 'failed' && !house.through && !trades.length) {
				return 'House filings could not be read, and the Senate’s are not collected.';
			}
			return feedSentence({ trades, members, since: view.since, chambers: view.chambers });
		}
		if (failure) return 'Congressional trades are unavailable.';
		return 'Reading the latest disclosures…';
	});

	/** The Senate chosen while it is not collected: say so, rather than an empty table. */
	const senateAbsent = $derived(chamber === 'senate' && senate?.state === 'absent');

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
			chamber: chamber === 'all' ? undefined : (chamber as ApiChamber),
			party: party === 'all' ? undefined : party,
			side: side === 'all' ? undefined : side,
			query,
			days
		})
	);
	const filtering = $derived(chamber !== 'all' || party !== 'all' || side !== 'all' || query.trim() !== '');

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
			chamber === 'all' ? undefined : chamberOptions.find((o) => o.value === chamber)?.label,
			party === 'all' ? undefined : party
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

<svelte:head>{#if !sample}<title>{viewTitle('politicians')}</title>{/if}</svelte:head>

<!-- The House's standing, over the feed. -->
{#snippet houseNotice()}
	{#if house?.state === 'failed'}
		<div class="notices">
			<ChamberNotice
				title={houseTitle}
				words={house.message}
				note={house.through
					? `The newest House filing stored is from ${longDate(house.through)}. The rows below are real filings; the feed is short of whatever came after.`
					: 'The Senate is unaffected.'}
				onretry={() => politicians.load(asked, true)}
			/>
		</div>
	{/if}
{/snippet}

{#snippet notCollected()}
	<div class="state">
		<p class="state-line">No congressional disclosures available yet.</p>
		<p class="state-note">
			{#if view?.durable}
				House periodic transaction reports sync twice daily. Recent filings will appear here after the next
				scheduled sync.
			{:else}
				Recent House periodic transaction reports have not been synced yet. Disclosures will appear here once
				the feed populates on its next sync.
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
	{#if refused}
		<!-- Locked: the Plus showcase is the view, as on a member page. -->
		<div class="island refused">
			<PlusShowcase surface="politicians" />
		</div>
	{:else}
	<!-- The headline island: the eyebrow and sentence, aligned cleanly with other views.
	     All filters including the inline member search sit together in the feed toolbar (#519). -->
	<section class="island query" aria-label="Congress">
		<ViewHeader eyebrow="Congress · last {span}" {sentence} />
	</section>

	<div class="workspace">
		{#if !view && failure}
			<div class="feed island">
				<ErrorPanel
					title="Congressional trades are unavailable"
					detail={failure.message}
					onretry={() => politicians.load(asked, true)}
				/>
			</div>
		{:else}
			<div class="body">
				<section class="feed island" aria-label="Disclosed trades">
					<div class="filters">
						<label class="member-search">
							<MagnifyingGlass size={14} class="search-icon" aria-hidden="true" />
							<input
								type="search"
								placeholder="Filter member or state"
								aria-label="Filter by member, state, or district"
								bind:value={politicians.query}
								autocomplete="off"
							/>
						</label>
						<div class="chamber-party" id="chamber-party" class:open={chamberMenu}>
							<Segmented label="Chamber" options={chamberOptions} value={chamber} onpick={(v) => (politicians.chamber = v)} />
							<Segmented label="Party" options={partyOptions} value={party} onpick={(v) => (politicians.party = v)} />
						</div>
						<div class="trade-filter">
							<Segmented label="Trade" options={sideOptions} value={side} onpick={(v) => (politicians.side = v)} />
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

					<!-- A screenshot cites no Clerk: its filings are nobody's. -->
					{#if !sample}{@render disclosure()}{/if}
				</section>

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
	{/if}
</ViewScroll>



<style>
	.query {
		flex: none;
	}

	/* Inline member search inside the filter bar (#519), matching the 32px height
	   of the adjacent Segmented tracks at desktop and the 44px touch floor on phone. */
	.member-search {
		flex: 0 1 186px;
		min-width: 156px;
		display: flex;
		align-items: center;
		gap: 6px;
		height: 32px;
		padding: 0 10px;
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--ink-line);
		border-radius: var(--r-field);
		color: var(--ink-label);
		transition: box-shadow var(--dur-hover) var(--ease);
	}

	.member-search:focus-within {
		box-shadow: inset 0 0 0 1px var(--accent);
		color: var(--ink-secondary);
	}

	.member-search :global(.search-icon) {
		flex: none;
	}

	.member-search input {
		flex: 1;
		min-width: 0;
		height: 100%;
		padding: 0;
		background: transparent;
		border: 0;
		outline: none;
		font-size: var(--text-small);
		color: var(--ink-body);
	}

	.member-search input::placeholder {
		color: var(--ink-label);
	}

	/* At the top of the table's island: inline member search, chamber, party,
	 * trade, window, and the order at the right. The row wraps cleanly. */
	.filters {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		padding: 0 6px 12px;
	}

	.chamber-party {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.menu {
		display: none;
	}

	.order {
		margin-left: auto;
		font-size: var(--text-small);
		color: var(--ink-label);
		white-space: nowrap;
	}

	.workspace {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		overflow-y: auto;
		background: var(--seam);
	}

	.body {
		flex: 1 0 auto;
		display: flex;
		flex-wrap: wrap;
		align-items: stretch;
		gap: var(--island-gap);
		background: var(--seam);
	}

	.feed {
		flex: 999 1 720px;
		min-width: 0;
		padding: 12px 10px 16px;
		background: var(--panel);
	}

	.aside {
		flex: 1 1 260px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		background: var(--panel);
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
		padding: 4px 12px;
		border-radius: var(--r-control);
		border: 1px solid var(--accent);
		color: var(--accent-text);
		transition: background var(--dur-hover) var(--ease);
	}

	.clear:hover {
		background: var(--accent-hover);
	}

	/* Locked: the Plus showcase, scrolling here from
	   768, where the view itself does not scroll. */
	.refused {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 16px;
	}

	@media (min-width: 768px) {
		.refused {
			flex: 0 1 auto;
			min-height: 0;
			overflow-y: auto;
		}
	}

	/* Word for word, at the caption step or larger, about 96 characters a line. */
	.disclosure {
		margin: 0;
		padding: 14px 12px 0;
		border-top: 1px solid var(--ink-line-faint);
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
	 * Every control is 44px or taller, and the inline member search field sits
	 * full-width at the head of the filter bar.
	 */
	@media (max-width: 767px) {
		/* The view scrolls as one (`ViewScroll`); this is its content. */
		.workspace {
			flex: 1 0 auto;
			overflow: visible;
			background: var(--panel);
		}

		.body {
			flex: none;
			background: var(--panel);
		}

		.feed {
			padding: 12px 8px 16px;
		}

		.filters {
			padding: 0 4px 12px;
		}

		.member-search {
			order: 0;
			flex: 1 0 100%;
			min-width: 0;
			height: 44px;
			padding: 0 12px;
		}

		.member-search input {
			font-size: var(--text-input);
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
			box-shadow: inset 0 0 0 1px var(--ink-line);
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
