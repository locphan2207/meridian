import { describe, expect, it } from 'vitest';
import { DRAWER_TABS } from '$lib/data/api';
import { displayedTab, notesLinkOf, visibleTabs, withoutNotesLink } from './drawerTabs';
import { notesHref } from './notesLink';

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

describe('the Notes tab', () => {
	it('comes after Option chain, last', () => {
		expect(DRAWER_TABS.at(-1)).toBe('notes');
		expect(DRAWER_TABS.indexOf('notes')).toBe(DRAWER_TABS.indexOf('chain') + 1);
	});
	it('is shown whatever the chain read did', () => {
		expect(visibleTabs(DRAWER_TABS, false, false)).toContain('notes');
		expect(visibleTabs(DRAWER_TABS, false, true)).toContain('notes');
		expect(visibleTabs(DRAWER_TABS, true, true)).toContain('notes');
	});
	it('stays the displayed tab when the chain is hidden', () => {
		expect(displayedTab({ ...base, selected: 'notes', hasChain: false, settled: true })).toBe('notes');
	});
});

describe('notesLinkOf', () => {
	it('reads what notesHref writes', () => {
		const id = '3f1c2a8e-9b4d-4e7a-a1f0-6c2d9e8b7a15';
		expect(notesLinkOf(new URL(notesHref('aapl'), 'https://x').searchParams)).toEqual({});
		expect(notesLinkOf(new URL(notesHref('AAPL', id), 'https://x').searchParams)).toEqual({ note: id });
		expect(notesHref('brk.b', id)).toBe(`/terminal/BRK.B?tab=notes&note=${id}`);
	});
	it('is no link without tab=notes, whatever else is there', () => {
		expect(notesLinkOf('')).toBeUndefined();
		expect(notesLinkOf('?tab=news')).toBeUndefined();
		expect(notesLinkOf('?note=abc')).toBeUndefined();
		expect(notesLinkOf('?tab=NOTES')).toBeUndefined();
	});
	it('opens the tab but highlights nothing for a malformed id', () => {
		expect(notesLinkOf('?tab=notes&note=')).toEqual({});
		expect(notesLinkOf('?tab=notes&note=%3Cscript%3E')).toEqual({});
		expect(notesLinkOf(`?tab=notes&note=${'a'.repeat(65)}`)).toEqual({});
	});
});

describe('withoutNotesLink', () => {
	it('takes tab and note out and keeps the rest', () => {
		expect(withoutNotesLink(new URL('https://x/terminal/AAPL?tab=notes&note=abc'))).toBe('/terminal/AAPL');
		expect(withoutNotesLink(new URL('https://x/terminal/AAPL?x=1&tab=notes&note=abc#top'))).toBe('/terminal/AAPL?x=1#top');
	});
});
