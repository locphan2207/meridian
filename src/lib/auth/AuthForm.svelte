<script lang="ts">
	import Check from 'phosphor-svelte/lib/Check';
	import Field from '$lib/ui/Field.svelte';
	import { auth } from '$lib/state/auth.svelte';

	/** `code` is the reset link's, and only `reset` reads it. */
	let { mode, code = '' }: { mode: 'signin' | 'signup' | 'reset'; code?: string } = $props();

	const isSignup = $derived(mode === 'signup');
	const isReset = $derived(mode === 'reset');
	const title = $derived(
		isReset ? 'Choose a new password' : isSignup ? 'Create your account' : 'Sign in to Meridian'
	);
	const cta = $derived(isReset ? 'Set password' : isSignup ? 'Create account' : 'Sign in');
	const working = $derived(isReset ? 'Saving…' : isSignup ? 'Creating…' : 'Signing in…');
	const busy = $derived(auth.pending ? working : cta);

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (mode === 'reset') void auth.confirmReset(code);
		else void auth.submit(mode);
	}
</script>

<form onsubmit={submit}>
	<header>
		<!-- h2: the editorial panel's headline is the page's h1. -->
		<h2>{title}</h2>
		<!--
			This read "Simulated data · no live brokerage connection." Half of it
			stopped being true: every figure in the app now comes from Cboe, Nasdaq,
			CNN and Stocktwits, and the status chip a route away says so in as many
			words — "no API key, nothing simulated". A disclaimer that understates
			what the product does is still a false disclaimer, and this is the one
			screen whose entire purpose is to be taken at face value.

			The second half is untouched because it is still exactly true: there is
			no auth here and no brokerage behind it. The delay is disclosed rather
			than glossed — the price feed polls every 20 seconds, which is what the
			`DELAYED PX` chip reports.
		-->
		<p class="disclaimer">
			Real market data, delayed · no brokerage connection.
		</p>
	</header>

	<!--
		The server's sentence, rendered verbatim. `field` decides nothing about
		the copy — it is only what marks the input — because a message written
		next to the check that produced it says more than one assembled here
		from a code.
	-->
	{#if auth.error}
		<p class="failure" role="alert">{auth.error}</p>
	{:else if auth.notice}
		<p class="notice" role="status">{auth.notice}</p>
	{/if}

	{#if isSignup}
		<Field label="Full name" placeholder="Ada Lovelace" autocomplete="name" bind:value={auth.fullName} />
	{/if}

	{#if !isReset}
		<Field
			label="Email"
			type="email"
			placeholder="you@desk.com"
			autocomplete="email"
			bind:value={auth.email}
		/>
	{/if}

	<Field
		label={isReset ? 'New password' : 'Password'}
		type={auth.passwordShown ? 'text' : 'password'}
		placeholder="••••••••••"
		autocomplete={isSignup || isReset ? 'new-password' : 'current-password'}
		bind:value={auth.password}
	>
		{#snippet action()}
			<button type="button" class="link" onclick={() => (auth.passwordShown = !auth.passwordShown)}>
				{auth.passwordShown ? 'Hide' : 'Show'}
			</button>
		{/snippet}

		{#snippet hint()}
			{#if isSignup || isReset}
				<span class:met={auth.passwordHintMet}>
					At least 10 characters, one of them not a letter.
				</span>
			{/if}
		{/snippet}
	</Field>

	{#if !isReset}
		<div class="row">
			<label class="checkbox">
				<input type="checkbox" bind:checked={auth.remember} />
				<span class="box" aria-hidden="true">
					{#if auth.remember}<Check size={11} weight="bold" />{/if}
				</span>
				Keep me signed in
			</label>

			{#if !isSignup}
				<button type="button" class="link" onclick={() => auth.requestReset()} disabled={auth.pending}>
					Forgot password?
				</button>
			{/if}
		</div>
	{/if}

	<button type="submit" class="primary" disabled={auth.pending}>{busy}</button>

	{#if isReset}
		<p class="switch">Remembered it? <a href="/signin">Sign in</a></p>
	{:else}
		<div class="divider"><span>or</span></div>

		<!--
			Disabled rather than live, and labelled with why.
		
			The design draws both, and both need a registered client with a third
			party that this project does not have — Google in a later phase, SAML
			behind Identity Platform's multi-tenancy tier. A control that looks
			clickable and does nothing is a lie, and this is the one screen whose
			entire job is to be taken at face value.
		-->
		<div class="providers">
			<button type="button" class="ghost" disabled title="Not yet available">
				Continue with Google
			</button>
			<button type="button" class="ghost" disabled title="Not yet available">Single sign-on</button>
		</div>
		<p class="providers-note">Google and SSO sign-in are not wired up yet.</p>

		<p class="switch">
			{#if isSignup}
				Already have an account? <a href="/signin">Sign in</a>
			{:else}
				New to Meridian? <a href="/signup">Create one</a>
			{/if}
		</p>
	{/if}
</form>

<style>
	form {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	header {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-auth-title);
		font-weight: 400;
		letter-spacing: -0.01em;
	}

	.disclaimer {
		margin: 0;
		font-size: var(--text-lead);
		color: var(--ink-label);
	}

	.failure,
	.notice {
		margin: 0;
		font-size: var(--text-lead);
		line-height: 1.45;
		padding: 10px 12px;
		border-radius: var(--r-field);
		/* `--down` is the palette's negative, and a refused sign-in is exactly
		   that. `color-mix` is what lets a semantic token be tinted without
		   introducing a second literal for the same colour. */
		border: 1px solid color-mix(in oklch, var(--down) 45%, transparent);
		background: color-mix(in oklch, var(--down) 12%, transparent);
		color: inherit;
	}

	.notice {
		border-color: var(--ink-border);
		background: rgb(var(--ink) / 0.05);
		color: var(--ink-label);
	}

	.providers-note {
		margin: -12px 0 0;
		font-size: var(--text-row);
		color: var(--ink-caption);
	}

	.link {
		font-size: var(--text-row);
		color: var(--accent);
	}

	.link:hover {
		color: var(--accent-text);
	}

	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.checkbox {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: var(--text-control);
		cursor: pointer;
	}

	.checkbox input {
		position: absolute;
		opacity: 0;
		width: 0;
		height: 0;
	}

	.box {
		width: 15px;
		height: 15px;
		border-radius: var(--r-pill);
		border: 1px solid var(--ink-border);
		display: grid;
		place-items: center;
		color: var(--desk);
		flex: none;
		transition:
			background var(--dur-hover) var(--ease),
			border-color var(--dur-hover) var(--ease);
	}

	.checkbox input:checked + .box {
		background: var(--accent);
		border-color: var(--accent);
	}

	.checkbox input:focus-visible + .box {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.primary {
		height: 44px;
		border-radius: var(--r-field);
		background: var(--accent);
		color: var(--desk);
		font-size: var(--text-control);
		font-weight: 600;
		transition: background var(--dur-hover) var(--ease);
	}

	.primary:hover {
		background: var(--accent-text);
	}

	.primary:disabled,
	.ghost:disabled,
	.link:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.ghost:disabled:hover {
		background: none;
	}

	.divider {
		display: flex;
		align-items: center;
		gap: 12px;
		color: var(--ink-caption);
		font-size: var(--text-micro);
		letter-spacing: 0.1em;
		text-transform: uppercase;
	}

	.divider::before,
	.divider::after {
		content: '';
		flex: 1;
		height: 1px;
		background: var(--ink-rule-soft);
	}

	.providers {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
	}

	.ghost {
		height: 42px;
		border-radius: var(--r-field);
		border: 1px solid var(--ink-border-soft);
		font-size: var(--text-control);
		transition: background var(--dur-hover) var(--ease);
	}

	.ghost:hover {
		background: rgb(var(--ink) / 0.08);
	}

	.switch {
		margin: 0;
		font-size: var(--text-lead);
		color: var(--ink-label);
	}

	.switch a {
		color: var(--accent);
		text-decoration: none;
	}

	.switch a:hover {
		color: var(--accent-text);
	}

	.met {
		color: var(--up);
	}

	/*
	 * Wherever the type is lifted, each control keeps its words on one line.
	 *
	 * On the lifted type a 360px card no longer holds "Keep me signed in" and
	 * "Forgot password?" side by side, and each broke inside itself; the link
	 * takes its own line instead. The two disabled providers stack, because
	 * "Continue with Google" in half the card was two lines in a 42px button.
	 * From 768 to 1023 the form is half of a two-column card, about 280px
	 * wide at 768, and the same button broke the same way; so the rule is
	 * below 1024, where the lift is, rather than below 768.
	 */
	@media (max-width: 1023px) {
		.row {
			flex-wrap: wrap;
			row-gap: 8px;
		}

		.checkbox,
		.link {
			white-space: nowrap;
		}

		.providers {
			grid-template-columns: 1fr;
		}
	}
</style>
