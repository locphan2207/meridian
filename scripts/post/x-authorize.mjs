/**
 * Once, on your own machine: approve the X app as the account that posts, and
 * get the refresh token the poster starts from (`src/lib/domain/xAuth.ts`).
 *
 *   node scripts/post/x-authorize.mjs
 *
 * Node 22.18 or newer, from a checkout of this repository; nothing to install.
 * It asks for the app's OAuth 2.0 Client ID and Client Secret (or reads
 * X_CLIENT_ID and X_CLIENT_SECRET), prints a link, and waits on
 * http://127.0.0.1:8789/callback — the app's callback — for X to send the
 * browser back. Open the link in a browser signed in to X as the account that
 * should post, approve, and the code is traded for tokens at once (X allows
 * thirty seconds). If this machine cannot be reached on that address, paste the
 * address the browser landed on instead.
 *
 * It prints the refresh token: save it as the repository secret
 * X_REFRESH_TOKEN. The poster's first run spends it and keeps the chain itself.
 */

import { createServer } from 'node:http';
import { createInterface } from 'node:readline/promises';

const xa = await import('../../src/lib/domain/xAuth.ts');

const rl = createInterface({ input: process.stdin, output: process.stdout });
const clientId = process.env.X_CLIENT_ID?.trim() || (await rl.question('OAuth 2.0 Client ID: ')).trim();
const clientSecret = process.env.X_CLIENT_SECRET?.trim() || (await rl.question('OAuth 2.0 Client Secret: ')).trim();
if (!clientId || !clientSecret) {
	console.error('Both the Client ID and the Client Secret are needed: Keys & Tokens → OAuth 2.0 in console.x.com.');
	process.exit(2);
}

const verifier = xa.randomToken(48);
const state = xa.randomToken(16);
const link = xa.authorizeUrl({ clientId, state, challenge: await xa.challengeOf(verifier) });

let trading;

/** The address X sent the browser to: trade its code, once, however it arrives. */
function finish(address) {
	return (trading ??= trade(address));
}

async function trade(address) {
	const u = new URL(address, xa.REDIRECT_URI);
	if (u.searchParams.get('error')) throw new Error(`X answered ${u.searchParams.get('error')}: ${u.searchParams.get('error_description') ?? ''}`);
	if (u.searchParams.get('state') !== state) throw new Error('that address is not this run’s: its state does not match');
	const code = u.searchParams.get('code');
	if (!code) throw new Error('that address carries no code');

	const r = await fetch(xa.TOKEN_URL, {
		method: 'POST',
		headers: { authorization: xa.basicAuth(clientId, clientSecret), 'content-type': 'application/x-www-form-urlencoded' },
		body: xa.codeForm({ code, verifier, clientId })
	});
	const tokens = xa.readToken(r.status, await r.json().catch(() => ({})));
	if (!tokens.refresh) throw new Error('X sent no refresh token: the app must ask for offline.access');

	let who = '';
	try {
		const me = await fetch('https://api.x.com/2/users/me', { headers: { authorization: `Bearer ${tokens.access}` } });
		const body = await me.json();
		who = body.data?.username ? `@${body.data.username}` : '';
	} catch {
		// Only a confirmation; the token is what matters.
	}

	console.log(`\nApproved${who ? ` as ${who}` : ''}. Scopes: ${tokens.scope ?? '(not stated)'}`);
	if (who) console.log(`The poster will post as ${who}. If that is the wrong account, sign in as the right one and run this again.`);
	console.log('\nSave this as the repository secret X_REFRESH_TOKEN (Settings → Secrets and variables → Actions):\n');
	console.log(tokens.refresh);
	console.log('\nIt works once: the first run that posts spends it and keeps the next one on the social-state branch.');
}

function bye(code, message) {
	if (message) console.error(`\n${message}`);
	server.close();
	rl.close();
	process.exit(code);
}

const callback = new URL(xa.REDIRECT_URI);
const server = createServer(async (req, res) => {
	if (!req.url?.startsWith(callback.pathname)) {
		res.writeHead(404).end();
		return;
	}
	try {
		await finish(req.url);
		res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end('Done. Go back to the terminal.');
		bye(0);
	} catch (e) {
		res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end(`Not done: ${e.message}`);
		bye(1, e.message);
	}
});
server.on('error', (e) => console.error(`(Not listening on ${callback.host}: ${e.message}. Paste the address instead.)`));
server.listen(Number(callback.port), callback.hostname);

console.log('\n1. In your browser, sign in to X as the account that should post.');
console.log('2. Open this link and approve:\n');
console.log(link);
console.log('\n3. The browser is sent to 127.0.0.1:8789; this script catches it. If the page will not load,');
console.log('   copy its whole address from the address bar and paste it here within thirty seconds.\n');

let pasted = '';
rl.on('close', () => {
	// No terminal to paste into (stdin ended): the callback alone will do.
});
while (!pasted) {
	try {
		pasted = (await rl.question('Address (or wait): ')).trim();
	} catch {
		await new Promise(() => {}); // stdin is closed; wait for the browser
	}
}
try {
	await finish(pasted);
	bye(0);
} catch (e) {
	bye(1, e.message);
}
