/**
 * robots.txt, as RFC 9309 reads it, for one agent.
 *
 * The scraper obeys the target host's robots.txt for `MeridianScraper`, and
 * for `*` where the file names no group for it. The rules, in short:
 *
 * - A **group** is one or more `User-agent` lines followed by its rules. The
 *   group whose agent matches ours (case-insensitively, as a product token) is
 *   the one that applies; several matching groups are merged. Only when none
 *   matches does the `*` group apply — a file that writes rules for us is not
 *   also read for everyone's.
 * - Of the `Allow` and `Disallow` rules that match a path, the **longest**
 *   wins, and `Allow` wins a tie. `*` matches any run of characters and a
 *   trailing `$` anchors the end. An empty `Disallow:` disallows nothing.
 * - Paths are compared percent-encoded, as they are sent.
 *
 * What a missing or unreadable file means is the caller's decision (RFC 9309
 * §2.3.1: a 4xx is "no rules"; a 5xx or no answer is "disallow everything"),
 * so this file only parses and matches.
 *
 * Pure.
 */

export interface RobotsRule {
	allow: boolean;
	path: string;
}

/** Each group's agents (lower-cased) and its rules, in file order. */
export interface Robots {
	groups: { agents: string[]; rules: RobotsRule[] }[];
}

/** RFC 9309 asks crawlers to read at least 500 KiB; past that the rest is ignored. */
export const ROBOTS_MAX_BYTES = 500 * 1024;

export function parseRobots(text: string): Robots {
	const groups: Robots['groups'] = [];
	let current: Robots['groups'][number] | undefined;
	// Consecutive `User-agent` lines open one group together.
	let collectingAgents = false;

	for (const raw of text.slice(0, ROBOTS_MAX_BYTES).split(/\r\n|\r|\n/)) {
		const line = raw.replace(/#.*$/, '').trim();
		const colon = line.indexOf(':');
		if (colon < 0) continue;
		const key = line.slice(0, colon).trim().toLowerCase();
		const value = line.slice(colon + 1).trim();

		if (key === 'user-agent') {
			if (!collectingAgents || !current) {
				current = { agents: [], rules: [] };
				groups.push(current);
				collectingAgents = true;
			}
			current.agents.push(value.toLowerCase());
			continue;
		}
		if (key === 'allow' || key === 'disallow') {
			collectingAgents = false;
			// A rule before any `User-agent` belongs to no group.
			if (!current) continue;
			if (key === 'disallow' && value === '') continue;
			current.rules.push({ allow: key === 'allow', path: normalisePath(value) });
		}
		// Sitemap, Crawl-delay and the rest are not rules and do not end a group's agents.
	}
	return { groups };
}

/** The rules that apply to `agent`: its own groups merged, else `*`'s. */
export function rulesFor(robots: Robots, agent: string): RobotsRule[] {
	const token = agent.toLowerCase();
	const own = robots.groups.filter((g) => g.agents.some((a) => a !== '*' && a === token));
	const chosen = own.length ? own : robots.groups.filter((g) => g.agents.includes('*'));
	return chosen.flatMap((g) => g.rules);
}

/**
 * Whether `agent` may fetch `pathAndQuery` (the URL's path plus its query, as
 * sent). `/robots.txt` itself is always allowed.
 */
export function robotsAllows(robots: Robots, agent: string, pathAndQuery: string): boolean {
	const path = normalisePath(pathAndQuery || '/');
	if (path === '/robots.txt') return true;
	let best: RobotsRule | undefined;
	for (const rule of rulesFor(robots, agent)) {
		if (!matches(rule.path, path)) continue;
		if (
			!best ||
			rule.path.length > best.path.length ||
			(rule.path.length === best.path.length && rule.allow && !best.allow)
		) {
			best = rule;
		}
	}
	return best ? best.allow : true;
}

/** A robots.txt that disallows everything — what an unreachable file means. */
export const DISALLOW_ALL: Robots = { groups: [{ agents: ['*'], rules: [{ allow: false, path: '/' }] }] };

/** A robots.txt with no rules — what a 4xx means. */
export const ALLOW_ALL: Robots = { groups: [] };

function matches(pattern: string, path: string): boolean {
	const anchored = pattern.endsWith('$');
	const body = anchored ? pattern.slice(0, -1) : pattern;
	const source = body
		.split('*')
		.map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
		.join('.*');
	return new RegExp(`^${source}${anchored ? '$' : ''}`).test(path);
}

/**
 * Percent-encodes what a request would encode, and upper-cases existing
 * escapes, so `/caf%c3%a9` in the file and `/café` in a URL compare equal.
 * `*` and `$` are left for the matcher.
 */
function normalisePath(path: string): string {
	let out = '';
	for (const ch of path) {
		if (/[A-Za-z0-9\-._~!&'()*+,;=:@/?$%]/.test(ch)) out += ch;
		else out += encodeURIComponent(ch);
	}
	return out.replace(/%[0-9a-f]{2}/gi, (m) => m.toUpperCase());
}
