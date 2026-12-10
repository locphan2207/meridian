<script lang="ts">
	import { goto } from '$app/navigation';
	import { PLUS_FEATURES, isApiError, type PlusFeature } from '$lib/data/api';
	import { billingPortal } from '$lib/data/account';
	import { reminderText, trialReminder } from '$lib/domain/offer';
	import { listUse, planView, type PlanAction } from '$lib/domain/plan';
	import { PLANS_HREF } from '$lib/domain/plusLock';
	import { plus } from '$lib/state/plus.svelte';
	import { preview, PORTAL_STAND_IN } from '$lib/state/preview.svelte';
	import { session } from '$lib/state/session.svelte';
	import { watchlist } from '$lib/state/watchlist.svelte';
	import SectionFrame from './SectionFrame.svelte';

	/**
	 * Account › Plan & billing (#365; canvas "Billing", screen 7).
	 *
	 * Drawn only while billing is on — the page leaves it out otherwise. Its
	 * five states (`domain/plan.ts` `planView`) come from the subscription's
	 * status alone; this component draws them and sends the buttons on:
	 * Stripe's portal (`POST /api/billing/portal`, on adding a card for the
	 * trial's and the past-due alert's buttons), or the plans page.
	 *
	 * Every state lists the six Plus features, ticked in the accent on Plus
	 * and in a muted ink on Free, with the watchlists counted against the
	 * plan's cap. The note on deleting is a sentence: the delete itself is
	 * Your data's, which already prints the server's words when Stripe could
	 * not be reached and the delete stopped.
	 */
	let { status, onretry }: { status: 'loading' | 'failed' | 'ready'; onretry: () => void } = $props();

	const NAMES: Record<PlusFeature, string> = {
		earnings: 'Earnings',
		ownership: 'Ownership',
		macro: 'Macro',
		congress: 'Congress',
		notes: 'Notes',
		lists: 'Watchlists'
	};

	// From seven days before a no-card trial ends, its line is the reminder
	// the account notice shows (#366).
	const reminder = $derived.by(() => {
		const end = trialReminder(session.subscription, Date.now());
		return end === undefined ? undefined : reminderText(end, plus.terms?.prices);
	});
	const view = $derived(
		planView({ subscription: session.subscription, prices: plus.terms?.prices, now: Date.now(), reminder })
	);
	const plusOn = $derived(view.state !== 'free');
	const lists = $derived(listUse(watchlist.lists.length, session.entitlements?.lists ?? 0));
	const email = $derived(session.user?.email);

	let opening = $state(false);
	let failure = $state('');

	async function go(action: PlanAction) {
		if (action.to === 'plans') {
			void goto(PLANS_HREF);
			return;
		}
		if (opening) return;
		// The owner's preview has no Stripe behind it: a page that says so.
		if (preview.active) {
			void goto(PORTAL_STAND_IN);
			return;
		}
		opening = true;
		failure = '';
		const result = await billingPortal(action.to === 'card' ? 'payment_method_update' : undefined);
		if (isApiError(result)) {
			opening = false;
			failure = result.error;
			return;
		}
		// Stripe's page, or — on the memory driver, which hosts none — straight
		// back here. Either way a full load, so `/api/me` is read again.
		const to = new URL(result.url, window.location.href);
		if (to.origin === window.location.origin && to.pathname === window.location.pathname) {
			window.location.hash = to.hash;
			window.location.reload();
		} else {
			window.location.assign(to.href);
		}
	}
</script>

<SectionFrame id="billing" title="Plan & billing" {status} rows={2} {onretry}>
	<div class="plan">
		{#if view.alert}
			<div class="alert" role="alert">
				<svg class="alert-icon" width="18" height="18" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<path d="M8 2.5l6 11H2z" /><path d="M8 7v3M8 11.8v.2" />
				</svg>
				<div class="alert-words">
					<strong>Your last payment didn't go through</strong>
					<span
						>Stripe will try the card again over the next two weeks, and Plus stays on meanwhile. Update
						the card to stop the retries.</span
					>
					<button class="link" disabled={opening} onclick={() => go({ label: '', to: 'card' })}
						>Update card on Stripe</button
					>
				</div>
			</div>
		{/if}

		<div class="card">
			<div class="head">
				<div class="words">
					<span class="cap" class:on={plusOn}>{view.cap}</span>
					<span class="name">{view.name}</span>
					{#if view.line}<span class="line">{view.line}</span>{/if}
				</div>
				{#if view.primary}
					{@const primary = view.primary}
					<button class="primary" disabled={opening} onclick={() => go(primary)}>{primary.label}</button>
				{/if}
			</div>

			{#if view.manage}
				{#if view.billing || view.date || email}
					<dl class="facts">
						{#if view.billing}
							<div><dt>Billing</dt><dd>{view.billing}</dd></div>
						{/if}
						{#if view.date}
							<div><dt>{view.date.label}</dt><dd class="num">{view.date.value}</dd></div>
						{/if}
						{#if email}
							<div><dt>Receipts to</dt><dd class="email">{email}</dd></div>
						{/if}
					</dl>
				{/if}
				<div class="manage">
					<button class="action quiet" disabled={opening} onclick={() => go({ label: '', to: 'portal' })}>
						Manage billing on Stripe
						<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"
							><path d="M6 3h7v7M13 3L4 12" /></svg
						>
					</button>
					<span class="note"
						>Card, invoices, switching to yearly and cancelling are on Stripe's billing page. You come
						straight back here.</span
					>
				</div>
			{/if}

			{#if failure}<p class="failure" role="alert">{failure}</p>{/if}
		</div>

		<div class="included">
			<h3 class="section-label">{view.included}</h3>
			<ul class="features">
				{#each PLUS_FEATURES as feature (feature)}
					<li>
						<svg class="tick" class:on={plusOn} width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"
							><path d="M3 8.5l3 3 7-7" /></svg
						>
						{#if feature === 'lists'}
							<span>{NAMES[feature]} <span class="count num">{lists}</span></span>
						{:else}
							{NAMES[feature]}
						{/if}
					</li>
				{/each}
			</ul>
		</div>

		<div class="deleting">
			<h3 class="section-label">Deleting your account</h3>
			<p>
				Deleting cancels Plus on Stripe first, then erases the account. If Stripe can't be reached the
				delete stops and says so, so nothing keeps charging an account that's gone. <a href="#data"
					>Your data</a
				>
			</p>
		</div>
	</div>
</SectionFrame>

<style>
	.plan {
		display: flex;
		flex-direction: column;
		gap: 20px;
		padding: 10px 0 14px;
	}

	/* The past-due alert: a notice, never `--down`. */
	.alert {
		display: flex;
		gap: 14px;
		padding: 16px 18px;
		border-radius: var(--r-tile);
		background: var(--notice-wash);
		box-shadow: inset 0 0 0 1px var(--notice-edge);
	}

	.alert-icon {
		flex: none;
		margin-top: 2px;
		stroke: var(--notice);
		stroke-width: 1.6;
	}

	.alert-words {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 8px;
		min-width: 0;
		font-size: var(--text-ui);
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	.alert-words strong {
		font-weight: 600;
		color: var(--ink-body);
	}

	.link {
		min-height: var(--target);
		font-size: var(--text-ui);
		font-weight: 500;
		color: var(--accent-text);
	}

	.link:hover:not(:disabled) {
		color: var(--accent);
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: 18px;
		padding: 20px;
		border-radius: var(--r-tile);
		background: var(--raised);
	}

	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 14px 16px;
	}

	.words {
		display: flex;
		flex-direction: column;
		gap: 6px;
		flex: 1 1 260px;
		min-width: 0;
	}

	.cap {
		font-family: var(--font-num);
		font-size: var(--text-label);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.cap.on {
		color: var(--accent-text);
	}

	.name {
		font-family: var(--font-display);
		font-size: var(--text-page-title);
		line-height: 1.15;
		color: var(--ink-body);
	}

	.line {
		font-size: var(--text-ui);
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	.primary {
		flex: none;
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		padding: 0 18px;
		border-radius: var(--r-control);
		background: var(--accent);
		color: var(--desk);
		font-size: var(--text-ui);
		font-weight: 600;
		white-space: nowrap;
		transition: background var(--dur-hover) var(--ease);
	}

	.primary:hover:not(:disabled) {
		background: var(--accent-text);
	}

	.primary:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.facts {
		margin: 0;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		gap: 14px 16px;
		padding-top: 16px;
		border-top: 1px solid var(--ink-rule-soft);
	}

	.facts div {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}

	dt {
		font-family: var(--font-num);
		font-size: var(--text-label);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	dd {
		margin: 0;
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	.num {
		font-family: var(--font-num);
	}

	.email {
		overflow-wrap: anywhere;
	}

	.manage {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}

	.manage .action {
		gap: 8px;
		color: var(--ink-body);
	}

	.manage svg,
	.tick {
		stroke: currentColor;
		stroke-width: 1.6;
	}

	.note {
		flex: 1 1 240px;
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-label);
	}

	.failure {
		margin: 0;
		font-size: var(--text-caption);
		color: var(--ink-secondary);
	}

	.included,
	.deleting {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	h3 {
		margin: 0;
		font-weight: 600;
	}

	.features {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 8px;
	}

	.features li {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 11px 14px;
		border-radius: var(--r-control);
		box-shadow: inset 0 0 0 1px var(--ink-border-soft);
		font-size: var(--text-ui);
		color: var(--ink-body);
	}

	.tick {
		flex: none;
		color: var(--ink-caption);
	}

	.tick.on {
		color: var(--accent);
	}

	.count {
		color: var(--ink-label);
	}

	.deleting {
		padding-top: 16px;
		border-top: 1px solid var(--ink-rule-soft);
	}

	.deleting p {
		margin: 0;
		max-width: 62ch;
		font-size: var(--text-ui);
		line-height: 1.55;
		color: var(--ink-secondary);
	}

	.deleting a {
		color: var(--accent-text);
	}

	.deleting a:hover {
		color: var(--accent);
	}

	@media (max-width: 767px) {
		.card {
			padding: 16px;
		}

		.primary {
			width: 100%;
			justify-content: center;
		}
	}
</style>
