<script lang="ts">
	/**
	 * `/plus/welcome?return=…` — Stripe's `success_url` (#364; canvas screen
	 * 3, states C, D and F).
	 *
	 * **Reaching this page proves nothing and grants nothing.** Anyone can type
	 * the address. The page asks `/api/me` — one second, then every two — until
	 * the subscription the signed webhook wrote entitles (`welcomeState`), and
	 * only then says "You're on Plus." After about a minute without it, F says
	 * so while it keeps asking, more slowly, for a quarter of an hour.
	 *
	 * It never starts a checkout, so refreshing it cannot charge anyone, and
	 * leaving it is fine: Plus switches on when the webhook lands whether or not
	 * anyone is watching. When it does, the session takes the fresh account
	 * (`adoptRefreshed`), so "Back to NVDA · Earnings" lands on the tab that was
	 * locked, now open — the tab kept for the round trip where it has no route.
	 *
	 * Billing off there is nothing to wait for: the page goes straight back.
	 */
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Check from 'phosphor-svelte/lib/Check';

	import { isApiError, type ApiAccount } from '$lib/data/api';
	import { loadAccount } from '$lib/data/account';
	import { signInReturning } from '$lib/domain/accountPage';
	import { LATE_AFTER_MS, nextPollDelay, renewalLine, returnLabel, welcomeReturn, welcomeState, type WelcomeState } from '$lib/domain/upgrade';
	import { plus } from '$lib/state/plus.svelte';
	import { session } from '$lib/state/session.svelte';
	import { TAB_LABELS, terminal, type TabId } from '$lib/state/terminal.svelte';
	import ViewScroll from '$lib/ui/ViewScroll.svelte';

	const back = $derived(welcomeReturn(page.url.searchParams));
	const kept = $derived(plus.peekReturn(back));
	const label = $derived(returnLabel(back, kept?.tab));

	let phase = $state<WelcomeState>('waiting');
	let account = $state<ApiAccount | null>(null);
	let signedOut = $state(false);

	const renewal = $derived(renewalLine(account?.subscription));

	// Billing off: nothing sells, so nothing to wait on.
	$effect(() => {
		if (plus.terms && !plus.terms.billable) void goto(back, { replaceState: true });
	});

	// Job 2: the page's one read, asked on a bounded schedule until it answers.
	$effect(() => {
		const started = Date.now();
		let attempt = 0;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let stopped = false;

		const ask = async () => {
			const loaded = await loadAccount();
			if (stopped) return;
			const elapsed = Date.now() - started;
			if (loaded === null) {
				signedOut = true;
				return;
			}
			if (!isApiError(loaded)) {
				account = loaded;
				phase = welcomeState(loaded.subscription, elapsed);
				if (phase === 'confirmed') {
					session.adoptRefreshed(loaded);
					return;
				}
			} else if (elapsed >= LATE_AFTER_MS) {
				phase = 'late';
			}
			schedule();
		};

		const schedule = () => {
			const delay = nextPollDelay(attempt++, Date.now() - started);
			if (delay !== undefined) timer = setTimeout(ask, delay);
		};

		schedule();
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});

	function goBack(event: MouseEvent) {
		event.preventDefault();
		const pending = plus.takeReturn(back);
		if (pending?.tab && pending.tab in TAB_LABELS) terminal.selectTab(pending.tab as TabId);
		void goto(back);
	}
</script>

<svelte:head><title>Meridian Plus · Meridian</title></svelte:head>

<ViewScroll>
	<div class="island">
	<section class="welcome" data-state={phase} aria-live="polite">
		{#if signedOut}
			<span class="cap">Meridian Plus</span>
			<h1 class="title">Sign in to see your plan</h1>
			<p class="line">Plus lives on the account that paid for it.</p>
			<a class="btn primary" href={signInReturning(page.url.pathname + page.url.search)}>Sign in</a>
		{:else if phase === 'confirmed'}
			<!-- D · Active -->
			<span class="cap accent">Meridian Plus</span>
			<h1 class="title big">You're on Plus.</h1>
			<p class="line">
				{#if account?.user.email}Receipt sent to {account.user.email}.{/if}
				{#if renewal}{renewal}{/if}
			</p>
			<a class="btn primary" href={back} onclick={goBack}>Back to {label}</a>
			<a class="btn outline" href="/account#billing">Plan &amp; billing</a>
		{:else if phase === 'late'}
			<!-- F · Still waiting after a minute -->
			<span class="cap">Meridian Plus</span>
			<h1 class="title">Stripe hasn't confirmed yet</h1>
			<p class="line">
				Your payment went through on Stripe's side. Plus turns on as soon as Stripe tells us — we keep
				checking, and the receipt in your email is proof either way.
			</p>
			<a class="btn outline" href={back} onclick={goBack}>Back to {label}</a>
		{:else}
			<!-- C · Back, waiting for Stripe -->
			<span class="cap">Meridian Plus</span>
			<h1 class="title">Turning Plus on</h1>
			<ol class="steps">
				<li class="done"><Check size="16" weight="bold" aria-hidden="true" />Paid on Stripe</li>
				<li class="now"><span class="ring dashed" aria-hidden="true"></span>Stripe confirms it to Meridian</li>
				<li class="later"><span class="ring" aria-hidden="true"></span>Plus opens</li>
			</ol>
			<p class="line">
				Usually a few seconds. You can leave — Plus switches on by itself, and refreshing won't charge you
				again.
			</p>
		{/if}
	</section>
	</div>
</ViewScroll>

<style>
	.island {
		flex: 1;
		display: flex;
		min-width: 0;
		border-radius: var(--r-frame);
		background: var(--panel);
	}

	@media (max-width: 767px) {
		.island {
			border-radius: 0;
		}
	}

	.welcome {
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 14px;
		width: 100%;
		max-width: 480px;
		margin: 0 auto;
		padding: 40px 28px;
		box-sizing: border-box;
	}

	@media (max-width: 767px) {
		.welcome {
			justify-content: flex-start;
			padding: 32px var(--phone-gutter);
		}
	}

	.cap {
		font-size: var(--text-label);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.cap.accent {
		color: var(--accent-text);
	}

	.title {
		margin: 0;
		font-family: var(--font-display);
		font-weight: 400;
		font-size: var(--text-read-earnings);
		line-height: 1.15;
		color: var(--ink-body);
	}

	.title.big {
		font-size: var(--text-page-title);
	}

	.line {
		margin: 0;
		font-size: var(--text-lead);
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	.steps {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin: 0;
		padding: 0;
		list-style: none;
		color: var(--ink-body);
	}

	.steps li {
		display: flex;
		gap: 10px;
		align-items: center;
	}

	.steps .done :global(svg) {
		color: var(--accent);
	}

	.steps .later {
		color: var(--ink-label);
	}

	.ring {
		flex: none;
		width: 11px;
		height: 11px;
		margin: 0 2.5px;
		border-radius: 50%;
		border: 1.6px solid var(--ink-border);
	}

	.ring.dashed {
		border-style: dashed;
		border-color: var(--ink-secondary);
	}

	.btn {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		padding: 0 18px;
		border-radius: var(--r-control);
		font-size: var(--text-control);
		text-decoration: none;
		text-align: center;
		transition: background var(--dur-hover) var(--ease);
	}

	.btn.primary {
		background: var(--accent);
		color: var(--desk);
		font-weight: 600;
	}

	.btn.primary:hover {
		background: var(--accent-text);
	}

	.btn.outline {
		color: var(--ink-body);
		font-weight: 500;
		box-shadow: inset 0 0 0 1px var(--ink-border);
	}

	.btn.outline:hover {
		background: var(--surface-hover);
	}

	.btn:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (prefers-reduced-motion: reduce) {
		.btn {
			transition: none;
		}
	}
</style>
