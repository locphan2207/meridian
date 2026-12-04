import { describe, expect, it } from 'vitest';
import {
	approvalSeed,
	authorizeUrl,
	basicAuth,
	challengeOf,
	chooseRefresh,
	codeForm,
	fingerprint,
	parseStored,
	randomToken,
	readToken,
	refreshForm,
	seal,
	siteCallback,
	unseal
} from './xAuth';

const NOW = new Date('2026-12-04T15:00:00Z');

describe('PKCE and the authorize URL', () => {
	it('derives the S256 challenge: base64url of the SHA-256, unpadded', async () => {
		// `printf %s <verifier> | openssl dgst -sha256 -binary | base64 | tr '+/' '-_' | tr -d =`
		expect(await challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWT4mXIo')).toBe('aNcFq7UYoqEiPXYeSCpNqLmCVwM38oPuZzbqnYhEGEU');
	});
	it('makes verifiers of the length RFC 7636 allows, unpadded', () => {
		const v = randomToken();
		expect(v).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(randomToken()).not.toBe(v);
	});
	it('asks for posting, images and a refresh token', () => {
		const u = new URL(authorizeUrl({ clientId: 'abc', state: 's1', challenge: 'c1' }));
		expect(u.origin + u.pathname).toBe('https://x.com/i/oauth2/authorize');
		expect(Object.fromEntries(u.searchParams)).toEqual({
			response_type: 'code',
			client_id: 'abc',
			redirect_uri: 'http://127.0.0.1:8789/callback',
			scope: 'tweet.read tweet.write users.read media.write offline.access',
			state: 's1',
			code_challenge: 'c1',
			code_challenge_method: 'S256'
		});
	});
});

describe('the token endpoint', () => {
	it('authenticates the client with Basic', () => {
		expect(basicAuth('id', 'se:cret')).toBe(`Basic ${btoa('id:se%3Acret')}`);
	});
	it('sends the code with its verifier, and a refresh token alone', () => {
		expect(String(codeForm({ code: 'C', verifier: 'V', clientId: 'id' }))).toBe(
			'grant_type=authorization_code&code=C&code_verifier=V&redirect_uri=http%3A%2F%2F127.0.0.1%3A8789%2Fcallback&client_id=id'
		);
		expect(String(refreshForm('R', 'id'))).toBe('grant_type=refresh_token&refresh_token=R&client_id=id');
	});
	it('reads tokens, and refusals in X’s words', () => {
		expect(readToken(200, { access_token: 'A', refresh_token: 'R', expires_in: 7200, scope: 'tweet.write' })).toEqual({
			access: 'A',
			refresh: 'R',
			expiresIn: 7200,
			scope: 'tweet.write'
		});
		expect(readToken(200, { access_token: 'A' }).refresh).toBeUndefined();
		expect(() => readToken(400, { error: 'invalid_request', error_description: 'Value passed for the token was invalid.' })).toThrow(
			"X's token endpoint answered 400: invalid_request: Value passed for the token was invalid."
		);
		expect(() => readToken(200, {})).toThrow(/no access token/);
	});
});

describe('the kept refresh token', () => {
	it('seals and opens under the same client secret only', async () => {
		const stored = parseStored(await seal('R2', 'seed', 'client-secret', NOW))!;
		expect(stored.savedAt).toBe(NOW.toISOString());
		expect(JSON.stringify(stored)).not.toContain('R2');
		expect(await unseal(stored, 'client-secret')).toBe('R2');
		expect(await unseal(stored, 'another')).toBeUndefined();
	});
	it('reads nothing from a missing or foreign file', () => {
		expect(parseStored(undefined)).toBeUndefined();
		expect(parseStored('not json')).toBeUndefined();
		expect(parseStored('{"v":2}')).toBeUndefined();
	});
	it('spends the chain while it descends from the secret', async () => {
		const seed = await fingerprint('R1');
		const stored = parseStored(await seal('R5', seed, 'cs', NOW))!;
		expect(await chooseRefresh({ stored, secret: 'R1', clientSecret: 'cs' })).toEqual({ token: 'R5', seed, from: 'state' });
		expect(await chooseRefresh({ stored, clientSecret: 'cs' })).toEqual({ token: 'R5', seed, from: 'state' });
	});
	it('takes a replaced secret over the chain, and the secret when the chain will not open', async () => {
		const stored = parseStored(await seal('R5', await fingerprint('R1'), 'cs', NOW))!;
		expect(await chooseRefresh({ stored, secret: 'N1', clientSecret: 'cs' })).toEqual({
			token: 'N1',
			seed: await fingerprint('N1'),
			from: 'secret'
		});
		expect(await chooseRefresh({ stored, secret: 'R1', clientSecret: 'new' })).toMatchObject({ token: 'R1', from: 'secret' });
	});
	it('starts from the secret, and says what to do with neither', async () => {
		expect(await chooseRefresh({ secret: 'R1', clientSecret: 'cs' })).toMatchObject({ token: 'R1', from: 'secret' });
		expect(await chooseRefresh({ clientSecret: 'cs' })).toEqual({ error: expect.stringContaining('Approve X') });
	});
	it('spends a chain the Approve X workflow started while no secret is set, and a secret over it', async () => {
		const seed = approvalSeed(NOW);
		expect(seed).not.toMatch(/^[0-9a-f]{64}$/);
		const stored = parseStored(await seal('R1', seed, 'cs', NOW))!;
		expect(await chooseRefresh({ stored, clientSecret: 'cs' })).toEqual({ token: 'R1', seed, from: 'state' });
		expect(await chooseRefresh({ stored, secret: 'OLD', clientSecret: 'cs' })).toMatchObject({ token: 'OLD', from: 'secret' });
	});
});

describe('the site’s callback', () => {
	it('is under the site, whatever its trailing slash, and travels in both the link and the trade', () => {
		const uri = siteCallback('https://meridianstock.app/');
		expect(uri).toBe('https://meridianstock.app/api/x/callback');
		expect(new URL(authorizeUrl({ clientId: 'a', state: 's', challenge: 'c', redirectUri: uri })).searchParams.get('redirect_uri')).toBe(uri);
		expect(codeForm({ code: 'C', verifier: 'V', clientId: 'a', redirectUri: uri }).get('redirect_uri')).toBe(uri);
	});
});
