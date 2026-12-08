<script lang="ts">
	/**
	 * The lock card wired to the reader (#359): `ui/LockCard` with the button
	 * this reader is offered, from `state/plus`. What #360–#362 put where a
	 * panel answered `preview` or `402`; the copy and the slice are theirs.
	 *
	 * - `unlock` and `join` open the upgrade sheet for this feature
	 *   (`plus.openSheet`, which goes to `/plus` until #364 builds the sheet).
	 * - `trial` is a link to sign-up, with the offer's line; #366 carries the
	 *   offer through it.
	 *
	 * `state` overrides the reader's own, for the dev showcase alone — a panel
	 * never passes it.
	 */
	import type { Snippet } from 'svelte';
	import type { PlusFeature } from '$lib/data/api';
	import { LOCK_BUTTONS, PLANS_HREF, TRIAL_HREF, type LockAction } from '$lib/domain/plusLock';
	import { plus } from '$lib/state/plus.svelte';
	import LockCard, { type LockCardAction } from '$lib/ui/LockCard.svelte';

	interface Props {
		feature: PlusFeature;
		question: string;
		line: string;
		slice?: Snippet;
		heading?: 'h2' | 'h3';
		state?: LockAction;
	}

	let { feature, question, line, slice, heading, state }: Props = $props();

	const shown = $derived(state ?? plus.action);
	const button = $derived(LOCK_BUTTONS[shown]);
	const action = $derived<LockCardAction>(
		shown === 'trial'
			? { label: button.label, href: TRIAL_HREF }
			: { label: button.label, onclick: () => plus.openSheet(feature) }
	);
</script>

<LockCard
	{question}
	{line}
	{action}
	secondary={{ label: "What's in Plus", href: PLANS_HREF }}
	note={button.note}
	{slice}
	{heading}
/>
