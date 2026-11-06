import { describe, expect, it } from 'vitest';
import { parseRobots, robotsAllows } from './robots';

const allows = (file: string, path: string, agent = 'MeridianScraper') => robotsAllows(parseRobots(file), agent, path);

describe('robotsAllows', () => {
	it('allows everything with no file content', () => expect(allows('', '/a')).toBe(true));

	it('obeys the * group', () => {
		const f = 'User-agent: *\nDisallow: /private\n';
		expect(allows(f, '/private/x')).toBe(false);
		expect(allows(f, '/public')).toBe(true);
	});

	it('prefers our own group over *, and does not merge them', () => {
		const f = 'User-agent: *\nDisallow: /\n\nUser-agent: MeridianScraper\nDisallow: /secret\n';
		expect(allows(f, '/page')).toBe(true);
		expect(allows(f, '/secret')).toBe(false);
		expect(allows(f, '/page', 'OtherBot')).toBe(false);
	});

	it('matches the agent case-insensitively, and groups consecutive agents', () => {
		const f = 'User-agent: googlebot\nUser-agent: meridianscraper\nDisallow: /x\n';
		expect(allows(f, '/x/1')).toBe(false);
	});

	it('merges several groups for one agent', () => {
		const f = 'User-agent: MeridianScraper\nDisallow: /a\n\nUser-agent: MeridianScraper\nDisallow: /b\n';
		expect(allows(f, '/a')).toBe(false);
		expect(allows(f, '/b')).toBe(false);
	});

	it('lets the longest rule win, and Allow win a tie', () => {
		const f = 'User-agent: *\nDisallow: /docs\nAllow: /docs/public\nAllow: /same\nDisallow: /same\n';
		expect(allows(f, '/docs/private')).toBe(false);
		expect(allows(f, '/docs/public/1')).toBe(true);
		expect(allows(f, '/same')).toBe(true);
	});

	it('reads * and $', () => {
		const f = 'User-agent: *\nDisallow: /*.pdf$\nDisallow: /search*q=\n';
		expect(allows(f, '/files/a.pdf')).toBe(false);
		expect(allows(f, '/files/a.pdf?x=1')).toBe(true);
		expect(allows(f, '/search?q=1')).toBe(false);
	});

	it('ignores an empty Disallow, comments and other keys', () => {
		const f = '# hi\nUser-agent: * # all\nCrawl-delay: 5\nDisallow:\nSitemap: https://x/s.xml\n';
		expect(allows(f, '/anything')).toBe(true);
	});

	it('compares percent-encoded paths', () => {
		const f = 'User-agent: *\nDisallow: /caf%c3%a9\n';
		expect(allows(f, '/caf%C3%A9/menu')).toBe(false);
	});

	it('always allows /robots.txt', () => expect(allows('User-agent: *\nDisallow: /\n', '/robots.txt')).toBe(true));
});
