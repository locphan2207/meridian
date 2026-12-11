<script lang="ts">
	/**
	 * One Plus feature, drawn whole from the example data in
	 * `data/samples.ts` — Example Corp (`EXMPL`), made-up holders, insiders
	 * and House members, a 2029–2031 sample year — for
	 * `scripts/plus-shots.mjs` to photograph (`npm run plus:shots`). The
	 * pictures are what a locked feature's showcase frames in a browser window
	 * and a phone (`plus/PlusShowcase`; owner, 11 December 2026: "the
	 * pictures that is like a product advertisement screenshots").
	 *
	 * The features are the app's own components and pages, handed the sample
	 * through their `sample` prop, so a picture is the product as it is drawn
	 * today; with it they read no store, ask for nothing and name no
	 * publisher. This is the only module that imports the sample, so the app's
	 * pages never carry it.
	 *
	 * The frame is the feature's own surface: a drawer tab on the panel, a
	 * view on the desk. `data-shot-frame` is what the script captures.
	 */
	import {
		SAMPLE_EARNINGS,
		SAMPLE_HEADLINE,
		SAMPLE_INCOME,
		SAMPLE_MACRO,
		SAMPLE_NEXT_EARNINGS,
		SAMPLE_NOTES,
		SAMPLE_OWNERSHIP,
		SAMPLE_POLITICIAN,
		SAMPLE_POLITICIANS,
		SAMPLE_SYMBOL,
		sampleBars
	} from '$lib/data/samples';
	import { markSample } from '$lib/plus/sampleContext';
	import EarningsTab from '$lib/terminal/drawer/EarningsTab.svelte';
	import NotesTab from '$lib/terminal/drawer/NotesTab.svelte';
	import OwnershipTab from '$lib/terminal/drawer/OwnershipTab.svelte';
	import MacroPage from '../../../(app)/macro/+page.svelte';
	import FeedPage from '../../../(app)/politicians/+page.svelte';
	import MemberPage from '../../../(app)/politicians/[member]/+page.svelte';

	let { data } = $props();

	markSample();

	const earnings = {
		history: SAMPLE_EARNINGS,
		next: SAMPLE_NEXT_EARNINGS,
		bars: sampleBars(),
		income: SAMPLE_INCOME
	};
	const record = { symbol: SAMPLE_SYMBOL, settled: true, newsSettled: true };
	const tab = $derived(['earnings', 'ownership', 'holders', 'notes'].includes(data.shot));
</script>

<svelte:head>
	<title>Plus shot · {data.shot}</title>
</svelte:head>

<div class="desk">
	<div class="frame" class:tab class:view={!tab} data-shot-frame={data.shot}>
		{#if data.shot === 'earnings'}
			<EarningsTab symbol={SAMPLE_SYMBOL} {record} sample={earnings} />
		{:else if data.shot === 'ownership'}
			<OwnershipTab symbol={SAMPLE_SYMBOL} sample={{ record: SAMPLE_OWNERSHIP, view: 'insider' }} />
		{:else if data.shot === 'holders'}
			<OwnershipTab symbol={SAMPLE_SYMBOL} sample={{ record: SAMPLE_OWNERSHIP, view: 'institutional' }} />
		{:else if data.shot === 'notes'}
			<NotesTab symbol={SAMPLE_SYMBOL} headline={SAMPLE_HEADLINE} sample={{ notes: SAMPLE_NOTES, headline: SAMPLE_HEADLINE }} />
		{:else if data.shot === 'macro'}
			<MacroPage sample={SAMPLE_MACRO} />
		{:else if data.shot === 'politicians'}
			<FeedPage sample={SAMPLE_POLITICIANS} />
		{:else}
			<MemberPage sample={SAMPLE_POLITICIAN} />
		{/if}
	</div>
</div>

<style>
	.desk {
		min-height: 100vh;
		background: var(--desk);
	}

	.frame {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	/* A drawer tab sits on the panel, as in the drawer — to the foot of the
	   picture, when the tab is shorter than its frame. */
	.frame.tab {
		min-height: 100vh;
		background: var(--panel);
	}

	/* A view is its islands on the desk, as in the app's workspace. */
	.frame.view {
		gap: var(--island-gap);
		padding: var(--island-gap);
	}
</style>
