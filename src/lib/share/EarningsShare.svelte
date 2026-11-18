<script lang="ts">
	import { earningsUrl, epsFor, flowUnavailable } from '$lib/domain/flowCard';
	import { buildGraph } from '$lib/domain/incomeFlow';
	import { shortFiler } from '$lib/domain/incomeSegments';
	import { earningsHistory } from '$lib/state/earningsHistory.svelte';
	import { income } from '$lib/state/income.svelte';
	import { profile } from '$lib/state/profile.svelte';
	import FlowCard from './FlowCard.svelte';
	import ShareButton from './ShareButton.svelte';

	/**
	 * Share on the Earnings tab (#270): the button, and the income flow's
	 * card in its panel.
	 *
	 * Reads the stores the tab reads — the filed statement, the reported
	 * prints, the profile's logo — and builds the flow with the function the
	 * tab's Flow section builds it with, so the card's graph is the section's.
	 * Where the section draws no flow, the button is disabled with the
	 * section's own reason as its title (`flowUnavailable`). The terminal page
	 * places it in the drawer's tab bar, beside the tab's caption.
	 */
	interface Props {
		symbol: string;
	}

	let { symbol }: Props = $props();

	const record = $derived(income.get(symbol));
	const statement = $derived(record?.statement);
	const pending = $derived(!symbol || (income.pending(symbol) && !record));
	const failure = $derived(record || pending ? undefined : income.failure(symbol)?.message);
	const flow = $derived(statement ? buildGraph(statement, record?.segments) : undefined);
	const unavailable = $derived(flowUnavailable({ pending, failure, absent: record?.absent, flow }));

	const eps = $derived(statement ? epsFor(statement, earningsHistory.get(symbol)?.prints) : undefined);
	const url = $derived(earningsUrl(symbol));
	/** Nasdaq's listed name where the profile has it ("J P Morgan Chase"), else the filer's, shortened as the section shortens it. */
	const company = $derived(shortFiler(profile.get(symbol)?.name ?? record?.filer, symbol));
</script>

<ShareButton
	title="Share {symbol}’s earnings"
	link={url}
	ready={earningsHistory.settled(symbol)}
	note="It is the latest filed quarter, as the Flow section draws it."
	{unavailable}
>
	{#snippet card()}
		{#if statement && flow?.graph}
			<FlowCard
				{symbol}
				{company}
				{statement}
				graph={flow.graph}
				{eps}
				logo={!!profile.get(symbol)?.logo}
				{url}
			/>
		{/if}
	{/snippet}
</ShareButton>
