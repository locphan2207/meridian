<script lang="ts">
	import Check from 'phosphor-svelte/lib/Check';
	import Gift from 'phosphor-svelte/lib/Gift';
	import Field from '$lib/ui/Field.svelte';
	import PasswordHint from './PasswordHint.svelte';
	import { signupOffer } from '$lib/domain/offer';
	import { auth } from '$lib/state/auth.svelte';
	import { plus } from '$lib/state/plus.svelte';
	import { session } from '$lib/state/session.svelte';

	/** `code` is the reset link's, and only `reset` reads it. */
	let { mode, code = '' }: { mode: 'signin' | 'signup' | 'reset'; code?: string } = $props();

	const isSignup = $derived(mode === 'signup');
	const isReset = $derived(mode === 'reset');
	const title = $derived(
		isReset ? 'Choose a new password' : isSignup ? 'Create your account' : 'Sign in to Meridian'
	);
	// The launch offer's box (#366, screen 10): signed out, while the terms
	// carry the offer. The dates are today's and the reader's.
	const offer = $derived(
		isSignup && !session.signedIn && plus.terms?.offer ? signupOffer(plus.terms.offer, Date.now()) : undefined
	);
	const cta = $derived(
		isReset ? 'Set password' : isSignup ? (offer?.button ?? 'Create account') : 'Sign in'
	);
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
		<a class="back target" href="/terminal">← Back to terminal</a>
		<!-- h2: the brand panel's headline is the page's h1. -->
		<h2>{title}</h2>
		<!--
			This read "Simulated data · no live brokerage connection." Half of it
			stopped being true: every figure in the app now comes from Nasdaq, CNN
			and Stocktwits, and the status chip a route away says so in as many
			words — "no API key, nothing simulated". A disclaimer that understates
			what the product does is still a false disclaimer, and this is the one
			screen whose entire purpose is to be taken at face value.

			The second half is untouched because it is still exactly true: there is
			no auth here and no brokerage behind it. The delay is disclosed rather
			than glossed — the terminal states each price's time and its refresh
			interval beside it.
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

	{#if offer}
		<div class="offer" role="note">
			<Gift size={18} aria-hidden="true" />
			<div class="offer-words">
				<strong>{offer.title}</strong>
				<span>{offer.text}</span>
			</div>
		</div>
	{/if}

	{#if isSignup}
		<Field
			label="Name · optional"
			placeholder="What should we call you?"
			autocomplete="name"
			bind:value={auth.fullName}
		/>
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
		{#snippet suffix()}
			<button
				type="button"
				class="reveal"
				aria-label={auth.passwordShown ? 'Hide characters' : 'Show characters'}
				aria-pressed={auth.passwordShown}
				onclick={() => (auth.passwordShown = !auth.passwordShown)}
			>
				{auth.passwordShown ? 'Hide' : 'Show'}
			</button>
		{/snippet}

		{#snippet hint()}
			{#if isSignup || isReset}
				<PasswordHint password={auth.password} />
			{/if}
		{/snippet}
	</Field>

	{#if !isReset}
		<div class="row">
			<label class="checkbox">
				<input type="checkbox" bind:checked={auth.remember} />
				<span class="box" aria-hidden="true">
					{#if auth.remember}<Check size={12} weight="bold" />{/if}
				</span>
				Keep me signed in
			</label>

			{#if !isSignup}
				<button type="button" class="link target" onclick={() => auth.requestReset()} disabled={auth.pending}>
					Forgot password?
				</button>
			{/if}
		</div>
	{/if}

	<button type="submit" class="primary" disabled={auth.pending}>{busy}</button>

	{#if isReset}
		<p class="switch">Remembered it? <a href="/signin">Sign in</a></p>
	{:else}
		<p class="switch">
			{#if isSignup}
				Already have an account? <a href="/signin">Sign in</a>
			{:else}
				New to Meridian? <a href="/signup">Create an account</a>
			{/if}
		</p>
		<!--
			Meridian has Free and Plus, and Plus is bought, never a reason to
			sign in. The note promises only what is free signed out (the
			terminal, map and Signal Read; CLAUDE.md, Billing) and what any
			account adds: the watchlist and the view, kept server-side. It
			names no side of the screen: on a phone the brand panel is below
			the form.
		-->
		<p class="aside">
			The terminal, map, and Signal Read are open without an account. Signing in keeps your
			watchlist and your view across devices.
		</p>
	{/if}
</form>

<style>
	/* The launch offer's box: a hairline on `--panel`, the icon in the words' ink, no accent fill (#426). */
	.offer {
		display: flex;
		gap: 12px;
		padding: 14px;
		border-radius: var(--r-control);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--ink-line-strong);
		color: var(--ink-secondary);
	}

	.offer :global(svg) {
		flex: none;
		margin-top: 1px;
	}

	.offer-words {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
		color: var(--ink-body);
		font-size: var(--text-control);
	}

	.offer-words strong {
		font-weight: 600;
	}

	.offer-words span {
		font-size: var(--text-ui);
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	form {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	header {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin-bottom: 12px;
	}

	.back {
		align-self: flex-start;
		display: inline-flex;
		align-items: center;
		margin-bottom: 8px;
		font-size: var(--text-row);
		color: var(--ink-secondary);
		text-decoration: none;
		transition: color var(--dur-hover) var(--ease);
	}

	.back:hover {
		color: var(--ink-body);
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
		border-color: var(--ink-line-strong);
		background: var(--panel);
		color: var(--ink-secondary);
	}

	/* The page's accent stays restrained on the primary action and checked box (#520);
	   secondary links stay ink, brightening under the pointer. */
	.link {
		font-size: var(--text-row);
		color: var(--ink-secondary);
	}

	.link:hover {
		color: var(--ink-body);
	}

	/* Inline password visibility toggle inside Field's trailing `.suffix` slot (#520). */
	.reveal {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: var(--target);
		min-height: var(--target);
		height: 36px;
		padding: 0 10px;
		border-radius: var(--r-control);
		font-size: var(--text-row);
		font-weight: 500;
		color: var(--ink-secondary);
		transition:
			color var(--dur-hover) var(--ease),
			background-color var(--dur-hover) var(--ease);
	}

	.reveal:hover {
		color: var(--ink-body);
		background-color: var(--surface-hover);
	}

	.reveal:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
	}

	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.checkbox {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 10px;
		min-height: var(--target);
		font-size: var(--text-control);
		color: var(--ink-body);
		cursor: pointer;
		user-select: none;
	}

	.checkbox input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		appearance: none;
		cursor: pointer;
	}

	.box {
		width: 18px;
		height: 18px;
		border-radius: var(--r-tag);
		background: var(--raised);
		border: 1px solid var(--hairline);
		box-shadow: inset 0 1px 0 rgb(var(--ink) / 0.05);
		display: grid;
		place-items: center;
		color: var(--accent-text);
		flex: none;
		transition:
			background-color var(--dur-hover) var(--ease),
			border-color var(--dur-hover) var(--ease),
			box-shadow var(--dur-hover) var(--ease);
	}

	.checkbox:hover .box {
		background: var(--surface-hover);
		border-color: var(--ink-line-strong);
	}

	.checkbox input:checked + .box {
		background: color-mix(in srgb, var(--accent) 16%, var(--raised));
		border-color: var(--accent);
		box-shadow: inset 0 1px 0 rgb(var(--accent-rgb) / 0.28);
	}

	.checkbox:hover input:checked + .box {
		background: color-mix(in srgb, var(--accent) 22%, var(--raised));
	}

	.checkbox input:focus-visible + .box {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	/*
	 * Obsidian primary CTA (#520): restrained `--raised` slate plate with a
	 * subtle accent sheen, top specular rim, and crisp `--accent` hairline
	 * border in place of a flat bright cyan fill. Explicit `background-color`
	 * stays set alongside the gradient so WCAG contrast audits resolve cleanly
	 * in both Obsidian Night and Daylight Broadsheet.
	 */
	.primary {
		height: 48px;
		margin-top: 4px;
		border-radius: var(--r-control);
		background-color: var(--raised);
		background-image: linear-gradient(
			180deg,
			rgb(var(--accent-rgb) / 0.16) 0%,
			rgb(var(--accent-rgb) / 0.06) 100%
		);
		border: 1px solid rgb(var(--accent-rgb) / 0.72);
		box-shadow:
			inset 0 1px 0 rgb(var(--accent-rgb) / 0.34),
			inset 0 -1px 0 rgb(var(--ink) / 0.05);
		color: var(--ink-body);
		font-size: var(--text-control);
		font-weight: 600;
		letter-spacing: 0.005em;
		transition:
			background-color var(--dur-hover) var(--ease),
			border-color var(--dur-hover) var(--ease),
			box-shadow var(--dur-hover) var(--ease);
	}

	.primary:hover:not(:disabled) {
		background-color: var(--surface-hover);
		background-image: linear-gradient(
			180deg,
			rgb(var(--accent-rgb) / 0.24) 0%,
			rgb(var(--accent-rgb) / 0.12) 100%
		);
		border-color: var(--accent);
		box-shadow:
			inset 0 1px 0 rgb(var(--accent-rgb) / 0.45),
			0 0 0 1px rgb(var(--accent-rgb) / 0.2);
	}

	.primary:active:not(:disabled) {
		background-color: var(--surface-active);
		box-shadow: inset 0 1px 2px rgb(var(--ink) / 0.08);
	}

	.primary:disabled,
	.link:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.switch {
		margin: 0;
		font-size: var(--text-lead);
		color: var(--ink-label);
	}

	/* Body ink, underlined, inside a sentence in label ink. */
	.switch a {
		color: var(--ink-body);
		text-decoration: underline;
		text-decoration-color: var(--ink-line-strong);
	}

	.switch a:hover {
		text-decoration-color: var(--ink-body);
	}

	.aside {
		margin: 8px 0 0;
		padding-top: 20px;
		border-top: 1px solid var(--seam);
		font-size: var(--text-small);
		line-height: 1.5;
		color: var(--ink-label);
	}

	/*
	 * Wherever the type is lifted, each control keeps its words on one line.
	 *
	 * On the lifted type a 360px card no longer holds "Keep me signed in" and
	 * "Forgot password?" side by side, and each broke inside itself; the link
	 * takes its own line instead.
	 * From 768 to 1023 the form is half of a two-column card, about 280px
	 * wide at 768, and the row broke the same way; so the rule is below 1024,
	 * where the lift is, rather than below 768.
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
	}
</style>
