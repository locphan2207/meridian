import { describe, expect, it } from 'vitest';
import { PREVIEW_STATES, type ApiPlusPreview } from '$lib/data/api';
import { allows, entitlements, planOf } from './billing';
import { billingState } from './plan';
import { offerTerms } from './offer';
import {
	DEFAULT_VIEW,
	decodeView,
	encodeView,
	listed,
	parsePreviewList,
	previewLogLine,
	previewMatches,
	previewOffer,
	previewPlan,
	previewSubscription,
	viewFromBody
} from './plusPreview';

const NOW = Date.parse('2026-12-10T15:00:00Z');

describe('PLUS_PREVIEW, parsed', () => {
	it('is empty unset, blank or all commas — and an empty list matches nobody', () => {
		for (const raw of [undefined, '', '   ', ',, ,']) {
			const list = parsePreviewList(raw);
			expect(list).toEqual({ emails: [], rejected: 0 });
			expect(previewMatches(list, { email: 'owner@example.com', emailVerified: true })).toBe(false);
			expect(previewLogLine(list)).toBeUndefined();
		}
	});

	it('trims, lower-cases and deduplicates', () => {
		expect(parsePreviewList(' Owner@Example.com ,lead@example.com, owner@example.COM').emails).toEqual([
			'owner@example.com',
			'lead@example.com'
		]);
	});

	it('drops an entry that is not an address, and counts it', () => {
		const list = parsePreviewList('owner@example.com, not-an-address, a b@example.com, @example.com');
		expect(list).toEqual({ emails: ['owner@example.com'], rejected: 3 });
	});

	it('logs how many, never which', () => {
		const line = previewLogLine(parsePreviewList('owner@example.com,lead@example.com,nope'));
		expect(line).toContain('2 addresses');
		expect(line).toContain('1 entry is not an address');
		expect(line).not.toContain('@');
	});
});

describe('matching', () => {
	const list = parsePreviewList('owner@example.com');

	it('matches a listed, verified address, in any case', () => {
		expect(previewMatches(list, { email: 'OWNER@example.com', emailVerified: true })).toBe(true);
	});

	it('never matches an unverified address, even a listed one', () => {
		expect(previewMatches(list, { email: 'owner@example.com', emailVerified: false })).toBe(false);
	});

	it('never matches an unlisted address, verified or not', () => {
		expect(previewMatches(list, { email: 'reader@example.com', emailVerified: true })).toBe(false);
		expect(previewMatches(list, { email: 'owner@example.com.evil.test', emailVerified: true })).toBe(false);
		expect(listed(list, '')).toBe(false);
		expect(listed(list, undefined)).toBe(false);
	});
});

describe('the cookie', () => {
	const views: ApiPlusPreview[] = [
		{ as: 'free', offer: false },
		{ as: 'trial', trialEnd: '2026-12-15', offer: false },
		{ as: 'visitor', offer: true },
		{ as: 'visitor', offer: true, offerUntil: '2026-12-31' },
		{ as: 'trial', trialEnd: '2027-01-02', offer: true, offerUntil: '2026-12-31' }
	];

	it('round-trips every state', () => {
		for (const as of PREVIEW_STATES) expect(decodeView(encodeView({ as, offer: false }))).toEqual({ as, offer: false });
		for (const view of views) expect(decodeView(encodeView(view))).toEqual(view);
	});

	it('is cookie-safe', () => {
		for (const view of views) expect(encodeView(view)).toMatch(/^[a-z_0-9.-]+$/);
	});

	it('reads anything else as the default, Free', () => {
		for (const raw of [undefined, '', 'pro', 'plus.x', 'trial.t2026-02-30', 'trial.t2026-12-15.t2026-12-16', 'free.o2026-13-01', 'plus.o.o.o']) {
			expect(decodeView(raw)).toEqual(DEFAULT_VIEW);
		}
	});
});

describe('the request body', () => {
	it('takes a state, its dates and the offer', () => {
		expect(viewFromBody({ as: 'trial', trialEnd: '2026-12-15', offer: true, offerUntil: '2026-12-31' })).toEqual({
			as: 'trial',
			trialEnd: '2026-12-15',
			offer: true,
			offerUntil: '2026-12-31'
		});
		expect(viewFromBody({ as: 'plus' })).toEqual({ as: 'plus', offer: false });
	});

	it('refuses rather than defaults', () => {
		for (const body of [
			null,
			'plus',
			{},
			{ as: 'pro' },
			{ as: 'trial', trialEnd: 'next week' },
			{ as: 'free', offer: 'yes' },
			{ as: 'free', offerUntil: '2026-12-31' }
		]) {
			expect(viewFromBody(body)).toBeNull();
		}
	});
});

describe('the view-as state, as a plan', () => {
	const at = (view: ApiPlusPreview) => previewSubscription(view, NOW);

	it('Free and Visitor have no subscription, and are Free', () => {
		expect(at({ as: 'free', offer: false })).toBeUndefined();
		expect(at({ as: 'visitor', offer: false })).toBeUndefined();
		expect(previewPlan({ as: 'free', offer: false }, NOW)).toBe('free');
	});

	it('Plus, Trial and Past due entitle; Plus ended does not', () => {
		const plans = Object.fromEntries(PREVIEW_STATES.map((as) => [as, previewPlan({ as, offer: false }, NOW)]));
		expect(plans).toEqual({ free: 'free', plus: 'plus', trial: 'plus', past_due: 'plus', ended: 'free', visitor: 'free' });
	});

	it('is planOf over the record, so the two cannot disagree', () => {
		for (const as of PREVIEW_STATES) {
			expect(previewPlan({ as, offer: false }, NOW)).toBe(planOf(at({ as, offer: false })));
		}
	});

	it('each state is the Account › Plan & billing state it is named for', () => {
		expect(billingState(at({ as: 'plus', offer: false }))).toBe('active');
		expect(billingState(at({ as: 'trial', offer: false }))).toBe('trial');
		expect(billingState(at({ as: 'past_due', offer: false }))).toBe('past_due');
		expect(billingState(at({ as: 'ended', offer: false }))).toBe('free');
		expect(billingState(at({ as: 'free', offer: false }))).toBe('free');
	});

	it('Free and Plus ended open two lists and no features; Plus opens ten and all six', () => {
		expect(entitlements(previewPlan({ as: 'ended', offer: false }, NOW)).lists).toBe(2);
		expect(allows(previewPlan({ as: 'free', offer: false }, NOW), 'ownership')).toBe(false);
		expect(entitlements(previewPlan({ as: 'plus', offer: false }, NOW)).lists).toBe(10);
		expect(allows(previewPlan({ as: 'plus', offer: false }, NOW), 'notes')).toBe(true);
	});

	it('a trial ends on the chosen day, near enough for the seven-day reminder; else in ninety days', () => {
		const end = at({ as: 'trial', trialEnd: '2026-12-15', offer: false })?.trialEnd ?? 0;
		expect(new Date(end).toISOString().slice(0, 10)).toBe('2026-12-15');
		expect(end - NOW).toBeLessThan(7 * 86_400_000);
		expect(at({ as: 'trial', offer: false })?.trialEnd).toBe(NOW + 90 * 86_400_000);
		expect(at({ as: 'trial', offer: false })?.cardOnFile).toBe(false);
	});

	it('Plus ended is dated in the past', () => {
		expect((at({ as: 'ended', offer: false })?.endedAt ?? NOW) < NOW).toBe(true);
	});
});

describe('the offer', () => {
	it('runs as the launch offer would, billing on', () => {
		expect(offerTerms(previewOffer({ as: 'visitor', offer: true }), true, NOW)).toEqual({ trialDays: 90 });
		expect(offerTerms(previewOffer({ as: 'visitor', offer: true, offerUntil: '2026-12-31' }), true, NOW)).toEqual({
			trialDays: 90,
			until: '2026-12-31'
		});
		expect(offerTerms(previewOffer({ as: 'visitor', offer: false }), true, NOW)).toBeUndefined();
	});

	it('ends on its last day', () => {
		expect(offerTerms(previewOffer({ as: 'visitor', offer: true, offerUntil: '2026-12-09' }), true, NOW)).toBeUndefined();
	});
});
