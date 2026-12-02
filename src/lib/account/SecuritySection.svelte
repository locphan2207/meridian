<script lang="ts">
	import { tick } from 'svelte';
	import { sessionLine, signInReturning } from '$lib/domain/accountPage';
	import { session } from '$lib/state/session.svelte';
	import PasswordRow from './PasswordRow.svelte';
	import SectionFrame from './SectionFrame.svelte';
	import SettingRow from './SettingRow.svelte';
	import VerifyBanner from './VerifyBanner.svelte';

	/**
	 * Security (design §4): this session, and every session.
	 *
	 * "Signed in Nov 28, 9:14 PM PST · ends Dec 3" is `ApiUser.authAt` and the
	 * cookie's own expiry (`sessionEndsAt`) on the reader's clock; without the
	 * expiry, the end is left out. Sign out everywhere asks in place —
	 * never a dialog — with Keep focused, so Enter on the button and Enter again
	 * keeps every session: the accident the avatar menu keeps this action off
	 * its list to prevent.
	 *
	 * The password row is `PasswordRow` (#327); the confirm-your-email banner
	 * is #328's and goes here.
	 */
	interface Props {
		status: 'loading' | 'failed' | 'ready';
		onretry: () => void;
		/** Leaves the page: the page holds its signed-out redirect while `go` runs. */
		leave: (go: () => Promise<string | undefined>) => Promise<void>;
	}

	let { status, onretry, leave }: Props = $props();

	const user = $derived(session.user);
	const line = $derived(user ? sessionLine(user.authAt, user.sessionEndsAt) : undefined);

	let asking = $state(false);
	let keep = $state<HTMLButtonElement>();
	let ask = $state<HTMLButtonElement>();

	async function askEverywhere() {
		asking = true;
		await tick();
		keep?.focus();
	}

	async function keepSessions() {
		asking = false;
		await tick();
		ask?.focus();
	}

	function signOut() {
		void leave(async () => {
			await session.signOut();
			return signInReturning('/account#security');
		});
	}

	function signOutEverywhere() {
		void leave(async () => {
			const error = await session.signOut(true);
			if (!error) return signInReturning('/account#security');
			// This browser is signed out either way (the server clears the
			// cookie first); the other devices may not be, and that is said.
			session.notice =
				'You are signed out here, but other devices could not be signed out. Sign in and try again.';
			return '/terminal';
		});
	}
</script>

<SectionFrame id="security" title="Security" {status} rows={2} {onretry}>
	{#if user && line}
		{#if !user.emailVerified}<VerifyBanner {user} />{/if}

		<PasswordRow {user} />

		<SettingRow label="This session" value={line.ends ? `${line.signedIn} · ${line.ends}` : line.signedIn}>
			{#snippet control()}
				<button class="action" onclick={signOut}>Sign out</button>
			{/snippet}
		</SettingRow>

		<SettingRow label="Every session" value="Ends sessions on every device, this one included.">
			{#snippet control()}
				{#if !asking}
					<button class="action" bind:this={ask} onclick={askEverywhere}>Sign out everywhere</button>
				{/if}
			{/snippet}
			{#if asking}
				<div class="confirm" role="group" aria-labelledby="everywhere-ask">
					<p id="everywhere-ask">
						Sign out on every device? This one too. You will need your password to come back.
					</p>
					<div class="buttons">
						<button class="action" bind:this={keep} onclick={keepSessions}>Keep</button>
						<button class="action quiet" onclick={signOutEverywhere}>Sign out everywhere</button>
					</div>
				</div>
			{/if}
		</SettingRow>
	{/if}
</SectionFrame>

<style>
	.confirm {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px 14px;
		border-radius: var(--r-field);
		background: var(--raised);
	}

	.confirm p {
		margin: 0;
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
</style>
