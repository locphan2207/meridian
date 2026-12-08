<script lang="ts">
	/*
	 * The Plus lock UI (#359) in every state, on fixed copy. Dev only
	 * (`+page.ts`), linked from nowhere, outside the app's frame so nothing
	 * else on the page reads an upstream. Each state is a `section` with a
	 * `data-state` the checks and the screenshots address.
	 *
	 * The free slice drawn here is a stand-in: bracketed placeholders, as on
	 * the canvas, because the real slice is each panel's own answer (#360–#362).
	 */
	import ChartLine from 'phosphor-svelte/lib/ChartLine';
	import Bank from 'phosphor-svelte/lib/Bank';
	import Gavel from 'phosphor-svelte/lib/Gavel';
	import PlusLock from '$lib/plus/PlusLock.svelte';
	import PlusChip from '$lib/ui/PlusChip.svelte';
	import LockedTile from '$lib/ui/LockedTile.svelte';
	import { plus } from '$lib/state/plus.svelte';
	import { session } from '$lib/state/session.svelte';
	import type { LockAction } from '$lib/domain/plusLock';

	const STATES: { state: LockAction; caption: string }[] = [
		{ state: 'trial', caption: 'Signed out, launch offer on' },
		{ state: 'unlock', caption: 'Signed in on Free' },
		{ state: 'join', caption: 'Signed out, no offer' }
	];

	const EARNINGS = {
		question: "How did the tape take NVDA's prints?",
		line: 'The newest report is free. Plus adds the three before it — the surprise, the gap, the week after — and the filed income statement as a flow, from revenue by segment to net profit.'
	};
	const CONGRESS = {
		question: 'What has the House been trading?',
		line: "Every periodic transaction report in 14, 30 or 90 days, read from the Clerk's PDFs — the most active members, the filing delay, and a page for each sitting member with their latest annual holdings."
	};
	const MACRO = {
		question: 'What is the Fed scheduled to do next?',
		line: "Free: the next decision's date and today's target range. Plus: the full meeting calendar, the Committee's median path, the release calendar and the Treasury curve."
	};

	$effect(() => {
		void session.restore();
		plus.load();
	});
</script>

<svelte:head><title>Plus lock UI · dev</title></svelte:head>

{#snippet earningsSlice()}
	<div class="slice">
		<div class="slice-head"><span class="k">Free · the newest print</span><span class="when">Reported [DATE]</span></div>
		<article class="print" aria-label="Newest print (placeholder)">
			<div class="figs">
				<span><span class="k">EPS</span><b>[ACTUAL]</b></span>
				<span><span class="k">Surprise</span><b>[±%]</b></span>
				<span><span class="k">Revenue</span><b>[ACTUAL]</b></span>
			</div>
		</article>
		<div class="tiles">
			<LockedTile label="Print 2" />
			<LockedTile label="Print 3" />
			<LockedTile label="Print 4" />
			<LockedTile label="Income flow" />
		</div>
	</div>
{/snippet}

<main class="page">
	<h1>Plus lock UI <span>#359 · dev only</span></h1>

	<section data-state="chip">
		<h2>PlusChip</h2>
		<div class="card">
			<div class="tabs" data-case="drawer-tabs">
				<span class="tab">Overview</span>
				<span class="tab">Signals</span>
				<span class="tab on">Earnings <PlusChip /></span>
				<span class="tab">Ownership <PlusChip /></span>
				<span class="tab">Notes <PlusChip /></span>
			</div>
			<div class="navrow" data-case="nav">
				<span class="nav"><ChartLine size="1.2em" aria-hidden="true" />Terminal</span>
				<span class="nav"><Bank size="1.2em" aria-hidden="true" />Macro <PlusChip /></span>
				<span class="nav"><Gavel size="1.2em" aria-hidden="true" />Politicians <PlusChip /></span>
			</div>
			<div class="navrow" data-case="dot">
				<span class="dock"><span class="icon"><Bank size={20} aria-hidden="true" /><span class="dot"><PlusChip form="dot" /></span></span>Macro</span>
				<span class="dock"><span class="icon"><Gavel size={20} aria-hidden="true" /><span class="dot"><PlusChip form="dot" /></span></span>Congress</span>
			</div>
		</div>
	</section>

	<section data-state="tile">
		<h2>LockedTile</h2>
		<div class="card">
			<div class="tiles">
				<LockedTile label="Print 2" />
				<LockedTile label="Print 3" />
				<LockedTile label="Print 4" />
				<LockedTile label="Income flow" />
			</div>
		</div>
	</section>

	<section data-state="drawer">
		<h2>LockCard · in a drawer, with its slice (screen 4)</h2>
		{#each STATES as s (s.state)}
			<div class="case" data-case={s.state}>
				<span class="k">{s.caption}</span>
				<PlusLock heading="h3" feature="earnings" state={s.state} {...EARNINGS} slice={earningsSlice} />
			</div>
		{/each}
	</section>

	<section data-state="view">
		<h2>LockCard · on a whole view (screen 5)</h2>
		{#each STATES as s (s.state)}
			<div class="case" data-case={s.state}>
				<span class="k">{s.caption}</span>
				<PlusLock heading="h3" feature="congress" state={s.state} {...CONGRESS} />
			</div>
		{/each}
		<div class="case" data-case="macro">
			<span class="k">Same card · Macro</span>
			<PlusLock heading="h3" feature="macro" state="trial" {...MACRO} />
		</div>
	</section>

	<section data-state="live">
		<h2>LockCard · this reader ({plus.action})</h2>
		<PlusLock heading="h3" feature="ownership" question="Who owns NVDA, and who's been selling?" line="Free: the five largest holders, as filed. Plus: the whole 13F register, its change quarter on quarter, and insiders' Form 4s with plan sales told apart from decisions." />
		<p class="dim">features: [{plus.features.join(', ')}] · billable: {plus.terms?.billable ?? '…'} · offer: {plus.terms?.offer ? 'on' : 'off'}</p>
	</section>
</main>

<style>
	.page {
		height: 100%;
		overflow-y: auto;
		padding: 24px 16px 96px;
		display: grid;
		align-content: start;
		gap: 28px;
		max-width: 1100px;
		margin: 0 auto;
	}

	h1 {
		margin: 0;
		font-family: var(--font-display);
		font-weight: 400;
		font-size: var(--text-page-title);
	}

	h1 span,
	h2,
	.k {
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
		font-weight: 400;
	}

	section {
		display: grid;
		gap: 10px;
	}

	h2 {
		margin: 0;
	}

	.card {
		display: grid;
		gap: 16px;
		padding: 16px;
		border-radius: var(--r-frame);
		background: var(--panel);
		box-shadow: var(--island-ring);
		min-width: 0;
	}

	.case {
		display: grid;
		gap: 6px;
		padding: 12px;
		border-radius: var(--r-frame);
		background: var(--panel);
		box-shadow: var(--island-ring);
		min-width: 0;
	}

	.tabs,
	.navrow {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 20px;
		align-items: center;
	}

	.tab {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 10px 0;
		font-size: var(--text-body);
		color: var(--ink-secondary);
		border-bottom: 3px solid transparent;
	}

	.tab.on {
		color: var(--ink-body);
		font-weight: 600;
		border-bottom-color: var(--accent);
	}

	.nav {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: var(--text-ui);
		color: var(--ink-tertiary);
	}

	.dock {
		display: inline-flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		font-size: var(--text-dock);
		color: var(--ink-secondary);
	}

	.icon {
		position: relative;
		display: flex;
	}

	.dot {
		position: absolute;
		top: 1px;
		right: -6px;
	}

	.tiles {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 8px;
	}

	.slice {
		display: grid;
		gap: 10px;
	}

	.slice-head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 12px;
	}

	.when {
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	.print {
		padding: 16px;
		border-radius: var(--r-control);
		background: var(--panel);
	}

	.figs {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 12px;
	}

	.figs > span {
		display: grid;
		gap: 2px;
	}

	.figs b {
		font-family: var(--font-num);
		font-weight: 400;
		font-size: var(--text-hero-stat);
	}

	.dim {
		margin: 0;
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	@media (max-width: 767px) {
		.figs b {
			font-size: var(--text-figure);
		}

		.tiles {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
