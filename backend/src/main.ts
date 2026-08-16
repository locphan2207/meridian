/**
 * The entry point, and the only file that knows sockets exist.
 *
 * Everything above it deals in `Request` and `Response`, which Node has had as
 * globals since 18 but does not accept as a *server* — `node:http` speaks
 * streams. So this file is the adapter, and keeping it to one file is what lets
 * the rest of the service be tested by calling a function.
 *
 * ## The three things the adapter has to get right
 *
 * **Cap the body before reading it.** A `Content-Length` is a claim; the bytes
 * are the fact. The stream is counted as it arrives and the socket destroyed
 * the moment it passes the cap, because the alternative is buffering whatever
 * anyone chooses to send.
 *
 * **`Set-Cookie` is not one header.** It is the one field that legitimately
 * repeats, and joining the values with a comma — which is what a naive
 * `Object.fromEntries(headers)` does — produces a cookie no browser will parse.
 * `getSetCookie()` is the accessor that keeps them apart.
 *
 * **A `HEAD` gets the headers and no body.** The router serves it from the
 * `GET` handler, so the body has to be dropped here.
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp, type App } from './app.ts';
import { loadConfig, type Config } from './config.ts';
import { openDatabase } from './db/open.ts';
import { clientInfo, MAX_BODY_BYTES } from './http/request.ts';
import { pruneExpiredSessions } from './store/sessions.ts';

/** How often expired session rows are swept. Housekeeping, not enforcement. */
const PRUNE_INTERVAL_MS = 60 * 60_000;

function readBody(req: IncomingMessage): Promise<Buffer | undefined> {
	if (req.method === 'GET' || req.method === 'HEAD') return Promise.resolve(undefined);

	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		let size = 0;

		req.on('data', (chunk: Buffer) => {
			size += chunk.length;
			if (size > MAX_BODY_BYTES) {
				// Destroying is the only way to stop a sender that is not going to
				// stop on its own; a 413 written to a socket still receiving is
				// advisory at best.
				req.destroy();
				reject(new Error('body too large'));
				return;
			}
			chunks.push(chunk);
		});
		req.on('end', () => resolve(Buffer.concat(chunks)));
		req.on('error', reject);
	});
}

function toRequest(req: IncomingMessage, body: Buffer | undefined): Request {
	// The `Host` header is what makes an absolute URL; the scheme is only used
	// for parsing the path and query, never for anything that leaves the process.
	const host = req.headers.host ?? 'localhost';
	const url = new URL(req.url ?? '/', `http://${host}`);

	const headers = new Headers();
	for (const [key, value] of Object.entries(req.headers)) {
		if (value === undefined) continue;
		if (Array.isArray(value)) for (const one of value) headers.append(key, one);
		else headers.set(key, value);
	}

	return new Request(url, {
		method: req.method ?? 'GET',
		headers,
		body: body?.length ? new Uint8Array(body) : undefined
	});
}

async function send(res: ServerResponse, response: Response, isHead: boolean): Promise<void> {
	const headers: Record<string, string | string[]> = {};
	for (const [key, value] of response.headers) {
		if (key.toLowerCase() === 'set-cookie') continue;
		headers[key] = value;
	}
	const cookies = response.headers.getSetCookie();
	if (cookies.length) headers['set-cookie'] = cookies;

	res.writeHead(response.status, headers);

	if (isHead || !response.body) {
		res.end();
		return;
	}

	res.end(Buffer.from(await response.arrayBuffer()));
}

export interface RunningServer {
	app: App;
	port: number;
	close(): Promise<void>;
}

/**
 * Boots the service.
 *
 * Returns the port actually bound, which is what makes `PORT=0` useful: the
 * integration test asks the OS for a free one rather than picking a number and
 * hoping. `close()` shuts the socket, stops the sweep and closes the database,
 * in that order — the reverse of how they were opened.
 */
export async function startServer(config: Config = loadConfig()): Promise<RunningServer> {
	const db = openDatabase(config.databasePath);
	const app = createApp(db, config);

	const server = createServer((req, res) => {
		void (async () => {
			try {
				const body = await readBody(req);
				const request = toRequest(req, body);
				const client = clientInfo(request.headers, req.socket.remoteAddress, config.trustProxy);
				const response = await app.handle(request, client);
				await send(res, response, req.method === 'HEAD');
			} catch (e) {
				// Reaching here means the failure was below the app — a body that
				// overran, a socket that died mid-read. `app.handle` does not throw.
				if (!res.headersSent) {
					res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
					res.end(JSON.stringify({ error: 'Request could not be read', status: 400 }));
				} else {
					res.destroy();
				}
				if (!(e instanceof Error) || e.message !== 'body too large') {
					console.error('[meridian] transport', e);
				}
			}
		})();
	});

	const sweep = setInterval(() => {
		try {
			pruneExpiredSessions(db, Date.now());
		} catch (e) {
			console.error('[meridian] session sweep', e);
		}
	}, PRUNE_INTERVAL_MS);
	// An interval that keeps the event loop alive turns "stop the server" into
	// "wait an hour, then stop the server".
	sweep.unref();

	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(config.port, config.host, resolve);
	});

	const port = (server.address() as AddressInfo).port;

	return {
		app,
		port,
		close: () =>
			new Promise<void>((resolve) => {
				clearInterval(sweep);
				server.close(() => {
					db.close();
					resolve();
				});
				// Idle keep-alive sockets would otherwise hold `close` open for as
				// long as the client feels like.
				server.closeIdleConnections();
			})
	};
}

/**
 * Only when run directly, so importing this module from a test does not start
 * listening on the configured port.
 */
if (import.meta.url === `file://${process.argv[1]}`) {
	const config = loadConfig();
	const running = await startServer(config);

	console.log(
		`[meridian] accounts on http://${config.host}:${running.port} — ` +
			`db ${config.databasePath}, origins ${config.allowedOrigins.join(', ') || '(none)'}`
	);

	for (const signal of ['SIGINT', 'SIGTERM'] as const) {
		process.on(signal, () => {
			void running.close().then(() => process.exit(0));
		});
	}
}
