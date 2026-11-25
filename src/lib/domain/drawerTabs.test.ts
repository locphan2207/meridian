import { describe, expect, it } from 'vitest';
import { DRAWER_TABS } from '$lib/data/api';
import { displayedTab, visibleTabs } from './drawerTabs';

const base = { tabs: DRAWER_TABS, fallback: 'overview' as const };

describe('visibleTabs', () => {
	it('shows every tab while the nearest-expiry read is pending', () => {
		expect(visibleTabs(DRAWER_TABS, false, false)).toEqual([...DRAWER_TABS]);
	});
	it('shows every tab once it has returned a chain', () => {
		expect(visibleTabs(DRAWER_TABS, true, true)).toEqual([...DRAWER_TABS]);
	});
	it('hides the chain tab when the read settled with none: failed, refused or no listed options alike', () => {
		const tabs = visibleTabs(DRAWER_TABS, false, true);
		expect(tabs).not.toContain('chain');
		expect(tabs).toEqual(DRAWER_TABS.filter((t) => t !== 'chain'));
	});
	it('keeps the tab when a chain is in hand behind a failed refresh', () => {
		expect(visibleTabs(DRAWER_TABS, true, true)).toContain('chain');
	});
});

describe('displayedTab', () => {
	it('is the selected tab when it is visible', () => {
		expect(displayedTab({ ...base, selected: 'chain', hasChain: true, settled: true })).toBe('chain');
		expect(displayedTab({ ...base, selected: 'chain', hasChain: false, settled: false })).toBe('chain');
		expect(displayedTab({ ...base, selected: 'news', hasChain: false, settled: true })).toBe('news');
	});
	it('falls back to Overview when the selected chain tab is hidden', () => {
		expect(displayedTab({ ...base, selected: 'chain', hasChain: false, settled: true })).toBe('overview');
	});
	it('returns to Option Chain once a chain is held, with the selection untouched', () => {
		const selected = 'chain' as const;
		expect(displayedTab({ ...base, selected, hasChain: false, settled: true })).toBe('overview');
		expect(displayedTab({ ...base, selected, hasChain: true, settled: true })).toBe('chain');
	});
});
