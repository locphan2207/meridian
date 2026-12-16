<script lang="ts">
	/**
	 * The upgrade sheet (#364; canvas screens 2, 3·A and 9), mounted once in
	 * the app layout and drawn from `plus.sheet`.
	 *
	 * - **Signed in**: what was pressed, Monthly or Yearly at Stripe's own
	 *   prices, what else Plus opens, the address the receipt goes to, and
	 *   **Continue to Stripe**. Pressing it is hand-off A: "Opening Stripe…"
	 *   while our server asks Stripe for the Checkout URL, then the browser
	 *   follows it — with a link, should nothing happen.
	 * - **Signed out**, with no launch offer: Plus lives on an account, so the
	 *   sheet's button is sign-up, carrying the chosen period and this page;
	 *   checkout opens straight after (`state/auth`). With the offer
	 *   (`terms.offer`, #366's switch) it is the offer's three months instead.
	 * - **Phone**: a bottom sheet with "Not now", the list as one sentence.
	 *
	 * A native modal `<dialog>`: the page behind is inert while it is open,
	 * Tab wraps inside it, and Escape closes it. Focus goes back to the
	 * button that opened it.
	 *
	 * Prices are Stripe's (`terms.prices`); without them the radios carry no
	 * figure and the button names none. Nothing here grants anything.
	 */
	import Check from 'phosphor-svelte/lib/Check';
	import Lock from 'phosphor-svelte/lib/Lock';
	import X from 'phosphor-svelte/lib/X';
	import { page } from '$app/state';

	import type { BillingInterval } from '$lib/domain/billing';
	import { PLANS_HREF, trialHref } from '$lib/domain/plusLock';
	import {
		accountHref,
		alsoOpens,
		alsoSentence,
		continueLabel,
		handoffLine,
		perPeriod,
		returnFrom,
		sheetWords,
		yearlySaving,
		type SheetIntent
	} from '$lib/domain/upgrade';
	import { SIGNUP_OFFER_BUTTON } from '$lib/domain/offer';
	import { plus } from '$lib/state/plus.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { session } from '$lib/state/session.svelte';
	import { terminal } from '$lib/state/terminal.svelte';

	let dialog = $state<HTMLDialogElement>();
	let opener: HTMLElement | null = null;

	const sheet = $derived(plus.sheet);
	const prices = $derived(plus.terms?.prices);
	const offer = $derived(plus.terms?.offer);

	/** The page the sheet opened on, as the server will keep it, and the drawer's tab. */
	const onTerminal = $derived(page.url.pathname === '/terminal' || page.url.pathname.startsWith('/terminal/'));
	const tab = $derived(onTerminal ? terminal.tab : undefined);
	const returnTo = $derived(returnFrom(page.url.pathname, selection.symbol, tab));

	const DRAWER: readonly SheetIntent[] = ['earnings', 'ownership', 'notes'];
	const words = $derived(
		sheet ? sheetWords(sheet.intent, onTerminal && DRAWER.includes(sheet.intent) ? selection.symbol : undefined) : undefined
	);

	const chosen = $derived(sheet && prices ? prices[sheet.interval] : undefined);
	const saving = $derived(prices ? yearlySaving(prices) : undefined);
	const continuation = $derived(sheet ? { interval: sheet.interval, returnTo } : undefined);

	// Job 1: the dialog element is an outside system; `plus.sheet` is the truth.
	$effect(() => {
		const el = dialog;
		if (!el) return;
		if (sheet && !el.open) {
			opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
			el.showModal();
		} else if (!sheet && el.open) {
			el.close();
		}
	});

	function choose(interval: BillingInterval) {
		if (plus.sheet && plus.sheet.phase === 'choose') plus.sheet.interval = interval;
	}

	function pay() {
		if (!sheet) return;
		plus.keepReturn(returnTo, tab);
		void plus.checkout(sheet.interval, returnTo);
	}

	function toAccount() {
		// Kept for the return: sign-up comes back to this page, on this tab.
		plus.keepReturn(returnTo, tab);
		plus.closeSheet();
	}

	function retry() {
		if (plus.sheet) plus.sheet = { intent: plus.sheet.intent, interval: plus.sheet.interval, phase: 'choose' };
	}

	function onclose() {
		plus.closeSheet();
		opener?.focus();
		opener = null;
	}

	function oncancel(event: Event) {
		// Escape while Stripe's URL is being made would strand the request; let it finish.
		if (plus.sheet?.phase === 'opening' && plus.sheet.url) event.preventDefault();
	}

	/**
	 * The modal makes the page inert, but Tab past the last control would
	 * still leave for the browser's own chrome; it wraps instead, both ways.
	 */
	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'Tab' || !dialog) return;
		const focusable = [...dialog.querySelectorAll<HTMLElement>('a[href], button, input:checked, input:not([type=radio])')].filter(
			(el) => !el.hasAttribute('disabled') && el.getClientRects().length > 0
		);
		if (!focusable.length) return;
		const first = focusable[0];
		const last = focusable[focusable.length - 1];
		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first.focus();
		}
	}

	/** A press on the backdrop — the dialog box itself, outside its content — closes it. */
	function onclick(event: MouseEvent) {
		if (event.target === dialog) dialog?.close();
	}
</script>

{#snippet periods(interval: BillingInterval)}
	<fieldset class="periods">
		<legend class="cap">Billing</legend>
		{#each ['month', 'year'] as const as option (option)}
			<label class="period" data-on={interval === option ? '' : undefined}>
				<input
					type="radio"
					name="plus-period"
					value={option}
					checked={interval === option}
					onchange={() => choose(option)}
				/>
				<span class="period-words">
					<span class="period-name">{option === 'month' ? 'Monthly' : 'Yearly'}</span>
					{#if prices}<span class="period-price num">{perPeriod(prices[option], option)}</span>{/if}
					{#if option === 'year' && saving}<span class="period-saving">{saving}</span>{/if}
				</span>
			</label>
		{/each}
	</fieldset>
{/snippet}

{#snippet also(intent: SheetIntent)}
	<div class="also">
		<span class="cap">{intent === 'plans' ? 'Plus opens' : 'Plus also opens'}</span>
		<ul>
			{#each alsoOpens(intent) as item (item)}
				<li><Check size="14" weight="bold" aria-hidden="true" />{item}</li>
			{/each}
		</ul>
	</div>
{/snippet}

{#snippet foot()}
	<div class="foot">
		<span class="secure"><Lock size="12" weight="bold" aria-hidden="true" />You pay on Stripe's page, not this one.</span>
		<a class="compare" href={PLANS_HREF} onclick={() => plus.closeSheet()}>Compare plans</a>
	</div>
{/snippet}

<dialog bind:this={dialog} class="sheet" aria-labelledby="upgrade-title" {onclose} {oncancel} {onclick} {onkeydown}>
	{#if sheet && words}
		<div class="body">
			<span class="handle" aria-hidden="true"></span>

			{#if sheet.phase === 'opening'}
				<!-- A · Leaving Meridian -->
				<div class="handoff" role="status">
					<h2 id="upgrade-title" class="title">Opening Stripe…</h2>
					<p class="line">{handoffLine(sheet.interval, chosen)}</p>
					{#if sheet.url}
						<p class="small">Nothing happened? <a href={sheet.url}>Open checkout</a></p>
					{/if}
				</div>
			{:else if sheet.phase === 'failed'}
				<div class="head">
					<div class="words">
						<span class="cap accent">Meridian Plus</span>
						<h2 id="upgrade-title" class="title">Checkout didn't open</h2>
						<p class="line">{sheet.error}</p>
					</div>
					<button type="button" class="close" aria-label="Close" onclick={() => dialog?.close()}>
						<X size="16" aria-hidden="true" />
					</button>
				</div>
				<button type="button" class="btn primary" onclick={retry}>Try again</button>
				<button type="button" class="btn quiet not-now" onclick={() => dialog?.close()}>Not now</button>
			{:else if !session.signedIn && offer}
				<!-- Signed out, the launch offer (#366): sign-up, and back to this page on the trial. -->
				<div class="head">
					<div class="words">
						<span class="cap">Meridian Plus</span>
						<h2 id="upgrade-title" class="title">3 months of Plus, free with an account</h2>
						<p class="line">
							New accounts get Plus free for their first 3 months. No card and no checkout — it ends by
							itself unless you choose a plan. Your browser's watchlist comes with you.
						</p>
					</div>
					<button type="button" class="close" aria-label="Close" onclick={() => dialog?.close()}>
						<X size="16" aria-hidden="true" />
					</button>
				</div>
				<a class="btn primary" href={trialHref(returnTo)} onclick={toAccount}>{SIGNUP_OFFER_BUTTON}</a>
				<a class="btn outline" href="/signin" onclick={toAccount}>I have an account — sign in</a>
				<p class="small">Already have an account? The offer is for new ones; sign in to see Plus and its prices.</p>
				<button type="button" class="btn quiet not-now" onclick={() => dialog?.close()}>Not now</button>
			{:else}
				<div class="head">
					<div class="words">
						<span class="cap accent">Meridian Plus</span>
						<h2 id="upgrade-title" class="title">
							{session.signedIn ? words.heading : 'Plus lives on an account'}
						</h2>
						<p class="line">
							{#if session.signedIn}
								<span class="wide">{words.line}</span><span class="narrow">{alsoSentence(sheet.intent)}</span>
							{:else}
								{words.heading}. Plus is kept on a Meridian account, so it follows you to any
								browser: create one, and Stripe's checkout opens next for the period you choose.
							{/if}
						</p>
					</div>
					<button type="button" class="close" aria-label="Close" onclick={() => dialog?.close()}>
						<X size="16" aria-hidden="true" />
					</button>
				</div>

				{@render periods(sheet.interval)}

				<div class="wide-only">{@render also(sheet.intent)}</div>

				<div class="act">
					{#if session.signedIn}
						{#if session.user?.email}
							<p class="small receipt">Signed in as {session.user.email} — the receipt goes there.</p>
						{/if}
						<button type="button" class="btn primary" onclick={pay}>{continueLabel(sheet.interval, chosen)}</button>
					{:else if continuation}
						<a class="btn primary" href={accountHref('signup', continuation)} onclick={toAccount}>
							Create account and continue
						</a>
						<a class="btn outline" href={accountHref('signin', continuation)} onclick={toAccount}>
							I have an account — sign in
						</a>
					{/if}
					{@render foot()}
					<button type="button" class="btn quiet not-now" onclick={() => dialog?.close()}>Not now</button>
				</div>
			{/if}
		</div>
	{/if}
</dialog>

<style>
	.sheet {
		width: min(540px, calc(100vw - 32px));
		max-height: calc(100dvh - 32px);
		padding: 0;
		border: 0;
		border-radius: var(--r-frame);
		background: var(--overlay);
		color: var(--ink-body);
		box-shadow: var(--overlay-shadow);
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.sheet::backdrop {
		background: var(--search-scrim);
	}

	.body {
		display: flex;
		flex-direction: column;
		gap: 20px;
		padding: 28px;
	}

	.handle,
	.btn.not-now,
	.narrow {
		display: none;
	}

	.head {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 16px;
	}

	.words,
	.handoff {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}

	.handoff {
		gap: 12px;
		padding: 24px 0;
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
		font-size: var(--text-page-title);
		line-height: 1.1;
		text-wrap: balance;
	}

	.line {
		margin: 0;
		font-size: var(--text-lead);
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	.small {
		margin: 0;
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-label);
	}

	a {
		color: var(--accent-text);
	}

	a:hover {
		color: var(--accent);
	}

	.close {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 44px;
		height: 44px;
		border: 0;
		border-radius: var(--r-control);
		background: transparent;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.close:hover {
		background: var(--surface-hover);
		color: var(--ink-body);
	}

	.periods {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}

	.periods legend {
		margin-bottom: 8px;
		padding: 0;
	}

	.period {
		display: flex;
		gap: 10px;
		align-items: flex-start;
		padding: 14px;
		border-radius: var(--r-tile);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--ink-line-strong);
		cursor: pointer;
	}

	.period[data-on] {
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.period:has(input:focus-visible) {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.period input {
		margin: 2px 0 0;
		accent-color: var(--accent);
	}

	.period-words {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.period-name {
		font-weight: 500;
	}

	.period-price {
		color: var(--ink-secondary);
	}

	.num {
		font-family: var(--font-num);
	}

	.period-saving {
		font-size: var(--text-caption);
		color: var(--accent-text);
	}

	.also {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.also ul {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px 16px;
		margin: 0;
		padding: 0;
		list-style: none;
		color: var(--ink-value);
	}

	.also li {
		display: flex;
		gap: 8px;
		align-items: center;
	}

	.also li :global(svg) {
		color: var(--accent);
		flex: none;
	}

	.act {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding-top: 16px;
		border-top: 1px solid var(--ink-line);
	}

	.btn {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		padding: 0 18px;
		border: 0;
		border-radius: var(--r-control);
		font: inherit;
		font-size: var(--text-control);
		text-align: center;
		text-decoration: none;
		cursor: pointer;
		transition: background var(--dur-hover) var(--ease);
	}

	.btn.primary {
		background: var(--accent);
		color: var(--desk);
		font-weight: 600;
	}

	.btn.primary:hover {
		background: var(--accent-text);
		color: var(--desk);
	}

	.btn.outline {
		background: transparent;
		color: var(--ink-body);
		font-weight: 500;
		box-shadow: inset 0 0 0 1px var(--ink-line-strong);
	}

	.btn.outline:hover {
		background: var(--surface-hover);
		color: var(--ink-body);
	}

	.btn.quiet {
		background: transparent;
		color: var(--ink-secondary);
		font-weight: 500;
	}

	.btn:focus-visible,
	.close:focus-visible,
	a:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.foot {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.secure {
		display: flex;
		gap: 6px;
		align-items: center;
	}

	.compare {
		display: flex;
		align-items: center;
		min-height: 44px;
	}

	/* Screen 9: a bottom sheet on the phone, with a handle and "Not now". */
	@media (max-width: 767px) {
		.sheet {
			width: 100%;
			max-width: 100%;
			max-height: calc(100dvh - 48px);
			margin: auto 0 0;
			border-radius: var(--r-frame) var(--r-frame) 0 0;
			background: var(--raised);
		}

		.body {
			gap: 16px;
			padding: 10px 20px calc(20px + env(safe-area-inset-bottom));
		}

		.handle {
			display: block;
			align-self: center;
			width: 36px;
			height: 4px;
			border-radius: 2px;
			background: var(--ink-line-strong);
		}

		.close,
		.wide,
		.wide-only {
			display: none;
		}

		.btn.not-now {
			display: flex;
		}

		.narrow {
			display: inline;
		}

		.title {
			font-size: var(--text-read-earnings);
			line-height: 1.15;
		}

		.periods {
			grid-template-columns: minmax(0, 1fr);
		}

		.period {
			align-items: center;
			min-height: 56px;
			padding: 0 14px;
		}

		.period input {
			margin: 0;
		}

		.period-words {
			flex-direction: row;
			flex: 1;
			align-items: baseline;
			gap: 8px;
			flex-wrap: wrap;
		}

		.period-name {
			flex: 1;
		}

		.act {
			padding-top: 0;
			border-top: 0;
		}

		.btn.primary {
			min-height: 50px;
		}

		.foot {
			flex-direction: column;
			gap: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.btn {
			transition: none;
		}
	}
</style>
