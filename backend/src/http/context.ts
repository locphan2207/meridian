/**
 * What a route handler is handed.
 *
 * One object rather than a positional argument list, because handlers use
 * wildly different subsets of it — `POST /api/auth/login` needs the client
 * address for rate limiting and the config for the cookie, while `GET
 * /api/watchlist` needs neither.
 *
 * The dependencies are *passed in*, not imported from a module-level singleton.
 * That is what lets a test run a whole HTTP surface against an in-memory
 * database in the same process as another one, with no reset step and nothing
 * shared between them.
 */

import type { DatabaseSync } from 'node:sqlite';
import type { Config } from '../config.ts';
import type { RateLimiter } from './rate-limit.ts';
import type { SessionRow } from '../store/sessions.ts';
import type { UserRow } from '../store/users.ts';

/** Where the request came from, as far as it can be known. */
export interface ClientInfo {
	/** Remote address, or the left-most `X-Forwarded-For` hop when proxied. */
	ip: string;
	userAgent: string;
}

/** Set on the context by `requireUser` — never by the bridge. */
export interface Auth {
	user: UserRow;
	session: SessionRow;
}

export interface Ctx {
	request: Request;
	url: URL;
	/** Path parameters, e.g. `{ symbol: 'NVDA' }` for `/api/watchlist/:symbol`. */
	params: Record<string, string>;
	client: ClientInfo;
	db: DatabaseSync;
	config: Config;
	/** Shared across requests; only the credential routes spend from it. */
	limiter: RateLimiter;
	auth?: Auth;
}

export type Handler = (ctx: Ctx) => Response | Promise<Response>;
