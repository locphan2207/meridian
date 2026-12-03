import { describe, expect, it } from 'vitest';
import { authorization, percentEncode, signatureBase } from './oauth1';

/**
 * X's worked example, "Creating a signature" in its OAuth 1.0a docs: the same
 * request, keys, nonce and timestamp must give its published signature.
 */
const CREDS = {
	consumerKey: 'xvz1evFS4wEEPTGEFPHBog',
	consumerSecret: 'kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw',
	token: '370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb',
	tokenSecret: 'LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE'
};
const URL_ = 'https://api.twitter.com/1.1/statuses/update.json?include_entities=true';
const FORM = [['status', 'Hello Ladies + Gentlemen, a signed OAuth request!']] as const;
const FIXED = { nonce: 'kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg', timestamp: 1318622958 };

describe('OAuth 1.0a', () => {
	it('percent-encodes as RFC 3986 asks', () => {
		expect(percentEncode("Ladies + Gentlemen!*'()")).toBe('Ladies%20%2B%20Gentlemen%21%2A%27%28%29');
		expect(percentEncode('a-b._~')).toBe('a-b._~');
	});

	it('builds the documented signature base string', () => {
		const base = signatureBase('post', URL_, [
			['oauth_consumer_key', CREDS.consumerKey],
			['oauth_nonce', FIXED.nonce],
			['oauth_signature_method', 'HMAC-SHA1'],
			['oauth_timestamp', String(FIXED.timestamp)],
			['oauth_token', CREDS.token],
			['oauth_version', '1.0'],
			...FORM
		]);
		expect(base).toBe(
			'POST&https%3A%2F%2Fapi.twitter.com%2F1.1%2Fstatuses%2Fupdate.json&include_entities%3Dtrue%26oauth_consumer_key%3Dxvz1evFS4wEEPTGEFPHBog%26oauth_nonce%3DkYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg%26oauth_signature_method%3DHMAC-SHA1%26oauth_timestamp%3D1318622958%26oauth_token%3D370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb%26oauth_version%3D1.0%26status%3DHello%2520Ladies%2520%252B%2520Gentlemen%252C%2520a%2520signed%2520OAuth%2520request%2521'
		);
	});

	it('signs with the documented signature', async () => {
		const header = await authorization('POST', URL_, CREDS, { form: FORM, ...FIXED });
		expect(header).toContain('oauth_signature="hCtSmYh%2BiHYCEqBWrE7C7hYmtUk%3D"');
		expect(header.startsWith('OAuth oauth_consumer_key="xvz1evFS4wEEPTGEFPHBog"')).toBe(true);
	});

	it('varies the nonce when none is given', async () => {
		const a = await authorization('POST', 'https://api.x.com/2/tweets', CREDS);
		const b = await authorization('POST', 'https://api.x.com/2/tweets', CREDS);
		expect(a).not.toBe(b);
	});
});
