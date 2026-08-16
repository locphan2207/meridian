/**
 * A browser, in forty lines.
 *
 * The tests exercise the real HTTP surface — statuses, cookies, CORS, error
 * bodies — but never open a socket, because `createApp` is a function from
 * `Request` to `Response` and `main.ts` is the only thing that needs a port.
 * One test does boot the real server, to cover the adapter itself.
 *
 * The client keeps a cookie jar, which is what makes a session test read the
 * way the flow actually goes: sign up, then call something, rather than
 * threading a token through every call. `Origin` is sent on every request for
 * the same reason a browser does, and the tests that check the CSRF boundary
 * override it deliberately.
 */

import { createApp, type App } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { openDatabase } from '../src/db/open.ts';

export const ORIGIN = 'http://localhost:5173';

export function testApp(overrides: Partial<Config> = {}, now: () => number = Date.now): App {
	const config = loadConfig({
		databasePath: ':memory:',
		allowedOrigins: [ORIGIN],
		cookieSecure: false,
		...overrides
	});
	return createApp(openDatabase(config.databasePath), config, now);
}

export interface Reply<T = any> {
	status: number;
	body: T;
	headers: Headers;
}

/** One "browser": a base URL, a cookie jar, and whatever headers a test adds. */
export class Client {
	#app: App;
	#cookies = new Map<string, string>();
	#origin: string | null;
	#userAgent: string;
	#ip: string;

	constructor(
		app: App,
		options: { origin?: string | null; userAgent?: string; ip?: string } = {}
	) {
		this.#app = app;
		this.#origin = options.origin === undefined ? ORIGIN : options.origin;
		this.#userAgent = options.userAgent ?? 'meridian-tests/1.0';
		this.#ip = options.ip ?? '198.51.100.7';
	}

	get cookie(): string | undefined {
		return this.#cookies.get(this.#app.config.cookieName);
	}

	/** Drops the jar — the same thing as closing the browser. */
	forgetCookies(): void {
		this.#cookies.clear();
	}

	async request<T = any>(
		method: string,
		path: string,
		body?: unknown,
		headers: Record<string, string> = {}
	): Promise<Reply<T>> {
		const sent = new Headers(headers);
		if (this.#origin && !sent.has('origin')) sent.set('origin', this.#origin);
		if (body !== undefined && !sent.has('content-type')) {
			sent.set('content-type', 'application/json');
		}
		if (this.#cookies.size) {
			sent.set(
				'cookie',
				[...this.#cookies].map(([name, value]) => `${name}=${value}`).join('; ')
			);
		}

		const response = await this.#app.handle(
			new Request(`http://localhost:5175${path}`, {
				method,
				headers: sent,
				body: body === undefined ? undefined : JSON.stringify(body)
			}),
			{ ip: this.#ip, userAgent: this.#userAgent }
		);

		for (const raw of response.headers.getSetCookie()) {
			const [pair = '', ...attributes] = raw.split(';');
			const eq = pair.indexOf('=');
			const name = pair.slice(0, eq).trim();
			const value = pair.slice(eq + 1).trim();
			// `Max-Age=0` is a deletion, and a jar that stored it as a cookie
			// called "" would keep the session alive through a sign-out.
			const cleared = attributes.some((a) => /^\s*max-age=0\s*$/i.test(a));
			if (!name) continue;
			if (cleared || !value) this.#cookies.delete(name);
			else this.#cookies.set(name, decodeURIComponent(value));
		}

		const text = await response.text();
		return {
			status: response.status,
			headers: response.headers,
			body: text ? (JSON.parse(text) as T) : (undefined as T)
		};
	}

	get = <T = any>(path: string, headers?: Record<string, string>) =>
		this.request<T>('GET', path, undefined, headers);
	post = <T = any>(path: string, body?: unknown, headers?: Record<string, string>) =>
		this.request<T>('POST', path, body, headers);
	patch = <T = any>(path: string, body?: unknown, headers?: Record<string, string>) =>
		this.request<T>('PATCH', path, body, headers);
	put = <T = any>(path: string, body?: unknown, headers?: Record<string, string>) =>
		this.request<T>('PUT', path, body, headers);
	delete = <T = any>(path: string, body?: unknown, headers?: Record<string, string>) =>
		this.request<T>('DELETE', path, body, headers);
}

export const ACCOUNT = {
	fullName: 'Ada Lovelace',
	email: 'ada@desk.com',
	password: 'analytical1engine'
};

/** Signs a fresh account up and leaves the client holding its session. */
export async function signedUp(
	client: Client,
	overrides: Partial<typeof ACCOUNT & { remember: boolean }> = {}
): Promise<Reply> {
	const reply = await client.post('/api/auth/signup', { ...ACCOUNT, ...overrides });
	if (reply.status !== 201) {
		throw new Error(`signup failed: ${reply.status} ${JSON.stringify(reply.body)}`);
	}
	return reply;
}
