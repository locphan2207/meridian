import { describe, expect, it } from 'vitest';
import {
	DOCK_ITEM_GAP_PX,
	DOCK_ITEM_SIZE_PX,
	NAV_ITEM_GAP_PX,
	NAV_ITEM_SIZE_PX,
	activeNavIndex,
	navAriaLabel,
	navLensOffsetPx,
	navTooltipText
} from './navRail';

const ITEMS = [
	{ match: '/terminal' },
	{ match: '/map' },
	{ match: '/screener' },
	{ match: '/macro' },
	{ match: '/politicians' }
] as const;

describe('navRail domain helpers (#515, #521)', () => {
	describe('activeNavIndex', () => {
		it('matches each of the five primary destinations and nested sub-routes', () => {
			expect(activeNavIndex('/terminal', ITEMS)).toBe(0);
			expect(activeNavIndex('/terminal/AAPL', ITEMS)).toBe(0);
			expect(activeNavIndex('/terminal/NVDA/signals', ITEMS)).toBe(0);
			expect(activeNavIndex('/map', ITEMS)).toBe(1);
			expect(activeNavIndex('/screener', ITEMS)).toBe(2);
			expect(activeNavIndex('/macro', ITEMS)).toBe(3);
			expect(activeNavIndex('/politicians', ITEMS)).toBe(4);
			expect(activeNavIndex('/politicians/P000197', ITEMS)).toBe(4);
		});

		it('returns -1 on non-destination routes and empty inputs', () => {
			expect(activeNavIndex('/plus', ITEMS)).toBe(-1);
			expect(activeNavIndex('/account', ITEMS)).toBe(-1);
			expect(activeNavIndex('/welcome', ITEMS)).toBe(-1);
			expect(activeNavIndex('/', ITEMS)).toBe(-1);
			expect(activeNavIndex('', ITEMS)).toBe(-1);
			expect(activeNavIndex('/terminal/AAPL', [])).toBe(-1);
		});

		it('ignores empty match prefixes safely', () => {
			expect(activeNavIndex('/plus', [{ match: '' }, { match: '/map' }])).toBe(-1);
			expect(activeNavIndex('/map', [{ match: '' }, { match: '/map' }])).toBe(1);
		});
	});

	describe('navLensOffsetPx', () => {
		it('computes vertical pixel offsets across all five desktop capsule slots', () => {
			expect(NAV_ITEM_SIZE_PX).toBe(40);
			expect(NAV_ITEM_GAP_PX).toBe(4);
			expect(navLensOffsetPx(0, 40, 4)).toBe(0);
			expect(navLensOffsetPx(1, 40, 4)).toBe(44);
			expect(navLensOffsetPx(2, 40, 4)).toBe(88);
			expect(navLensOffsetPx(3, 40, 4)).toBe(132);
			expect(navLensOffsetPx(4, 40, 4)).toBe(176);
			expect(navLensOffsetPx(3)).toBe(132);
		});

		it('computes horizontal pixel offsets across all five mobile dock capsule slots (#521)', () => {
			expect(DOCK_ITEM_SIZE_PX).toBe(44);
			expect(DOCK_ITEM_GAP_PX).toBe(6);
			expect(navLensOffsetPx(0, DOCK_ITEM_SIZE_PX, DOCK_ITEM_GAP_PX)).toBe(0);
			expect(navLensOffsetPx(1, DOCK_ITEM_SIZE_PX, DOCK_ITEM_GAP_PX)).toBe(50);
			expect(navLensOffsetPx(2, DOCK_ITEM_SIZE_PX, DOCK_ITEM_GAP_PX)).toBe(100);
			expect(navLensOffsetPx(3, DOCK_ITEM_SIZE_PX, DOCK_ITEM_GAP_PX)).toBe(150);
			expect(navLensOffsetPx(4, DOCK_ITEM_SIZE_PX, DOCK_ITEM_GAP_PX)).toBe(200);
			expect(navLensOffsetPx(-1, DOCK_ITEM_SIZE_PX, DOCK_ITEM_GAP_PX)).toBe(0);
		});

		it('clamps negative or non-finite indices and dimensions safely to 0', () => {
			expect(navLensOffsetPx(-1, 40, 4)).toBe(0);
			expect(navLensOffsetPx(-5, 40, 4)).toBe(0);
			expect(navLensOffsetPx(Number.NaN, 40, 4)).toBe(0);
			expect(navLensOffsetPx(Number.POSITIVE_INFINITY, 40, 4)).toBe(0);
			expect(navLensOffsetPx(2, -10, 4)).toBe(8);
			expect(navLensOffsetPx(2, 40, -4)).toBe(80);
		});
	});

	describe('navTooltipText and navAriaLabel', () => {
		it('appends (Plus) in tooltips and ", Plus" in aria-label only when locked', () => {
			expect(navTooltipText('Terminal', false)).toBe('Terminal');
			expect(navTooltipText('Macro', false)).toBe('Macro');
			expect(navTooltipText('Macro', true)).toBe('Macro (Plus)');
			expect(navTooltipText('Congress', true)).toBe('Congress (Plus)');

			expect(navAriaLabel('Terminal', false)).toBe('Terminal');
			expect(navAriaLabel('Macro', true)).toBe('Macro, Plus');
			expect(navAriaLabel('Congress', true)).toBe('Congress, Plus');
		});
	});
});
