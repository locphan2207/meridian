/**
 * The preference schema: defaults, allowed values, and how a patch is applied.
 *
 * Every setting here is something the terminal already lets you choose and then
 * forgets on reload — the range chip, the open drawer tab, the greek columns,
 * the poll interval. Nothing was invented to make the settings screen look
 * fuller. A stored preference the UI cannot act on is worse than a missing one:
 * it reads as a promise, and the product does not keep it.
 *
 * The enums are restated from the app's own constants (`BAR_RANGES` in
 * `data/api.ts`, `TABS` in `state/terminal.svelte.ts`) rather than imported,
 * for the reason `api.ts` gives: two processes, two builds, one shape. The
 * tests assert the lists match what the app ships, which is the cheap half of
 * that trade and the half that catches drift.
 */

import { unprocessable } from '../http/respond.ts';
import type { ApiDrawerTab, ApiRange, ApiSettings, ApiSettingsPatch, ApiView } from '../api.ts';
import { normaliseSymbol } from './symbols.ts';

export const VIEWS: readonly ApiView[] = ['terminal', 'map', 'screener'];
export const RANGES: readonly ApiRange[] = ['1D', '5D', '1M', '3M', '6M', '1Y', '5Y'];
export const DRAWER_TABS: readonly ApiDrawerTab[] = [
	'overview',
	'signals',
	'sentiment',
	'chain',
	'news'
];

/**
 * The poll interval's bounds.
 *
 * The floor is not politeness — it is the upstreams. Nasdaq and Cboe are free
 * and unmetered, and staying that way depends on nobody pointing a five-second
 * loop at them across fifty watchlist rows. The ceiling exists so that "live"
 * still means something: a quote refreshed twice an hour is a different product
 * from the one the status chip is describing.
 */
export const MIN_REFRESH_SECONDS = 10;
export const MAX_REFRESH_SECONDS = 300;

/**
 * What a new account gets.
 *
 * These mirror the app's own initial state — `terminal.range` opens on `3M`,
 * `terminal.tab` on `overview`, `showGreeks` true, and the feed polls every 20
 * seconds — so signing up changes nothing about how the terminal behaves. The
 * settings screen starts as a description of what you already have.
 */
export const DEFAULT_SETTINGS = {
	defaultView: 'terminal' as ApiView,
	defaultSymbol: undefined as string | undefined,
	chartRange: '3M' as ApiRange,
	drawerTab: 'overview' as ApiDrawerTab,
	showGreeks: true,
	streamWhenAvailable: true,
	refreshSeconds: 20
};

export type SettingsValues = Omit<ApiSettings, 'updatedAt'>;

function oneOf<T extends string>(
	value: unknown,
	allowed: readonly T[],
	field: string,
	label: string
): T {
	if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) return value as T;
	throw unprocessable(`${label} must be one of: ${allowed.join(', ')}`, {
		code: 'setting_invalid',
		field
	});
}

function flag(value: unknown, field: string): boolean {
	if (typeof value !== 'boolean') {
		throw unprocessable('That setting is either true or false', {
			code: 'setting_invalid',
			field
		});
	}
	return value;
}

/**
 * Applies a patch to the current values, validating only the keys present.
 *
 * A `PATCH` that carries one key changes one preference. The distinction that
 * matters is between a key that is *absent* and one that is explicitly `null`:
 * absent means "leave it", and `null` on `defaultSymbol` means "there is none".
 * Without the second there would be no way to unpin a symbol, since the empty
 * string is not a value this contract admits.
 */
export function applySettingsPatch(current: SettingsValues, patch: ApiSettingsPatch): SettingsValues {
	const next: SettingsValues = { ...current };

	if ('defaultView' in patch) {
		next.defaultView = oneOf(patch.defaultView, VIEWS, 'defaultView', 'The default view');
	}

	if ('defaultSymbol' in patch) {
		const raw = patch.defaultSymbol;
		if (raw === null || raw === '') {
			delete next.defaultSymbol;
		} else {
			next.defaultSymbol = normaliseSymbol(raw, 'defaultSymbol');
		}
	}

	if ('chartRange' in patch) {
		next.chartRange = oneOf(patch.chartRange, RANGES, 'chartRange', 'The chart range');
	}

	if ('drawerTab' in patch) {
		next.drawerTab = oneOf(patch.drawerTab, DRAWER_TABS, 'drawerTab', 'The drawer tab');
	}

	if ('showGreeks' in patch) next.showGreeks = flag(patch.showGreeks, 'showGreeks');

	if ('streamWhenAvailable' in patch) {
		next.streamWhenAvailable = flag(patch.streamWhenAvailable, 'streamWhenAvailable');
	}

	if ('refreshSeconds' in patch) {
		const seconds = patch.refreshSeconds;
		if (
			typeof seconds !== 'number' ||
			!Number.isFinite(seconds) ||
			!Number.isInteger(seconds) ||
			seconds < MIN_REFRESH_SECONDS ||
			seconds > MAX_REFRESH_SECONDS
		) {
			// Clamping silently would be the friendlier-looking choice and the wrong
			// one: the settings screen would show 10 after someone typed 2, with no
			// account of what happened to their number.
			throw unprocessable(
				`Refresh every ${MIN_REFRESH_SECONDS}–${MAX_REFRESH_SECONDS} seconds`,
				{ code: 'setting_invalid', field: 'refreshSeconds' }
			);
		}
		next.refreshSeconds = seconds;
	}

	return next;
}
