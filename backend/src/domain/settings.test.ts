/**
 * The patch semantics, at the layer where they are decided.
 *
 * The distinction the whole file turns on: **absent means "leave it", `null`
 * means "there is none"**. Without the second, a pinned symbol could be set and
 * never cleared; without the first, a patch would be a replace and every
 * settings write from the UI would have to send the whole object or silently
 * reset the keys it forgot.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	applySettingsPatch,
	DEFAULT_SETTINGS,
	MAX_REFRESH_SECONDS,
	MIN_REFRESH_SECONDS,
	type SettingsValues
} from './settings.ts';

const base = (): SettingsValues => ({ ...DEFAULT_SETTINGS });

describe('applySettingsPatch', () => {
	it('leaves out what it was not given', () => {
		const next = applySettingsPatch(base(), { chartRange: '1Y' });
		assert.equal(next.chartRange, '1Y');
		assert.equal(next.drawerTab, DEFAULT_SETTINGS.drawerTab);
		assert.equal(next.refreshSeconds, DEFAULT_SETTINGS.refreshSeconds);
	});

	it('takes an empty patch as a no-op rather than a reset', () => {
		assert.deepEqual(applySettingsPatch(base(), {}), base());
	});

	it('does not mutate what it was handed', () => {
		const current = base();
		applySettingsPatch(current, { defaultView: 'map' });
		assert.equal(current.defaultView, 'terminal');
	});

	it('clears the pinned symbol with null, and normalises it otherwise', () => {
		const pinned = applySettingsPatch(base(), { defaultSymbol: ' brk.b ' });
		assert.equal(pinned.defaultSymbol, 'BRK.B');

		const cleared = applySettingsPatch(pinned, { defaultSymbol: null });
		assert.equal('defaultSymbol' in cleared, false);

		// The empty string is the shape a form sends for a field someone emptied,
		// and means the same thing as null here.
		assert.equal('defaultSymbol' in applySettingsPatch(pinned, { defaultSymbol: '' }), false);
	});

	it('refuses rather than clamping a refresh interval', () => {
		assert.throws(() => applySettingsPatch(base(), { refreshSeconds: MIN_REFRESH_SECONDS - 1 }));
		assert.throws(() => applySettingsPatch(base(), { refreshSeconds: MAX_REFRESH_SECONDS + 1 }));
		assert.throws(() => applySettingsPatch(base(), { refreshSeconds: 20.5 }));
		assert.throws(() => applySettingsPatch(base(), { refreshSeconds: Number.NaN }));
		assert.throws(() => applySettingsPatch(base(), { refreshSeconds: '30' as never }));

		assert.equal(
			applySettingsPatch(base(), { refreshSeconds: MIN_REFRESH_SECONDS }).refreshSeconds,
			MIN_REFRESH_SECONDS
		);
	});

	it('will not take a truthy string for a flag', () => {
		assert.throws(() => applySettingsPatch(base(), { showGreeks: 'true' as never }));
		assert.equal(applySettingsPatch(base(), { showGreeks: false }).showGreeks, false);
	});

	it('names the offending field, because a form has to mark one', () => {
		assert.throws(
			() => applySettingsPatch(base(), { drawerTab: 'greeks' as never }),
			(error: any) => {
				assert.equal(error.status, 422);
				assert.equal(error.field, 'drawerTab');
				assert.match(error.message, /overview/, 'the sentence lists what is allowed');
				return true;
			}
		);
	});
});
