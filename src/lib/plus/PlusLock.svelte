<script lang="ts">
	/**
	 * The lock card wired to the reader (#359): `ui/LockCard` with the button
	 * this reader is offered, from `state/plus`. What a panel draws, and all
	 * it draws, where its route answered `locked` or `402` (owner, 10 December
	 * 2026: the whole feature is locked); the copy is the panel's.
	 *
	 * - `unlock` and `join` open the upgrade sheet for this feature
	 *   (`plus.openSheet`, the upgrade sheet #364 mounts in the app layout).
	 * - `trial` is a link to sign-up with the offer's line, and back to this
	 *   page and tab after (`trialHref`); the server starts the trial on the
	 *   new account (#366).
	 *
	 * While it is mounted the launch offer's corner card stays away: it is
	 * never drawn over a lock (`offer.lockShown`).
	 *
	 * `state` overrides the reader's own, for the dev showcase alone — a panel
	 * never passes it.
	 */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import type { PlusFeature } from '$lib/data/api';
	import { LOCK_BUTTONS, PLANS_HREF, trialHref, type LockAction } from '$lib/domain/plusLock';
	import { returnFrom } from '$lib/domain/upgrade';
	import { offer } from '$lib/state/offer.svelte';
	import { plus } from '$lib/state/plus.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { terminal } from '$lib/state/terminal.svelte';
	import LockCard, { type LockCardAction } from '$lib/ui/LockCard.svelte';

	interface Props {
		feature: PlusFeature;
		question: string;
		line: string;
		heading?: 'h2' | 'h3';
		state?: LockAction;
	}

	let { feature, question, line, heading, state }: Props = $props();

	const shown = $derived(state ?? plus.action);
	const button = $derived(LOCK_BUTTONS[shown]);
	const action = $derived<LockCardAction>(
		shown === 'trial'
			? { label: button.label, href: trialHref(returnFrom(page.url.pathname, selection.symbol, terminal.tab)) }
			: { label: button.label, onclick: () => plus.openSheet(feature) }
	);

	onMount(() => offer.lockShown());
</script>

<LockCard
	{question}
	{line}
	{action}
	secondary={{ label: "What's in Plus", href: PLANS_HREF }}
	note={button.note}
	{heading}
/>
