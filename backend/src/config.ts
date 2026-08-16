/**
 * Every knob the service has, resolved once at start.
 *
 * The rule this file follows is the one the app above it follows: **no
 * configuration required**. Each value has a default that produces a working
 * server, so `npm start` in a fresh clone serves accounts against a SQLite file
 * it creates itself. What configuration buys is deployment — a different port,
 * a real origin, a cookie marked `Secure` because there is TLS in front.
 *
 * `.env` is parsed here rather than through `--env-file` so that the file works
 * identically under `npm run dev`, under `node src/main.ts`, and inside a
 * container that runs the entry point directly.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Config {
	port: number;
	host: string;
	/** Absolute path, or the literal `:memory:`. */
	databasePath: string;
	/** Origins allowed to send credentialed requests. Also the CSRF boundary. */
	allowedOrigins: string[];
	cookieName: string;
	cookieSecure: boolean;
	cookieSameSite: 'lax' | 'strict' | 'none';
	/** Lifetime of a "keep me signed in" session. */
	sessionMs: number;
	/** Lifetime of a session where the box was left unchecked. */
	shortSessionMs: number;
	trustProxy: boolean;
}

/** `backend/`, whatever the working directory is when the process starts. */
export const ROOT = fileURLToPath(new URL('..', import.meta.url));

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/**
 * A deliberately small `.env` reader: `KEY=value`, `#` comments, optional
 * surrounding quotes. No interpolation, no multi-line values.
 *
 * Anything already present in the real environment wins, so a container's
 * `-e PORT=8080` is not overridden by a file that happened to be copied in.
 */
function readEnvFile(path: string): Record<string, string> {
	let text: string;
	try {
		text = readFileSync(path, 'utf8');
	} catch {
		return {};
	}

	const out: Record<string, string> = {};
	for (const line of text.split('\n')) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		const eq = trimmed.indexOf('=');
		if (eq === -1) continue;
		const key = trimmed.slice(0, eq).trim();
		let value = trimmed.slice(eq + 1).trim();
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		if (key) out[key] = value;
	}
	return out;
}

function bool(value: string | undefined, fallback: boolean): boolean {
	if (value === undefined || value === '') return fallback;
	return /^(1|true|yes|on)$/i.test(value);
}

function int(value: string | undefined, fallback: number): number {
	const n = Number(value);
	return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/** A loopback bind is the one case where `Secure` would break the cookie. */
function isLoopback(host: string): boolean {
	return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
	const env = { ...readEnvFile(resolve(ROOT, '.env')), ...process.env } as Record<
		string,
		string | undefined
	>;

	const host = env.HOST || '127.0.0.1';
	const rawPath = env.DATABASE_PATH || 'data/meridian.db';
	const sameSite = (env.COOKIE_SAMESITE || 'lax').toLowerCase();

	const config: Config = {
		port: int(env.PORT, 5175),
		host,
		databasePath: rawPath === ':memory:' ? rawPath : resolve(ROOT, rawPath),
		allowedOrigins: (env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
			.split(',')
			.map((o) => o.trim().replace(/\/$/, ''))
			.filter(Boolean),
		cookieName: env.COOKIE_NAME || 'meridian_session',
		cookieSecure:
			env.COOKIE_SECURE === 'auto' || env.COOKIE_SECURE === undefined || env.COOKIE_SECURE === ''
				? !isLoopback(host)
				: bool(env.COOKIE_SECURE, true),
		cookieSameSite: sameSite === 'strict' || sameSite === 'none' ? sameSite : 'lax',
		sessionMs: int(env.SESSION_DAYS, 30) * DAY_MS,
		shortSessionMs: int(env.SESSION_HOURS_WITHOUT_REMEMBER, 12) * HOUR_MS,
		trustProxy: bool(env.TRUST_PROXY, false),
		...overrides
	};

	// A browser silently discards `SameSite=None` without `Secure`, which would
	// present as "sign-in works and then the session vanishes" — the kind of
	// failure worth refusing to start over rather than debugging in a console.
	if (config.cookieSameSite === 'none' && !config.cookieSecure) {
		throw new Error('COOKIE_SAMESITE=none requires COOKIE_SECURE=true — browsers drop the cookie otherwise');
	}

	return config;
}
