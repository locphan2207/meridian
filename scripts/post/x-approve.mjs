/**
 * The Approve X workflow's runner (`.github/workflows/x-authorize.yml`): sign
 * Meridian in to X with nothing run by hand but a tap on Approve
 * (`src/lib/domain/xAuth.ts`, `src/lib/domain/xCallback.ts`).
 *
 *   node scripts/post/x-approve.mjs --state=state/x-token.json
 *   node scripts/post/x-approve.mjs --done=@handle      # "X approved as @handle"
 *   node scripts/post/x-approve.mjs --failed="reason"   # "Approve X failed: reason"
 *
 * It makes the PKCE verifier and a 256-bit state, sends the authorize link to
 * Discord (DISCORD_WEBHOOK_URL) and to the run's summary, and polls the site's
 * `/api/x/callback/{state}` (MERIDIAN_BASE, default https://meridianstock.app)
 * every second for ten minutes (--wait=, seconds). The owner taps Approve; X
 * sends the browser to the site, which keeps the code for this runner; the
 * code is traded at once (X allows thirty seconds), the account is looked up,
 * and the refresh token is sealed into --state with an `approvalSeed`, for the
 * workflow to commit to `social-state`. The handle goes to $GITHUB_OUTPUT as
 * `handle`. No token is printed: each is masked in the log as it arrives.
 * Reads X_CLIENT_ID and X_CLIENT_SECRET. Node 22.18 or newer; nothing installed.
 */

import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const xa = await import('../../src/lib/domain/xAuth.ts');

const args = Object.fromEntries(
	process.argv.slice(2).map((a) => {
		const [k, ...v] = a.replace(/^--/, '').split('=');
		return [k, v.length ? v.join('=') : true];
	})
);
const STATE = args.state || 'state/x-token.json';
const BASE = (args.base || process.env.MERIDIAN_BASE || 'https://meridianstock.app').replace(/\/+$/, '');
const WAIT_MS = Number(args.wait || 600) * 1000;
const DISCORD = process.env.DISCORD_WEBHOOK_URL?.trim() || undefined;
const RUN = process.env.GITHUB_RUN_ID
	? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
	: undefined;

const log = (m) => console.log(`[x-approve] ${m}`);
const mask = (v) => process.env.GITHUB_ACTIONS && v && console.log(`::add-mask::${v}`);

async function discord(content) {
	if (!DISCORD) return false;
	try {
		const r = await fetch(`${DISCORD}?wait=true`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ content, allowed_mentions: { parse: [] } })
		});
		if (!r.ok) log(`Discord answered ${r.status}`);
		return r.ok;
	} catch (e) {
		log(`Discord could not be reached: ${e.message}`);
		return false;
	}
}

function summary(markdown) {
	if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

/** Says so where the owner reads, marks it said, and stops. */
async function fail(message) {
	console.error(`[x-approve] ${message}`);
	summary(`**Approve X failed:** ${message}`);
	if (await discord(`Approve X failed: ${message}${RUN ? `\n<${RUN}>` : ''}`) && process.env.GITHUB_ENV) {
		appendFileSync(process.env.GITHUB_ENV, 'X_APPROVE_NOTIFIED=1\n');
	}
	process.exit(1);
}

if (args.done) {
	const who = args.done === true ? '' : ` as ${args.done}`;
	await discord(`X approved${who}. Posting can start.`);
	log(`approved${who}`);
	process.exit(0);
}
if (args.failed) {
	await discord(`Approve X failed: ${args.failed === true ? 'see the run' : args.failed}${RUN ? `\n<${RUN}>` : ''}`);
	process.exit(0);
}

const clientId = process.env.X_CLIENT_ID?.trim();
const clientSecret = process.env.X_CLIENT_SECRET?.trim();
if (!clientId || !clientSecret) await fail('the secrets X_CLIENT_ID and X_CLIENT_SECRET must both be set: the app’s OAuth 2.0 keys from console.x.com');
if (DISCORD && !/^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(DISCORD)) {
	await fail('DISCORD_WEBHOOK_URL is not a webhook URL (https://discord.com/api/webhooks/…)');
}

const verifier = xa.randomToken(48);
const state = xa.randomToken(32);
mask(verifier);
mask(state);
const redirectUri = xa.siteCallback(BASE);
const link = xa.authorizeUrl({ clientId, state, challenge: await xa.challengeOf(verifier), redirectUri });
const minutes = Math.round(WAIT_MS / 60000);

summary(`### Approve Meridian's X app\n\n[Open X's approval page](${link}) — sign in to X as the account that should post, then tap **Approve**. The link works for ${minutes} minutes.`);
const sent = await discord(
	`Approve Meridian's X app: <${link}> — sign in to X as the account that should post, then tap Approve. Link works for ${minutes} minutes.`
);
if (sent) log('the approval link is in Discord');
else if (process.env.GITHUB_STEP_SUMMARY) log('the approval link is on this run’s summary page');
else console.log(`\n${link}\n`); // run by hand, with no Discord: the terminal is the only place left
log(`waiting up to ${minutes} min for ${redirectUri}`);

/* ---- Wait for X to send the owner back ------------------------------------------ */

const poll = `${BASE}${xa.SITE_CALLBACK_PATH}/${state}`;
const deadline = Date.now() + WAIT_MS;
const seen = new Set();
let approval;
while (!approval && Date.now() < deadline) {
	try {
		const r = await fetch(poll, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
		if (r.ok) approval = await r.json();
		else if (r.status !== 404 && !seen.has(r.status)) {
			seen.add(r.status);
			log(`the site answered ${r.status}; still waiting`);
		}
	} catch (e) {
		const why = e.name === 'TimeoutError' ? 'timeout' : e.message;
		if (!seen.has(why)) {
			seen.add(why);
			log(`the site could not be reached (${why}); still waiting`);
		}
	}
	if (!approval) await new Promise((r) => setTimeout(r, 1000));
}
if (!approval) await fail(`nobody tapped Approve within ${minutes} minutes; run Approve X again for a new link`);
if (typeof approval.error === 'string') await fail(`X answered ${approval.error}`);
if (typeof approval.code !== 'string') await fail('the site answered without a code');
mask(approval.code);

/* ---- Trade the code, at once ------------------------------------------------------ */

let tokens;
try {
	const r = await fetch(xa.TOKEN_URL, {
		method: 'POST',
		headers: { authorization: xa.basicAuth(clientId, clientSecret), 'content-type': 'application/x-www-form-urlencoded' },
		body: xa.codeForm({ code: approval.code, verifier, clientId, redirectUri })
	});
	tokens = xa.readToken(r.status, await r.json().catch(() => ({})));
} catch (e) {
	const hint = /invalid_client/.test(e.message)
		? ' — check the secrets X_CLIENT_ID and X_CLIENT_SECRET'
		: /redirect|invalid_request/.test(e.message)
			? ` — is ${redirectUri} among the app's callbacks in console.x.com?`
			: '';
	await fail(`${e.message}${hint}`);
}
mask(tokens.access);
mask(tokens.refresh);
if (!tokens.refresh) await fail('X sent no refresh token: the app must ask for offline.access');

let handle = '';
try {
	const me = await fetch('https://api.x.com/2/users/me', { headers: { authorization: `Bearer ${tokens.access}` }, signal: AbortSignal.timeout(10_000) });
	const body = await me.json();
	if (typeof body.data?.username === 'string' && /^\w{1,15}$/.test(body.data.username)) handle = `@${body.data.username}`;
} catch {
	// Only a confirmation; the token is what matters.
}

mkdirSync(dirname(STATE), { recursive: true });
writeFileSync(STATE, await xa.seal(tokens.refresh, xa.approvalSeed(new Date()), clientSecret, new Date()));
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `handle=${handle}\n`);
summary(`\nApproved${handle ? ` as ${handle}` : ''}. Scopes: ${tokens.scope ?? '(not stated)'}`);
log(`approved${handle ? ` as ${handle}` : ''}; the refresh token is sealed into ${STATE}; scopes ${tokens.scope ?? '(not stated)'}`);
