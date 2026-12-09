import { describe, expect, it } from 'vitest';
import type { ApiSubscription } from '$lib/data/api';
import {
	accountHref,
	alsoOpens,
	alsoSentence,
	closedCheckout,
	continuationOf,
	continueLabel,
	formatPrice,
	GIVE_UP_AFTER_MS,
	handoffLine,
	LATE_AFTER_MS,
	nextPollDelay,
	pendingFor,
	perPeriod,
	renewalLine,
	returnLabel,
	returnTarget,
	sheetWords,
	welcomeReturn,
	welcomeState,
	yearlySaving
} from './upgrade';

const usd = (amount: number) => ({ amount, currency: 'usd' });
const sub = (over: Partial<ApiSubscription>): ApiSubscription => ({
	status: 'active',
	cancelAtPeriodEnd: false,
	cardOnFile: true,
	...over
});

describe('what was tried', () => {
	it('names the open symbol and its tab for a drawer lock, as the canvas reads', () => {
		expect(sheetWords('earnings', 'NVDA')).toEqual({
			heading: 'Earnings is part of Plus',
			line: "You opened NVDA's Earnings tab: how the tape took its last four prints, and its filed income statement."
		});
		expect(sheetWords('ownership', 'AAPL').line).toMatch(/^You opened AAPL's Ownership tab: /);
	});

	it('names the view without a symbol', () => {
		expect(sheetWords('earnings').line).toMatch(/^Earnings: /);
		expect(sheetWords('macro', 'NVDA').line).toMatch(/^Macro: /);
		expect(sheetWords('lists').heading).toBe('Ten watchlists are part of Plus');
	});

	it('lists the other five, or all six from the plans page', () => {
		expect(alsoOpens('earnings')).toEqual(['Ownership', 'Macro', 'Congress', 'Notes on every name', 'Ten watchlists']);
		expect(alsoOpens('plans')).toHaveLength(6);
	});

	it("says the phone's one line, as the canvas reads", () => {
		expect(alsoSentence('earnings')).toBe('Along with Ownership, Macro, Congress, Notes and ten watchlists.');
		expect(alsoSentence('lists')).toBe('Along with Earnings, Ownership, Macro, Congress and Notes.');
	});
});

describe('the prices', () => {
	it('formats minor units without cents when whole', () => {
		expect(formatPrice(usd(200))).toBe('$2');
		expect(formatPrice(usd(2000))).toBe('$20');
		expect(formatPrice(usd(250))).toBe('$2.50');
		expect(formatPrice({ amount: 200, currency: 'zzz' })).toMatch(/2/);
		// Zero-decimal currencies are whole units in Stripe's minor units.
		expect(formatPrice({ amount: 300, currency: 'jpy' })).toBe('¥300');
		expect(formatPrice({ amount: 499, currency: 'EUR' })).toBe('€4.99');
	});

	it('computes "Two months free" from the two prices, never states it', () => {
		expect(yearlySaving({ month: usd(200), year: usd(2000) })).toBe('Two months free');
		expect(yearlySaving({ month: usd(200), year: usd(2200) })).toBe('One month free');
		expect(yearlySaving({ month: usd(200), year: usd(2400) })).toBeUndefined();
		// A month and a half is not rounded down to "One month free".
		expect(yearlySaving({ month: usd(200), year: usd(2100) })).toBeUndefined();
		expect(yearlySaving({ month: usd(200), year: { amount: 2000, currency: 'eur' } })).toBeUndefined();
	});

	it('words the radios, the button and the hand-off', () => {
		expect(perPeriod(usd(200), 'month')).toBe('$2 / mo');
		expect(perPeriod(usd(2000), 'year')).toBe('$20 / yr');
		expect(continueLabel('month', usd(200))).toBe('Continue to Stripe — $2 a month');
		expect(continueLabel('year', usd(2000))).toBe('Continue to Stripe — $20 a year');
		expect(continueLabel('year', undefined)).toBe('Continue to Stripe');
		expect(handoffLine('month', usd(200))).toBe("You'll pay $2 a month on Stripe's checkout page. Meridian never sees the card.");
	});
});

describe('where the reader comes back to', () => {
	it('carries a tab that has a route, and leaves the rest to the stored return', () => {
		expect(returnTarget('/terminal/NVDA', 'earnings')).toBe('/terminal/NVDA/earnings');
		expect(returnTarget('/terminal/NVDA', 'signals')).toBe('/terminal/NVDA/signals');
		expect(returnTarget('/terminal/NVDA', 'ownership')).toBe('/terminal/NVDA');
		expect(returnTarget('/terminal', 'earnings')).toBe('/terminal');
		expect(returnTarget('/macro')).toBe('/macro');
		expect(returnTarget('/politicians/P000197')).toBe('/politicians/P000197');
		expect(returnTarget('/dev/plus')).toBe('/terminal');
	});

	it('reads a stored return only when fresh, well-formed and for this page', () => {
		const now = 1_000_000_000;
		const raw = JSON.stringify({ path: '/terminal/NVDA', tab: 'ownership', at: now - 1000 });
		expect(pendingFor(raw, '/terminal/NVDA', now)?.tab).toBe('ownership');
		expect(pendingFor(raw, '/terminal/NVDA/earnings', now)?.tab).toBe('ownership');
		expect(pendingFor(raw, '/terminal/AAPL', now)).toBeUndefined();
		expect(pendingFor(raw, '/terminal/NVDA', now + 31 * 60_000)).toBeUndefined();
		expect(pendingFor('{', '/terminal/NVDA', now)).toBeUndefined();
		expect(pendingFor(JSON.stringify({ path: 1, at: now }), '/terminal/NVDA', now)).toBeUndefined();
		expect(pendingFor(null, '/terminal/NVDA', now)).toBeUndefined();
	});

	it('names the page "Back to" returns to', () => {
		expect(returnLabel('/terminal/NVDA/earnings')).toBe('NVDA · Earnings');
		expect(returnLabel('/terminal/NVDA', 'ownership')).toBe('NVDA · Ownership');
		expect(returnLabel('/terminal/NVDA')).toBe('NVDA');
		expect(returnLabel('/macro')).toBe('Macro');
		expect(returnLabel('/politicians')).toBe('Congress');
		expect(returnLabel('/terminal')).toBe('the terminal');
	});
});

describe('sign-up, then checkout', () => {
	it('round-trips the chosen period and the return through the URL', () => {
		const href = accountHref('signup', { interval: 'year', returnTo: '/terminal/NVDA/earnings' });
		expect(href).toBe('/signup?plus=year&return=%2Fterminal%2FNVDA%2Fearnings');
		const params = new URL(href, 'http://x').searchParams;
		expect(continuationOf(params)).toEqual({ interval: 'year', returnTo: '/terminal/NVDA/earnings' });
	});

	it('is no continuation without a real period, and never an outside return', () => {
		expect(continuationOf(new URLSearchParams('plus=week'))).toBeUndefined();
		expect(continuationOf(new URLSearchParams(''))).toBeUndefined();
		expect(continuationOf(new URLSearchParams('plus=month&return=//evil.example'))?.returnTo).toBe('/terminal');
	});
});

describe('the welcome page', () => {
	it('confirms only on a subscription that entitles, and is late after a minute', () => {
		expect(welcomeState(undefined, 0)).toBe('waiting');
		expect(welcomeState(sub({ status: 'incomplete' }), 10_000)).toBe('waiting');
		expect(welcomeState(undefined, LATE_AFTER_MS)).toBe('late');
		expect(welcomeState(sub({ status: 'active' }), 0)).toBe('confirmed');
		expect(welcomeState(sub({ status: 'trialing' }), LATE_AFTER_MS * 2)).toBe('confirmed');
		expect(welcomeState(sub({ status: 'canceled' }), 0)).toBe('waiting');
	});

	it('asks quickly, slows once late, and stops', () => {
		expect(nextPollDelay(0, 0)).toBe(1_000);
		expect(nextPollDelay(3, 10_000)).toBe(2_000);
		expect(nextPollDelay(30, LATE_AFTER_MS)).toBe(10_000);
		expect(nextPollDelay(80, GIVE_UP_AFTER_MS)).toBeUndefined();
	});

	it('dates the renewal from the subscription, or says nothing', () => {
		const jan9 = Date.UTC(2027, 0, 9, 12);
		expect(renewalLine(sub({ currentPeriodEnd: jan9 }), 'en-US')).toBe('Renews on Jan 9, 2027.');
		expect(renewalLine(sub({ currentPeriodEnd: jan9, cancelAtPeriodEnd: true }), 'en-US')).toBe(
			'Plus runs to Jan 9, 2027 and does not renew.'
		);
		expect(renewalLine(sub({ status: 'trialing', trialEnd: jan9 }), 'en-US')).toBe('Your trial runs to Jan 9, 2027.');
		expect(renewalLine(sub({}), 'en-US')).toBeUndefined();
		expect(renewalLine(undefined)).toBeUndefined();
	});

	it('reads the return from the URL as an app route', () => {
		expect(welcomeReturn(new URLSearchParams('return=%2Fterminal%2FNVDA%2Fearnings'))).toBe('/terminal/NVDA/earnings');
		expect(welcomeReturn(new URLSearchParams('return=https%3A%2F%2Fevil.example'))).toBe('/terminal');
	});
});

describe('the closed checkout', () => {
	it('recognises the cancel_url return and drops only its marker', () => {
		const rest = closedCheckout(new URL('http://x/terminal/NVDA?checkout=closed&tab=notes'));
		expect(rest?.pathname).toBe('/terminal/NVDA');
		expect(rest?.search).toBe('?tab=notes');
		expect(closedCheckout(new URL('http://x/terminal/NVDA'))).toBeUndefined();
		expect(closedCheckout(new URL('http://x/terminal?checkout=done'))).toBeUndefined();
	});
});
