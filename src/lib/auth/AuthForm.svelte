<script lang="ts">
	import { goto } from '$app/navigation';
	import Check from 'phosphor-svelte/lib/Check';
	import Field from '$lib/ui/Field.svelte';
	import { auth } from '$lib/state/auth.svelte';

	let { mode }: { mode: 'signin' | 'signup' } = $props();

	const isSignup = $derived(mode === 'signup');
	const title = $derived(isSignup ? 'Create your account' : 'Sign in to Meridian');
	const cta = $derived(isSignup ? 'Create account' : 'Sign in');

	function submit(event: SubmitEvent) {
		event.preventDefault();
		// No real auth — the design states there's no live brokerage connection.
		goto('/terminal');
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
			than glossed — the price feed polls unless a streaming key is present,
			which is what the `DELAYED PX` chip reports.
		-->
		<p class="disclaimer">
			Real market data, delayed · no brokerage connection.
		</p>
	</header>

	{#if isSignup}
		<Field label="Full name" placeholder="Ada Lovelace" autocomplete="name" bind:value={auth.fullName} />
	{/if}

	<Field
		label="Email"
		type="email"
		placeholder="you@desk.com"
		autocomplete="email"
		bind:value={auth.email}
	/>

	<Field
		label="Password"
		type={auth.passwordShown ? 'text' : 'password'}
		placeholder="••••••••••"
		autocomplete={isSignup ? 'new-password' : 'current-password'}
		bind:value={auth.password}
	>
		{#snippet action()}
			<button type="button" class="link" onclick={() => (auth.passwordShown = !auth.passwordShown)}>
				{auth.passwordShown ? 'Hide' : 'Show'}
			</button>
		{/snippet}

		{#snippet hint()}
			{#if isSignup}
				<span class:met={auth.passwordHintMet}>
					At least 10 characters, one of them not a letter.
				</span>
			{/if}
		{/snippet}
	</Field>

	<div class="row">
		<label class="checkbox">
			<input type="checkbox" bind:checked={auth.remember} />
			<span class="box" aria-hidden="true">
				{#if auth.remember}<Check size={11} weight="bold" />{/if}
			</span>
			Keep me signed in
		</label>

		{#if !isSignup}
			<button type="button" class="link">Forgot password?</button>
		{/if}
	</div>

	<button type="submit" class="primary">{cta}</button>

	<div class="divider"><span>or</span></div>

	<div class="providers">
		<button type="button" class="ghost">Continue with Google</button>
		<button type="button" class="ghost">Single sign-on</button>
	</div>

	<p class="switch">
		{#if isSignup}
			Already have an account? <a href="/signin">Sign in</a>
		{:else}
			New to Meridian? <a href="/signup">Create one</a>
		{/if}
	</p>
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
		font-size: 13px;
		color: var(--ink-label);
	}

	.link {
		font-size: 11.5px;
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
		font-size: 13px;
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
</style>
