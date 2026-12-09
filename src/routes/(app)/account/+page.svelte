<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import AccountNav from '$lib/account/AccountNav.svelte';
	import DataSection from '$lib/account/DataSection.svelte';
	import ListsSection from '$lib/account/ListsSection.svelte';
	import PlanSection from '$lib/account/PlanSection.svelte';
	import PreferencesSection from '$lib/account/PreferencesSection.svelte';
	import ProfileSection from '$lib/account/ProfileSection.svelte';
	import SecuritySection from '$lib/account/SecuritySection.svelte';
	import {
		accountSections,
		sectionFromHash,
		signInReturning,
		type AccountSection
	} from '$lib/domain/accountPage';
	import { notes } from '$lib/state/notes.svelte';
	import { plus } from '$lib/state/plus.svelte';
	import { session } from '$lib/state/session.svelte';

	/**
	 * `/account` — the account page (design/account.md §2), in the shell.
	 *
	 * Islands like the terminal: from 1024 a navigation island beside a content
	 * island; below it one column, each section under its eyebrow, the links a
	 * row above them. Every section is drawn at once and the hash
	 * (`#profile #security #preferences #lists #data`, and `#billing` while
	 * billing is on) is where the page
	 * scrolls to, so a section change is a scroll, never a transition, and a
	 * link can open any one. The open section in the navigation follows the
	 * hash, then the scroll.
	 *
	 * The page is the account's, so it needs one. Signed out it goes to
	 * `/signin?next=` and back after; while `/api/me` is unanswered its rows
	 * are skeletons and the navigation already works; a read that failed is
	 * said in each section with Retry, rather than read as "signed out".
	 *
	 * Leaving on purpose — sign out, delete — holds that redirect (`leaving`)
	 * while the section's operation runs, so the page goes where the action
	 * says rather than to the sign-in form the moment the session flips.
	 */

	let leaving = $state(false);

	const sectionState = $derived<'loading' | 'failed' | 'ready'>(
		session.signedIn ? 'ready' : session.readFailed ? 'failed' : 'loading'
	);

	// Signed in, the reads the sections draw beyond the account's own: the
	// notes index (idempotent and TTL-gated). Signed out, to sign in.
	$effect(() => {
		if (session.signedIn) {
			notes.loadIndex();
			return;
		}
		if (leaving || !session.settled || session.readFailed) return;
		void goto(signInReturning(`/account${page.url.hash}`), { replaceState: true });
	});

	async function leave(go: () => Promise<string | undefined>) {
		leaving = true;
		const to = await go();
		if (to) await goto(to, { replaceState: true });
		else leaving = false;
	}

	const retry = () => void session.retry();

	/* ---- Which section is open ------------------------------------------ */

	// Plan & billing (#365) only while this build sells Plus: with billing off
	// the page, its links and `#billing` are exactly as before.
	const billable = $derived(plus.terms?.billable === true);
	const sections = $derived(accountSections(billable));
	const fromHash = $derived(sectionFromHash(page.url.hash, billable));
	let spied = $state<AccountSection | null>(null);
	const current = $derived(spied ?? fromHash);

	// A new hash is a new choice; the scroll follows it, not the other way.
	$effect(() => {
		void fromHash;
		spied = null;
	});

	// The hash on arrival: the browser's jump ran before the sections were in
	// the document, so it is made again once they are.
	let content = $state<HTMLElement>();
	$effect(() => {
		if (!content || !page.url.hash) return;
		document.getElementById(fromHash)?.scrollIntoView({ block: 'start' });
	});

	/**
	 * After a scroll: the last section whose top has reached the scroller's.
	 * While the hash's own section is still on screen it stays the open one,
	 * so a jump that ends at the bottom of a short page does not move the
	 * selection past what was asked for.
	 */
	function spy(event: Event) {
		const scroller = event.currentTarget as HTMLElement;
		if (scroller.scrollHeight <= scroller.clientHeight) return;
		const box = scroller.getBoundingClientRect();
		const asked = document.getElementById(fromHash)?.getBoundingClientRect();
		if (asked && asked.top >= box.top - 1 && asked.top < box.bottom - 40) {
			spied = null;
			return;
		}
		const top = box.top + 24;
		let at: AccountSection = sections[0].id;
		for (const s of sections) {
			const el = document.getElementById(s.id);
			if (el && el.getBoundingClientRect().top <= top) at = s.id;
		}
		// At the very end the last section is the one being read, however short.
		if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) {
			at = sections[sections.length - 1].id;
		}
		spied = at === fromHash ? null : at;
	}
</script>

<svelte:head><title>Account · Meridian</title></svelte:head>

<div class="account-page" onscroll={spy}>
	<div class="island nav-island">
		<AccountNav {current} {sections} />
	</div>

	<div class="island content" bind:this={content} onscroll={spy}>
		<ProfileSection status={sectionState} onretry={retry} />
		<SecuritySection status={sectionState} onretry={retry} {leave} />
		<PreferencesSection status={sectionState} onretry={retry} />
		<ListsSection status={sectionState} onretry={retry} />
		{#if billable}
			<PlanSection status={sectionState} onretry={retry} />
		{/if}
		<DataSection status={sectionState} onretry={retry} {leave} />
	</div>
</div>

<style>
	/*
	 * Below 1024, one column that scrolls as a whole: the links, then each
	 * section under its eyebrow. From 1024 the navigation island stands beside
	 * the content island, which scrolls inside itself.
	 */
	.account-page {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: var(--island-gap);
		min-width: 0;
		min-height: 0;
		overflow-y: auto;
		overflow-x: hidden;
	}

	.nav-island {
		flex: none;
		min-width: 0;
	}

	.content {
		flex: none;
		display: flex;
		flex-direction: column;
		min-width: 0;
		padding-bottom: 12px;
	}

	@media (max-width: 767px) {
		.account-page {
			gap: 0;
			padding-bottom: var(--dock-clear);
		}
	}

	@media (min-width: 1024px) {
		.account-page {
			flex-direction: row;
			overflow: hidden;
		}

		.nav-island {
			width: 220px;
			align-self: flex-start;
		}

		.content {
			flex: 1;
			max-width: 760px;
			overflow-y: auto;
		}
	}

	/* The page's controls: cyan words for an action, a quiet one beside it. */
	.account-page :global(.action) {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--target);
		padding: 4px 12px;
		border-radius: var(--r-control);
		box-shadow: inset 0 0 0 1px var(--ink-border-soft);
		font-size: var(--text-ui);
		color: var(--accent-text);
		white-space: nowrap;
		transition: box-shadow var(--dur-hover) var(--ease);
	}

	.account-page :global(.action:hover:not(:disabled)) {
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.account-page :global(.action.quiet) {
		color: var(--ink-secondary);
	}

	.account-page :global(.action:disabled) {
		color: var(--ink-caption);
		cursor: default;
	}

	.account-page :global(.input) {
		flex: 1 1 220px;
		min-width: 0;
		min-height: var(--target);
		padding: 6px 10px;
		border-radius: var(--r-field);
		background: var(--desk);
		box-shadow: inset 0 0 0 1px var(--ink-border-soft);
		font-size: var(--text-input);
		color: var(--ink-body);
	}

	.account-page :global(.input:focus) {
		outline: none;
		box-shadow: inset 0 0 0 1px var(--accent);
	}
</style>
