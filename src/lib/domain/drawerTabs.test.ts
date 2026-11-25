import { describe, expect, it } from 'vitest';
import { DRAWER_TABS } from '$lib/data/api';
import { displayedTab, visibleTabs } from './drawerTabs';

const down = { message: 'Cboe unavailable', status: 502 };
const refused = { message: 'Pro only', status: 402 };

describe('visibleTabs', () => {
	it('shows every tab while the chain read is pending or succeeded', () => {
		expect(visibleTabs(DRAWER_TABS, false, undefined)).toEqual([...DRAWER_TABS]);
		expect(visibleTabs(DRAWER_TABS, true, undefined)).toEqual([...DRAWER_TABS]);
	});
	it('hides the chain tab on a feed failure or a refusal', () => {
		for (const f of [down, refused, { message: 'timeout' }]) {
			const tabs = visibleTabs(DRAWER_TABS, false, f);
			expect(tabs).not.toContain('chain');
			expect(tabs).toHaveLength(DRAWER_TABS.length - 1);
		}
	});
	it('keeps the tab for "no listed options" (settled empty, no failure)', () => {
		expect(visibleTabs(DRAWER_TABS, false, undefined)).toContain('chain');
	});
	it('keeps the tab when a chain is in hand behind a failed refresh', () => {
		expect(visibleTabs(DRAWER_TABS, true, down)).toContain('chain');
	});
});

describe('displayedTab', () => {
	const base = { tabs: DRAWER_TABS, fallback: 'overview' as const };
	it('is the selected tab when it is visible', () => {
		expect(displayedTab({ ...base, selected: 'chain', hasChain: true, chainFailure: undefined })).toBe('chain');
		expect(displayedTab({ ...base, selected: 'news', hasChain: false, chainFailure: down })).toBe('news');
	});
	it('falls back to Overview when the selected chain tab is hidden', () => {
		expect(displayedTab({ ...base, selected: 'chain', hasChain: false, chainFailure: down })).toBe('overview');
	});
	it('returns to Option Chain once the chain works, with the selection untouched', () => {
		const selected = 'chain' as const;
		expect(displayedTab({ ...base, selected, hasChain: false, chainFailure: down })).toBe('overview');
		expect(displayedTab({ ...base, selected, hasChain: true, chainFailure: undefined })).toBe('chain');
	});
});
