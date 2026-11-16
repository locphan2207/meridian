<script lang="ts">
	import type { ApiChamber, ApiParty, ApiPoliticiansWindow } from '$lib/data/api';
	import {
		WINDOW_DAYS,
		emptySentence,
		feedSentence,
		isSale,
		longDate,
		matchesMember
	} from '$lib/domain/congressFeed';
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
	 */

	const window = $derived(politicians.window);
	const view = $derived(politicians.get(window));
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
	const house = $derived(view?.chambers.house);
	const senate = $derived(view?.chambers.senate);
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

	const houseTitle = $derived(
		house?.state === 'failed'
			? house.through || trades.length
				? 'House collection has stopped'
				: `House filings could not be read${house.status ? ` · ${house.status}` : ''}`
			: ''
	);
</script>

<!--
	One scroller on a phone, header and filters included — see `ViewScroll`.
	Nothing is pinned here: every control is one flick up the page.
-->
<ViewScroll>
	<!-- The query — the sentence, the member search and the filters — is one
	     island; the feed and its summary are two more below it (#193). -->
	<section class="island query" aria-label="Query">
	<ViewHeader eyebrow="Politicians · Congress · last {span}" {sentence}>
		{#snippet action()}
			<label class="search">
				<span class="search-label">Member</span>
				<input type="search" placeholder="Name, state or district" bind:value={politicians.query} autocomplete="off" />
			</label>
		{/snippet}
	</ViewHeader>

	<div class="filters">
		<Segmented label="Chamber" options={chamberOptions} value={politicians.chamber} onpick={(v) => (politicians.chamber = v)} />
		<Segmented label="Party" options={partyOptions} value={politicians.party} onpick={(v) => (politicians.party = v)} />
		<Segmented label="Trade" options={sideOptions} value={politicians.side} onpick={(v) => (politicians.side = v)} />
		<Segmented label="Window" options={windowOptions} value={window} onpick={(v) => (politicians.window = v)} />
		<span class="order">Newest filing first</span>
	</div>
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
		{:else}
			<div class="body">
				<main class="feed island">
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

					{#if senateAbsent}
						<div class="state">
							<p class="state-line">The Senate’s disclosure site refuses automated reads, so Senate filings are not collected.</p>
							<p class="state-note">
								Its firewall refused this server’s agreement step, and Meridian does not pose as a browser to get
								past it. The feed is the House’s alone.
							</p>
						</div>
					{:else if nothingCollected}
						<div class="state">
							<p class="state-line">Nothing collected yet.</p>
							<p class="state-note">
								{#if view?.durable}
									The House’s periodic transaction reports are read twice a day; the first collection has not run.
								{:else}
									This build keeps filings in memory, not in a database, so the feed fills only once a collection has
									run in this process — and empties when it stops.
								{/if}
							</p>
						</div>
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

					<p class="disclosure">
						From the Periodic Transaction Reports filed with the Clerk of the U.S. House of Representatives. Amounts are
						the ranges the filer ticked. Federal law (5 U.S.C. § 13107(c)) prohibits using these reports for any unlawful
						or commercial purpose other than news dissemination to the general public, to determine anyone’s credit
						rating, or to solicit money.
					</p>
				</main>

				<!-- A House that could not be read leaves nothing to summarise: the
				     panel would draw two em dashes, which say "none", not "failed". -->
				{#if !(house?.state === 'failed' && !trades.length)}
					<div class="aside island">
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
		flex: 0 0 280px;
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}

	.search-label {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.search input {
		height: 32px;
		padding: 0 10px;
		background: var(--raised);
		border: 1px solid var(--ink-rule-soft);
		border-radius: var(--r-field);
		font-size: var(--text-control);
		color: var(--ink-body);
		min-width: 0;
	}

	.search input::placeholder {
		color: var(--ink-caption);
	}

	.filters {
		flex: none;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		padding: 10px 16px;
	}

	.query {
		flex: none;
	}

	.order {
		margin-left: auto;
		font-size: var(--text-small);
		color: var(--ink-caption);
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
		padding: 4px 16px 20px;
	}

	.aside {
		flex: 1 1 280px;
		min-width: 0;
		padding: 16px 16px 20px;
	}

	.notices {
		padding: 12px 0 8px;
	}

	.state {
		margin: 16px 0;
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

	.disclosure {
		margin: 14px 8px 0;
		font-size: var(--text-caption);
		color: var(--ink-caption);
		line-height: 1.5;
		max-width: 96ch;
	}

	/*
	 * Below 768 the table is the phone board's list, edge to edge; the side
	 * panel drops under it, and the order note goes — the list says it.
	 */
	@media (max-width: 767px) {
		.search {
			flex: 1 0 100%;
		}

		/* A field is pressed where it is drawn: 44px on a phone (#209). */
		.search input {
			height: var(--target);
		}

		/*
		 * The placeholder says what the box takes, so the word over it goes —
		 * from the screen, not from a screen reader: it still names the field.
		 */
		.search-label {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip: rect(0 0 0 0);
			white-space: nowrap;
		}

		.filters {
			gap: 6px;
			padding: 8px 16px;
		}

		/* The view scrolls as one (`ViewScroll`); this is its content. */
		.workspace {
			flex: 1 0 auto;
			overflow: visible;
		}

		.order {
			display: none;
		}

		.feed {
			padding: 0 0 16px;
		}

		.notices,
		.state,
		.disclosure {
			margin-left: 16px;
			margin-right: 16px;
		}

		.notices {
			padding-left: 0;
			padding-right: 0;
		}

		.aside {
			padding: 0 16px 24px;
		}
	}
</style>
