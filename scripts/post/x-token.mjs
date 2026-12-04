/**
 * Every run that posts, before it posts: trade the kept refresh token for an
 * access token and keep the new refresh token (`src/lib/domain/xAuth.ts`).
 *
 *   node scripts/post/x-token.mjs --state=state/x-token.json
 *
 * Reads X_CLIENT_ID, X_CLIENT_SECRET and X_REFRESH_TOKEN (the seed from
 * `x-authorize.mjs`). Writes the new refresh token, sealed, to --state — the
 * workflow commits it at once, since the one just spent no longer works — and
 * the access token to $GITHUB_ENV as X_OAUTH2_TOKEN, masked, for the poster.
 * Node 22.18 or newer; nothing installed.
 */

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const xa = await import('../../src/lib/domain/xAuth.ts');

const args = Object.fromEntries(
	process.argv.slice(2).map((a) => {
		const [k, ...v] = a.replace(/^--/, '').split('=');
		return [k, v.length ? v.join('=') : true];
	})
);
const STATE = args.state || 'state/x-token.json';
const clientId = process.env.X_CLIENT_ID?.trim();
const clientSecret = process.env.X_CLIENT_SECRET?.trim();
const secret = process.env.X_REFRESH_TOKEN?.trim() || undefined;

function fail(message) {
	console.error(`[x-token] ${message}`);
	process.exit(2);
}

if (!clientId || !clientSecret) fail('X_CLIENT_ID and X_CLIENT_SECRET must both be set: the app’s OAuth 2.0 keys');

let text;
try {
	text = readFileSync(STATE, 'utf8');
} catch {
	text = undefined;
}
const choice = await xa.chooseRefresh({ stored: xa.parseStored(text), secret, clientSecret });
if ('error' in choice) fail(choice.error);

const r = await fetch(xa.TOKEN_URL, {
	method: 'POST',
	headers: { authorization: xa.basicAuth(clientId, clientSecret), 'content-type': 'application/x-www-form-urlencoded' },
	body: xa.refreshForm(choice.token, clientId)
});
let tokens;
try {
	tokens = xa.readToken(r.status, await r.json().catch(() => ({})));
} catch (e) {
	if (/invalid_client/.test(e.message)) fail(`${e.message} — check the secrets X_CLIENT_ID and X_CLIENT_SECRET: the app's OAuth 2.0 keys`);
	fail(
		`${e.message} — the refresh token (from ${choice.from === 'state' ? 'social-state' : 'X_REFRESH_TOKEN'}) was refused. ` +
			'Run `node scripts/post/x-authorize.mjs` and save what it prints as X_REFRESH_TOKEN.'
	);
}

if (process.env.GITHUB_ACTIONS) {
	console.log(`::add-mask::${tokens.access}`);
	if (tokens.refresh) console.log(`::add-mask::${tokens.refresh}`);
}
mkdirSync(dirname(STATE), { recursive: true });
writeFileSync(STATE, await xa.seal(tokens.refresh ?? choice.token, choice.seed, clientSecret, new Date()));
if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `X_OAUTH2_TOKEN=${tokens.access}\n`);
console.log(
	`[x-token] signed in from ${choice.from === 'state' ? 'the kept token' : 'X_REFRESH_TOKEN'}; ` +
		`${tokens.refresh ? 'a new refresh token is kept' : 'X sent no new refresh token, the old one is kept'}; ` +
		`access for ${tokens.expiresIn ?? '?'}s; scopes ${tokens.scope ?? '(not stated)'}`
);
