/**
 * The one composite read: user, settings and watchlist together.
 *
 * Signup, login and `GET /api/me` all answer with this shape, so a client has a
 * single hydration path. The alternative — three requests before the shell can
 * draw — would put two round trips between a sign-in and the first frame, and
 * would make the watchlist rail render empty and then repopulate, which is
 * exactly the flicker the app's `Skeleton` exists to avoid.
 */

import type { DatabaseSync } from 'node:sqlite';
import type { ApiAccount } from '../api.ts';
import { getSettings, publicSettings } from '../store/settings.ts';
import { publicUser, type UserRow } from '../store/users.ts';
import { getWatchlist } from '../store/watchlist.ts';

export function accountSnapshot(db: DatabaseSync, user: UserRow): ApiAccount {
	return {
		user: publicUser(user),
		settings: publicSettings(getSettings(db, user.id)),
		watchlist: getWatchlist(db, user.id)
	};
}
