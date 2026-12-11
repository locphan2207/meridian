<script lang="ts">
	/*
	 * The Plus lock UI (#359) in every state, on fixed copy. Dev only
	 * (`+page.ts`), linked from nowhere, outside the app's frame so nothing
	 * else on the page reads an upstream. Each state is a `section` with a
	 * `data-state` the checks and the screenshots address.
	 *
	 * The card is drawn alone here: the sample a panel draws under it
	 * (`plus/SamplePreview`, owner, 10 December 2026) is the panel's, and
	 * there is no free slice to stand in for.
	 */
	import ChartLine from 'phosphor-svelte/lib/ChartLine';
	import Bank from 'phosphor-svelte/lib/Bank';
	import Gavel from 'phosphor-svelte/lib/Gavel';
	import PlusLock from '$lib/plus/PlusLock.svelte';
	import PlusChip from '$lib/ui/PlusChip.svelte';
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
		line: 'Each of the last four reports — the surprise, the gap, the week after — and the filed income statement as a flow, from revenue by segment to net profit.'
	};
	const CONGRESS = {
		question: 'What has the House been trading?',
		line: "Every periodic transaction report in 14, 30 or 90 days, read from the Clerk's PDFs — the most active members, the filing delay, and a page for each sitting member with their latest annual holdings."
	};
	const MACRO = {
		question: 'What is the Fed scheduled to do, and what’s out this week?',
		line: 'The target range with EFFR and SOFR, every meeting this year and next, the Committee’s own median path, the release calendar with its figures as they land, and the curve the market trades.'
	};

	$effect(() => {
		void session.restore();
		plus.load();
	});
</script>

<svelte:head><title>Plus lock UI · dev</title></svelte:head>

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

	<section data-state="drawer">
		<h2>LockCard · in a drawer</h2>
		{#each STATES as s (s.state)}
			<div class="case" data-case={s.state}>
				<span class="k">{s.caption}</span>
				<PlusLock heading="h3" feature="earnings" state={s.state} {...EARNINGS} />
			</div>
		{/each}
	</section>

	<section data-state="view">
		<h2>LockCard · on a whole view</h2>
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
		<PlusLock heading="h3" feature="ownership" question="Who owns NVDA, and who's been selling?" line="The whole 13F register, how it moved this quarter, and every insider's Form 4 — with scheduled plan sales told apart from decisions." />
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

	.dim {
		margin: 0;
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}
</style>
