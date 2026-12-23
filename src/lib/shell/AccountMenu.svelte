<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { isSettingsShortcut, settingsHint } from '$lib/domain/accountPage';
	import { accountExport } from '$lib/state/accountExport.svelte';
	import { session as account } from '$lib/state/session.svelte';

	/**
	 * The avatar, and the account menu it opens.
	 *
	 * Signed out it is a "Sign in" button to the sign-in screen. Signed in it shows initials and
	 * opens a menu: who is signed in, then Sign out. It used to sign out on the click itself, with nothing but its
	 * tooltip to say so — a profile icon that ends the session the first time
	 * anyone pokes at it to see whose it is (History, 2026-10-31).
	 *
	 * It is an empty circle, with nothing to press, while the session is still `unknown` rather than drawing
	 * the signed-out state first — flashing the wrong identity for the half
	 * second before `/api/me` answers is exactly what that third state exists
	 * to prevent.
	 *
	 * Three items: Account settings (⌘ , — Ctrl , off a Mac — opens it from
	 * anywhere in the app, design/account.md Decision 11), Download your data
	 * (the same download as the account page's row, saved from wherever the
	 * reader is: `state/accountExport.svelte.ts`), and Sign out, last. There is
	 * one tier and no billing call on the client, so no upgrade or portal item
	 * — an entry that did nothing would be a lie. Sign out everywhere is left
	 * off on purpose and lives on the account page, confirmed in place: focus
	 * lands on the first item here, so if it were on the menu Enter on the
	 * avatar and Enter again could end every session the account has — the
	 * accidental sign-out this menu exists to prevent, made worse. The first
	 * item is Account settings, so Enter-Enter opens a page and ends nothing,
	 * and Sign out stays the only way to end a session from the menu.
	 *
	 * No animation on open. The ⌘K panel's open animation was removed under
	 * "Animation is rare and specified", and a menu is a click acknowledged.
	 *
	 * The menu follows the menu-button pattern: focus moves to the first item
	 * on open, arrows and Home/End move between items, Escape closes it and
	 * hands focus back to the avatar, and Tab closes it and carries on, so
	 * nothing traps the keyboard.
	 */
	const initials = $derived(account.user?.initials ?? '');
	const label = $derived(
		account.signedIn ? `Account — signed in as ${account.user?.email ?? ''}` : 'Sign in'
	);

	let open = $state(false);
	let root = $state<HTMLElement>();
	let avatar = $state<HTMLButtonElement>();
	let menu = $state<HTMLElement>();

	// Signed out from anywhere else — another tab's 401, a deleted account —
	// the menu has nothing left to describe.
	const shown = $derived(open && account.signedIn);

	const items = () => [...(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

	function close(refocus: boolean) {
		open = false;
		if (refocus) avatar?.focus();
	}

	async function useAvatar() {
		if (!account.signedIn) {
			await goto('/signin');
			return;
		}
		open = !open;
		if (open) {
			await tick();
			items()[0]?.focus();
		}
	}

	// A failure started from the menu would have nowhere to say so; the
	// account page's row says it in place, so the reader is taken there.
	async function downloadData() {
		close(true);
		if (!(await accountExport.download())) await goto('/account#data');
	}

	async function signOut() {
		close(true);
		await account.signOut();
	}

	function onMenuKey(event: KeyboardEvent) {
		const all = items();
		const at = all.indexOf(document.activeElement as HTMLElement);
		const move = (to: number) => {
			event.preventDefault();
			all[(to + all.length) % all.length]?.focus();
		};

		if (event.key === 'ArrowDown') move(at + 1);
		else if (event.key === 'ArrowUp') move(at - 1);
		else if (event.key === 'Home') move(0);
		else if (event.key === 'End') move(all.length - 1);
		else if (event.key === 'Escape') {
			event.preventDefault();
			close(true);
		} else if (event.key === 'Tab') close(false);
	}

	const platform = typeof navigator === 'undefined' ? undefined : navigator.platform;
	const hint = settingsHint(platform);

	// ⌘ , from anywhere in the app. Signed out the page sends the reader to
	// sign in and back, so the shortcut does not need to know.
	function onDocumentKey(event: KeyboardEvent) {
		if (!isSettingsShortcut(event, platform)) return;
		event.preventDefault();
		if (open) close(false);
		void goto('/account');
	}

	function onWindowPointer(event: PointerEvent) {
		if (shown && root && !root.contains(event.target as Node)) close(false);
	}
</script>

<svelte:window onpointerdown={onWindowPointer} />
<svelte:document onkeydown={onDocumentKey} />

<div class="account" bind:this={root}>
	{#if account.signedIn}
		<button
			bind:this={avatar}
			class="avatar named target"
			aria-label={label}
			title={label}
			aria-haspopup="menu"
			aria-expanded={shown}
			aria-controls="account-menu"
			onclick={useAvatar}
			onkeydown={(event) => {
				if (event.key === 'Escape' && shown) close(true);
			}}>{initials}</button
		>
	{:else if account.settled}
		<!-- Signed out, it says what it does (#189): an empty 22px circle with
		     only a tooltip to name it was neither a word nor a target. -->
		<button bind:this={avatar} class="signin target" onclick={useAvatar}>Sign in</button>
	{:else}
		<!-- Not known yet: the circle's place held, with nothing to press. -->
		<span class="avatar" aria-hidden="true"></span>
	{/if}

	{#if shown}
		<div
			bind:this={menu}
			id="account-menu"
			class="menu"
			role="menu"
			tabindex="-1"
			aria-label="Account, signed in as {account.user?.email ?? ''}"
			onkeydown={onMenuKey}
		>
			<!-- The menu's own name carries the address; this is its picture. -->
			<div class="who" aria-hidden="true">
				<span class="caption">Signed in as</span>
				<span class="email" title={account.user?.email}>{account.user?.email}</span>
			</div>
			<div class="rule" role="separator"></div>
			<a
				class="item"
				role="menuitem"
				tabindex="-1"
				href="/account"
				aria-keyshortcuts={hint === '⌘ ,' ? 'Meta+,' : 'Control+,'}
				onclick={() => close(false)}
				>Account settings<kbd class="hint">{hint}</kbd></a
			>
			<button class="item" role="menuitem" tabindex="-1" onclick={() => void downloadData()}
				>Download your data</button
			>
			<div class="rule" role="separator"></div>
			<button class="item" role="menuitem" tabindex="-1" onclick={signOut}
				>Sign out</button
			>
		</div>
	{/if}
</div>

<style>
	.account {
		position: relative;
		flex: none;
	}

	.avatar {
		width: 22px;
		height: 22px;
		border-radius: 50%;
		background: var(--hairline);
		/* Grid rather than block: it holds initials now, and they centre. */
		display: grid;
		place-items: center;
		transition: background var(--dur-hover) var(--ease);
	}

	.signin {
		height: 24px;
		padding: 0 10px;
		display: grid;
		place-items: center;
		border: 1px solid var(--ink-line-strong);
		border-radius: var(--r-control);
		color: var(--ink-body);
		font-size: var(--text-row);
		white-space: nowrap;
		transition: border-color var(--dur-hover) var(--ease);
	}

	/* Ink, outline and hover both (#446 A2). */
	.signin:hover {
		border-color: var(--ink-mark);
	}

	/* Below 1024 the words alone: the outline's room is what the bar lacks
	   at 768, and `.target` gives the press its 44px all the same. */
	@media (max-width: 1023px) {
		.signin {
			padding: 0;
			border-color: transparent;
			font-size: var(--text-micro);
		}
	}

	/* A 44px button on a phone (#209), drawn at the size it is pressed at,
	   and at the micro size beside the session word (`StatusCluster`): the pair
	   at the row size was 21px wider than a 360px bar when the word was
	   "After-Hours". */
	@media (max-width: 767px) {
		.signin {
			height: var(--target);
			padding: 0 4px;
		}
	}

	.avatar.named {
		background: var(--accent);
		color: var(--desk);
		font-size: var(--text-label);
		font-weight: 600;
		letter-spacing: 0.02em;
	}

	/* From 768 to 1023 the search magnifier sits beside the avatar (#203), and
	   the two 44px presses overlapped across the cluster's 6px gap: the
	   magnifier's was 35 wide. 9px more clears the avatar's 11px overhang and
	   the magnifier's 4. Below 768 the session word is its neighbour, as before. */
	@media (min-width: 768px) and (max-width: 1023px) {
		.avatar.named {
			margin-left: 8px;
		}
	}

	/* Anchored to the avatar's right edge, which sits the top bar's padding in
	   from the viewport's, so the right edge holds at every width; the width is
	   capped so the left edge does too at 360. */
	.menu {
		position: absolute;
		top: calc(100% + 10px);
		right: 0;
		z-index: 10;
		width: min(260px, calc(100vw - 28px));
		padding: 6px;
		display: flex;
		flex-direction: column;
		background: var(--overlay);
		border-radius: var(--r-control);
		box-shadow: var(--overlay-shadow);
		font-size: var(--text-ui);
	}

	.who {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 6px 8px 8px;
		min-width: 0;
	}

	.caption {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.email {
		color: var(--ink-body);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.rule {
		height: 1px;
		margin: 0 2px 4px;
		background: var(--ink-line);
	}

	.item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		text-align: left;
		text-decoration: none;
		padding: 8px 8px;
		border-radius: var(--r-chip);
		color: var(--ink-secondary);
		transition: background var(--dur-hover) var(--ease);
	}

	.item:hover,
	.item:focus-visible {
		background: var(--ink-hover);
		color: var(--ink-body);
	}

	.hint {
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	.item + .rule {
		margin-top: 4px;
	}
</style>
