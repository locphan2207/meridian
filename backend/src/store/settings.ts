/**
 * Reading and writing the preferences row.
 *
 * The column-to-field mapping is the whole file. It is worth having rather than
 * storing a JSON blob for two reasons: SQLite can enforce that
 * `refresh_seconds` is an integer and a blob cannot, and a migration that adds
 * a preference is then a schema change with a default rather than a rewrite of
 * every row's JSON at read time.
 *
 * SQLite has no boolean, so flags are `0`/`1` and are converted here — the one
 * place they cross between the two representations.
 */

import type { DatabaseSync } from 'node:sqlite';
import type { ApiSettings } from '../api.ts';
import { DEFAULT_SETTINGS, type SettingsValues } from '../domain/settings.ts';
import { iso } from './users.ts';

interface SettingsRow {
	user_id: string;
	default_view: string;
	default_symbol: string | null;
	chart_range: string;
	drawer_tab: string;
	show_greeks: number;
	stream_when_available: number;
	refresh_seconds: number;
	updated_at: number;
}

export interface StoredSettings {
	values: SettingsValues;
	updatedAt: number;
}

/**
 * The row, or the defaults.
 *
 * The fallback exists for one case: a row inserted before a migration that
 * added a setting, read before the migration's default has been backfilled.
 * Everything created through `createUser` has a row from its first millisecond.
 */
export function getSettings(db: DatabaseSync, userId: string): StoredSettings {
	const row = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(userId) as
		| SettingsRow
		| undefined;

	if (!row) return { values: { ...DEFAULT_SETTINGS }, updatedAt: Date.now() };

	const values: SettingsValues = {
		defaultView: row.default_view as SettingsValues['defaultView'],
		chartRange: row.chart_range as SettingsValues['chartRange'],
		drawerTab: row.drawer_tab as SettingsValues['drawerTab'],
		showGreeks: row.show_greeks === 1,
		streamWhenAvailable: row.stream_when_available === 1,
		refreshSeconds: row.refresh_seconds
	};
	// `null` in the column is "no symbol pinned", and the wire shape says that
	// with an absent key rather than a null one.
	if (row.default_symbol) values.defaultSymbol = row.default_symbol;

	return { values, updatedAt: row.updated_at };
}

export function saveSettings(
	db: DatabaseSync,
	userId: string,
	values: SettingsValues,
	now: number
): StoredSettings {
	db.prepare(
		`INSERT INTO user_settings (user_id, default_view, default_symbol, chart_range, drawer_tab, show_greeks, stream_when_available, refresh_seconds, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(user_id) DO UPDATE SET
		   default_view = excluded.default_view,
		   default_symbol = excluded.default_symbol,
		   chart_range = excluded.chart_range,
		   drawer_tab = excluded.drawer_tab,
		   show_greeks = excluded.show_greeks,
		   stream_when_available = excluded.stream_when_available,
		   refresh_seconds = excluded.refresh_seconds,
		   updated_at = excluded.updated_at`
	).run(
		userId,
		values.defaultView,
		values.defaultSymbol ?? null,
		values.chartRange,
		values.drawerTab,
		values.showGreeks ? 1 : 0,
		values.streamWhenAvailable ? 1 : 0,
		values.refreshSeconds,
		now
	);

	return { values, updatedAt: now };
}

export function publicSettings(stored: StoredSettings): ApiSettings {
	return { ...stored.values, updatedAt: iso(stored.updatedAt) };
}
