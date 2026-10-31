<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { session as account } from '$lib/state/session.svelte';

	/**
	 * The avatar, and the account menu it opens.
	 *
	 * Signed out it goes to the sign-in screen. Signed in it shows initials and
	 * opens a menu: who is signed in, then the account's actions, with Sign out
	 * last. It used to sign out on the click itself, with nothing but its
	 * tooltip to say so — a profile icon that ends the session the first time
	 * anyone pokes at it to see whose it is (History, 2026-10-31).
	 *
	 * It stays empty while the session is still `unknown` rather than drawing
	 * the signed-out state first — flashing the wrong identity for the half
	 * second before `/api/me` answers is exactly what that third state exists
	 * to prevent.
	 *
	 * The actions are the ones the client already has: `session.signOut`, plain
	 * and `everywhere`. There is no billing call on the client, so no upgrade or
	 * portal item — an entry that did nothing would be a lie.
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

	async function signOut(everywhere: boolean) {
		close(true);
		await account.signOut(everywhere);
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

	function onWindowPointer(event: PointerEvent) {
		if (shown && root && !root.contains(event.target as Node)) close(false);
	}
</script>

<svelte:window onpointerdown={onWindowPointer} />

<div class="account" bind:this={root}>
	{#if account.signedIn}
		<button
			bind:this={avatar}
			class="avatar named"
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
	{:else}
		<button bind:this={avatar} class="avatar" aria-label={label} title={label} onclick={useAvatar}
		></button>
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
			<button class="item" role="menuitem" tabindex="-1" onclick={() => signOut(true)}
				>Sign out of all devices</button
			>
			<button class="item" role="menuitem" tabindex="-1" onclick={() => signOut(false)}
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

	.avatar.named {
		background: var(--accent);
		color: var(--desk);
		font-size: var(--text-label);
		font-weight: 600;
		letter-spacing: 0.02em;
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
		background: var(--ink-rule);
	}

	.item {
		text-align: left;
		padding: 7px 8px;
		border-radius: var(--r-chip);
		color: var(--ink-secondary);
		transition: background var(--dur-hover) var(--ease);
	}

	.item:hover,
	.item:focus-visible {
		background: var(--ink-hover);
		color: var(--ink-body);
	}
</style>
