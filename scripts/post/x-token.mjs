/**
 * Every run that may post, before it posts: trade the kept refresh token for an
 * access token and keep the new refresh token (`src/lib/domain/xAuth.ts`).
 *
 *   node scripts/post/x-token.mjs --state=state/x-token.json
 *
 * Reads X_CLIENT_ID, X_CLIENT_SECRET and, when set, X_REFRESH_TOKEN (the seed
 * from `x-authorize.mjs`; the Approve X workflow needs none, it seals its token
 * into --state itself). Writes the new refresh token, sealed, to --state — the
 * workflow commits it at once, since the one just spent no longer works — and
 * the access token to $GITHUB_ENV as X_OAUTH2_TOKEN, masked, for the poster.
 * With neither a kept token nor the secret — Approve X never run — it sets no
 * token and exits 0, and the run sends drafts to Discord; a token X refuses
 * fails loudly. Node 22.18 or newer; nothing installed.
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

let text;
try {
	text = readFileSync(STATE, 'utf8');
} catch {
	text = undefined;
}
if (!text && !secret) {
	// Nobody has run Approve X yet: no token, so the poster sends drafts to Discord.
	console.log('[x-token] not approved yet: drafts go to Discord');
	process.exit(0);
}
if (!clientId || !clientSecret) fail('X_CLIENT_ID and X_CLIENT_SECRET must both be set: the app’s OAuth 2.0 keys');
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
	const shadowed = choice.from === 'secret' && xa.parseStored(text) ? ' X_REFRESH_TOKEN is set and wins over the kept token: delete that secret if Approve X was run since.' : '';
	fail(
		`${e.message} — the refresh token (from ${choice.from === 'state' ? 'social-state' : 'X_REFRESH_TOKEN'}) was refused.${shadowed} ` +
			'Run Actions → Approve X and tap Approve on the link it sends to Discord.'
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
