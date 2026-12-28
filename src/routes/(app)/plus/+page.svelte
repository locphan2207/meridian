<script lang="ts">
	import { goto } from '$app/navigation';
	import PlanCards from '$lib/plus/PlanCards.svelte';
	import PlanTable from '$lib/plus/PlanTable.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import SignalAura from '$lib/ui/SignalAura.svelte';
	import ViewScroll from '$lib/ui/ViewScroll.svelte';
	import {
		BILLING_OFF_HREF,
		currencyLine,
		planCtas,
		plansReader,
		type Period
	} from '$lib/domain/plusPlans';
	import { plus } from '$lib/state/plus.svelte';
	import { session } from '$lib/state/session.svelte';

	/**
	 * `/plus` — the plans page (#363; `design/plus.md`, canvas screen 1),
	 * reached from "What's in Plus" on every lock card and from Account.
	 *
	 * Everything on it is the terms (`GET /api/plus`) and the session: the
	 * prices are Stripe's, the buttons are `planCtas` for this reader, and
	 * the launch offer is drawn only while `terms.offer` says it runs.
	 *
	 * **A build that sells nothing has no plans page.** While billing is off
	 * (`terms.billable` false) the route goes to the terminal (lead's call),
	 * and until the terms have answered it draws nothing, so a deployment
	 * with no Stripe keys never flashes a price. A terms read that failed is
	 * said, with Retry, rather than guessed at.
	 */

	let period = $state<Period>('month');

	const terms = $derived(plus.terms);
	const reader = $derived(plansReader(session.settled, session.signedIn, session.entitlements?.plan));
	const ctas = $derived(reader === 'unknown' ? undefined : planCtas(reader, terms?.offer));
	const currency = $derived(currencyLine(terms?.prices));

	// Job 2: the terms (idempotent and TTL-gated; the shell asks too).
	$effect(() => {
		plus.load();
	});

	// Job 1: billing off is no route — the URL goes to the terminal.
	$effect(() => {
		if (terms && !terms.billable) void goto(BILLING_OFF_HREF, { replaceState: true });
	});
</script>

<svelte:head><title>Meridian Plus · Meridian</title></svelte:head>

<ViewScroll>
	<div class="island plans">
		{#if plus.termsFailure && !terms}
			<ErrorPanel
				title="The plans are unavailable"
				detail={plus.termsFailure}
				onretry={() => plus.retryTerms()}
			/>
		{:else if terms?.billable}
			<div class="hero-band">
				<SignalAura mood="neutral" />
				<div class="hero-inner">
					<section class="lede">
						<span class="eyebrow">Meridian Plus</span>
						<h1 class="headline">Read the record behind the price.</h1>
						<p class="lead">
							Free keeps the terminal, the map, the screener and Signal Read. Plus opens the filings and
							ledgers underneath them: how each print traded, who owns the name, what the Fed is scheduled
							to do, what Congress bought — and a private notebook per stock.
						</p>
					</section>
				</div>
			</div>

			<div class="page">

				{#if terms.prices}
					<div class="period" role="group" aria-label="Billing period">
						<div class="segmented">
							<button
								type="button"
								class="segment"
								class:on={period === 'month'}
								aria-pressed={period === 'month'}
								onclick={() => (period = 'month')}>Monthly</button
							>
							<button
								type="button"
								class="segment"
								class:on={period === 'year'}
								aria-pressed={period === 'year'}
								onclick={() => (period = 'year')}>Yearly</button
							>
						</div>
						{#if currency}<span class="currency">{currency}</span>{/if}
					</div>
				{/if}

				<PlanCards prices={terms.prices} {period} {ctas} onsheet={() => plus.openSheet('plans', period)} />

				<PlanTable />

				<section class="faq" aria-label="Questions">
					<div class="qa">
						<h3>If I cancel, what happens to my notes?</h3>
						<p>
							They're kept, never deleted, and the download in Account always includes them. The Notes
							tab locks until Plus is back on, then they're all there.
						</p>
					</div>
					<div class="qa">
						<h3>And my extra watchlists?</h3>
						<p>
							Lists past the second are kept and locked. Come back to Plus and they open as you left
							them.
						</p>
					</div>
					<div class="qa">
						<h3>Are Plus prices faster?</h3>
						<p>No. Every reader gets the same feed, at the same cadence. Plus adds records, not speed.</p>
					</div>
					<div class="qa">
						<h3>Who holds my card?</h3>
						<p>
							Stripe. Meridian never sees the number; checkout and the billing portal are Stripe's own
							pages.
						</p>
					</div>
				</section>
			</div>
		{/if}
	</div>
</ViewScroll>

<style>
	/* At desk width the island scrolls inside itself; below 768 `ViewScroll` does. */
	.plans {
		flex: 1;
		min-width: 0;
		min-height: 0;
		overflow-x: hidden;
		overflow-y: auto;
	}

	@media (max-width: 767px) {
		.plans {
			flex: none;
			overflow-y: visible;
			overflow-x: clip;
		}
	}

	.hero-band {
		position: relative;
		isolation: isolate;
		overflow: hidden;
		border-bottom: 1px solid var(--seam);
	}

	.hero-inner {
		position: relative;
		z-index: 1;
		max-width: 1040px;
		margin: 0 auto;
		padding: 56px 24px 44px;
	}

	.page {
		display: flex;
		flex-direction: column;
		gap: 48px;
		max-width: 1040px;
		margin: 0 auto;
		padding: 40px 24px 72px;
	}

	.lede {
		display: flex;
		flex-direction: column;
		gap: 14px;
		max-width: 680px;
	}

	.eyebrow {
		font-family: var(--font-num);
		color: var(--ink-label);
		font-size: var(--text-label);
		font-weight: 600;
	}

	.headline {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-auth-headline);
		font-weight: 400;
		line-height: 1.04;
		text-wrap: balance;
	}

	.lead {
		margin: 0;
		font-size: var(--text-body);
		line-height: 1.55;
		color: var(--ink-secondary);
	}

	.period {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 12px;
		margin-bottom: -24px;
	}

	.segmented {
		display: inline-flex;
		gap: 2px;
		padding: 3px;
		border-radius: var(--r-control);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--seam);
	}

	.segment {
		min-height: max(36px, var(--target));
		padding: 0 16px;
		border-radius: var(--r-chip);
		font-size: var(--text-ui);
		font-weight: 500;
		color: var(--ink-tertiary);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.segment:hover {
		color: var(--ink-body);
	}

	.segment.on {
		color: var(--ink-body);
		background: var(--surface-active);
	}

	.segment:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.currency {
		font-family: var(--font-num);
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.faq {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
		gap: 32px 48px;
		padding-top: 32px;
		border-top: 1px solid var(--seam);
	}

	.qa {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.qa h3 {
		margin: 0;
		font-size: var(--text-body);
		font-weight: 600;
	}

	.qa p {
		margin: 0;
		font-size: var(--text-control);
		line-height: 1.55;
		color: var(--ink-secondary);
	}

	@media (max-width: 767px) {
		.hero-inner {
			padding: 32px var(--phone-gutter) 28px;
		}

		.page {
			gap: 36px;
			padding: 28px var(--phone-gutter) 40px;
		}

		.period {
			margin-bottom: -12px;
		}
	}
</style>
