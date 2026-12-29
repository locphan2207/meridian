import { describe, expect, it } from 'vitest';
import { BAR_RANGES, DRAWER_TABS, type ApiMetricEvent } from '$lib/data/api';
import { MAX_METRIC_BATCH, isClientMetricEvent } from './metrics';
import {
	METRICS_QUEUE_CAP,
	buildMetricEvent,
	chunkMetricEvents,
	isBareTerminalPath,
	isDuplicatePageView,
	pageViewKey,
	pushMetricEvent,
	rangeMetricFor,
	routeMetricFor,
	tabMetricFor
} from './metricsClient';

describe('buildMetricEvent', () => {
	it('attaches normalized ticker on view.terminal and strips invalid symbols', () => {
		expect(buildMetricEvent('view.terminal', 'aapl')).toEqual({ name: 'view.terminal', symbol: 'AAPL' });
		expect(buildMetricEvent('view.terminal', ' brk.b ')).toEqual({ name: 'view.terminal', symbol: 'BRK.B' });
		expect(buildMetricEvent('view.terminal', 'not a ticker')).toEqual({ name: 'view.terminal' });
		expect(buildMetricEvent('view.terminal', '')).toEqual({ name: 'view.terminal' });
		expect(buildMetricEvent('view.terminal')).toEqual({ name: 'view.terminal' });
	});

	it('never attaches symbol to non-terminal events', () => {
		expect(buildMetricEvent('search.query', 'AAPL')).toEqual({ name: 'search.query' });
		expect(buildMetricEvent('watchlist.add', 'NVDA')).toEqual({ name: 'watchlist.add' });
		expect(buildMetricEvent('visit', 'SPY')).toEqual({ name: 'visit' });
	});
});

describe('pushMetricEvent', () => {
	it('appends events without mutating the input array', () => {
		const start: ApiMetricEvent[] = [{ name: 'visit' }];
		const next = pushMetricEvent(start, { name: 'theme.toggle' });
		expect(start).toEqual([{ name: 'visit' }]);
		expect(next).toEqual([{ name: 'visit' }, { name: 'theme.toggle' }]);
	});

	it('caps queue length and drops oldest events when full', () => {
		let queue: ApiMetricEvent[] = [];
		for (let i = 0; i < METRICS_QUEUE_CAP + 5; i++) {
			queue = pushMetricEvent(queue, { name: 'view.terminal', symbol: `S${String.fromCharCode(65 + (i % 26))}` });
		}
		expect(queue).toHaveLength(METRICS_QUEUE_CAP);
		// First 5 (indices 0..4 -> SA..SE) were dropped; index 5 -> SF is now oldest.
		expect(queue[0]).toEqual({ name: 'view.terminal', symbol: 'SF' });
		// Last added is index 104 -> 104 % 26 = 0 -> SA.
		expect(queue[queue.length - 1]).toEqual({ name: 'view.terminal', symbol: 'SA' });
	});

	it('honors custom caps and returns empty when cap <= 0', () => {
		const queue = pushMetricEvent([{ name: 'visit' }, { name: 'theme.toggle' }], { name: 'search.open' }, 2);
		expect(queue).toEqual([{ name: 'theme.toggle' }, { name: 'search.open' }]);
		expect(pushMetricEvent([{ name: 'visit' }], { name: 'theme.toggle' }, 0)).toEqual([]);
	});
});

describe('chunkMetricEvents', () => {
	it('returns empty for an empty queue', () => {
		expect(chunkMetricEvents([])).toEqual([]);
	});

	it('splits batches into chunks of at most MAX_METRIC_BATCH (50)', () => {
		const events: ApiMetricEvent[] = Array.from({ length: 100 }, () => ({ name: 'theme.toggle' }));
		const chunks = chunkMetricEvents(events);
		expect(chunks).toHaveLength(2);
		expect(chunks[0]).toHaveLength(MAX_METRIC_BATCH);
		expect(chunks[1]).toHaveLength(MAX_METRIC_BATCH);
	});

	it('preserves trailing partial chunk and event ordering', () => {
		const events: ApiMetricEvent[] = [
			{ name: 'visit' },
			{ name: 'view.map' },
			{ name: 'map.tile_click' },
			{ name: 'theme.toggle' },
			{ name: 'search.open' }
		];
		const chunks = chunkMetricEvents(events, 2);
		expect(chunks).toEqual([
			[{ name: 'visit' }, { name: 'view.map' }],
			[{ name: 'map.tile_click' }, { name: 'theme.toggle' }],
			[{ name: 'search.open' }]
		]);
	});
});

describe('routeMetricFor & page-view deduplication', () => {
	it('maps every top-level app view route accurately', () => {
		expect(routeMetricFor('/terminal')).toEqual({ name: 'view.terminal' });
		expect(routeMetricFor('/terminal', 'nvda')).toEqual({ name: 'view.terminal', symbol: 'NVDA' });
		expect(routeMetricFor('/terminal/aapl')).toEqual({ name: 'view.terminal', symbol: 'AAPL' });
		expect(routeMetricFor('/terminal/BRK.B/')).toEqual({ name: 'view.terminal', symbol: 'BRK.B' });
		expect(routeMetricFor('/terminal/AAPL/earnings')).toEqual({ name: 'view.terminal', symbol: 'AAPL' });
		expect(routeMetricFor('/terminal/invalid%20symbol')).toEqual({ name: 'view.terminal' });
		expect(routeMetricFor('/map')).toEqual({ name: 'view.map' });
		expect(routeMetricFor('/screener')).toEqual({ name: 'view.screener' });
		expect(routeMetricFor('/screener?f=cap:gt:10B&sort=pct')).toEqual({ name: 'view.screener' });
		expect(routeMetricFor('/macro')).toEqual({ name: 'view.macro' });
		expect(routeMetricFor('/politicians')).toEqual({ name: 'view.congress' });
		expect(routeMetricFor('/politicians/P000197')).toEqual({ name: 'view.congress_member' });
		expect(routeMetricFor('/account')).toEqual({ name: 'view.account' });
		expect(routeMetricFor('/plus')).toEqual({ name: 'view.plus' });
	});

	it('returns null for auth, dev, root, and post-checkout routes', () => {
		expect(routeMetricFor('/')).toBeNull();
		expect(routeMetricFor('/signin')).toBeNull();
		expect(routeMetricFor('/signup')).toBeNull();
		expect(routeMetricFor('/account/action')).toBeNull();
		expect(routeMetricFor('/plus/welcome')).toBeNull();
		expect(routeMetricFor('/plus/stand-in')).toBeNull();
		expect(routeMetricFor('/dev/plus')).toBeNull();
		expect(routeMetricFor('/politicians/P000197/extra')).toBeNull();
	});

	it('detects bare /terminal path cleanly', () => {
		expect(isBareTerminalPath('/terminal')).toBe(true);
		expect(isBareTerminalPath('/terminal/')).toBe(true);
		expect(isBareTerminalPath('/terminal?tab=notes')).toBe(true);
		expect(isBareTerminalPath('/terminal/AAPL')).toBe(false);
		expect(isBareTerminalPath('/map')).toBe(false);
	});

	it('deduplicates back-to-back identical route + symbol views only', () => {
		const nvda = routeMetricFor('/terminal/NVDA')!;
		const bareNvda = routeMetricFor('/terminal', 'NVDA')!;
		const aapl = routeMetricFor('/terminal/AAPL')!;
		const map = routeMetricFor('/map')!;

		expect(isDuplicatePageView(null, nvda)).toBe(false);
		expect(isDuplicatePageView(pageViewKey(nvda), bareNvda)).toBe(true);
		expect(isDuplicatePageView(pageViewKey(nvda), aapl)).toBe(false);
		expect(isDuplicatePageView(pageViewKey(aapl), map)).toBe(false);
		expect(isDuplicatePageView(pageViewKey(map), aapl)).toBe(false);
	});
});

describe('tabMetricFor & rangeMetricFor', () => {
	it('maps every drawer tab to a valid client metric event', () => {
		for (const tab of DRAWER_TABS) {
			const event = tabMetricFor(tab);
			expect(event).toBe(`tab.${tab}`);
			expect(isClientMetricEvent(event)).toBe(true);
		}
	});

	it('maps every chart range (including YTD) to a valid client metric event', () => {
		for (const range of [...BAR_RANGES, 'YTD'] as const) {
			const event = rangeMetricFor(range);
			expect(event).toBe(`chart.range_${range}`);
			expect(isClientMetricEvent(event)).toBe(true);
		}
	});
});
