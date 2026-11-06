/**
 * Which network addresses the scraper may connect to.
 *
 * `POST /api/scrape` fetches a URL its caller names, from the server, so it is
 * one careless line away from an SSRF hole: the VM's metadata server
 * (169.254.169.254, `metadata.google.internal`) answers anything on the
 * machine with the service account's token and the instance's attributes,
 * `INGEST_TOKEN` among them, and the dev server and anything else on loopback
 * or the private network trusts a local caller. So only a **public unicast
 * address** is allowed, and everything else — loopback, RFC 1918, link-local,
 * CGNAT, ULA, unspecified, multicast, the documentation and benchmarking
 * ranges, and IPv6 forms that embed an IPv4 address — is refused.
 *
 * The check is on the *address the socket will connect to*, never on the
 * hostname alone: `lib/server/scrape.ts` resolves the name itself, refuses it
 * if any answer is not public, and connects to the address it checked, so a
 * DNS answer that changes between the check and the connect has nothing to
 * change. The hostname rules below are only an early, cheaper refusal of names
 * that are internal by definition.
 *
 * Pure: strings in, booleans out.
 */

/** Names that are internal whatever DNS answers for them. */
const INTERNAL_NAMES = /(^|\.)(localhost|local|internal|localdomain|home\.arpa|in-addr\.arpa|ip6\.arpa)$/i;

/** Whether a hostname is refused before it is resolved. */
export function isInternalName(hostname: string): boolean {
	const name = hostname.replace(/\.$/, '').toLowerCase();
	return name === '' || INTERNAL_NAMES.test(name) || name === 'metadata.google.internal' || name === 'metadata';
}

/** `"10.1.2.3"` -> `[10,1,2,3]`, or `undefined` for anything not dotted-quad. */
export function parseIPv4(text: string): number[] | undefined {
	const parts = text.split('.');
	if (parts.length !== 4) return undefined;
	const octets: number[] = [];
	for (const p of parts) {
		if (!/^\d{1,3}$/.test(p)) return undefined;
		const n = Number(p);
		if (n > 255) return undefined;
		octets.push(n);
	}
	return octets;
}

/** IPv4 ranges that are not public unicast, as [first octets, prefix length]. */
const V4_BLOCKED: [number[], number][] = [
	[[0, 0, 0, 0], 8], // "this network", including 0.0.0.0
	[[10, 0, 0, 0], 8], // RFC 1918
	[[100, 64, 0, 0], 10], // CGNAT, RFC 6598
	[[127, 0, 0, 0], 8], // loopback
	[[169, 254, 0, 0], 16], // link-local, the metadata server
	[[172, 16, 0, 0], 12], // RFC 1918
	[[192, 0, 0, 0], 24], // IETF protocol assignments
	[[192, 0, 2, 0], 24], // TEST-NET-1
	[[192, 88, 99, 0], 24], // 6to4 relay anycast
	[[192, 168, 0, 0], 16], // RFC 1918
	[[198, 18, 0, 0], 15], // benchmarking
	[[198, 51, 100, 0], 24], // TEST-NET-2
	[[203, 0, 113, 0], 24], // TEST-NET-3
	[[224, 0, 0, 0], 4], // multicast
	[[240, 0, 0, 0], 4] // reserved, and 255.255.255.255
];

function v4Number(o: number[]): number {
	return ((o[0] << 24) | (o[1] << 16) | (o[2] << 8) | o[3]) >>> 0;
}

function inV4(o: number[], [base, bits]: [number[], number]): boolean {
	const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
	return (v4Number(o) & mask) >>> 0 === (v4Number(base) & mask) >>> 0;
}

function publicV4(o: number[]): boolean {
	return !V4_BLOCKED.some((range) => inV4(o, range));
}

/**
 * `"fe80::1"` -> eight 16-bit groups, or `undefined`. Accepts a trailing
 * dotted quad (`::ffff:10.0.0.1`) and drops a zone (`%eth0`).
 */
export function parseIPv6(text: string): number[] | undefined {
	let s = text.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
	if (!s.includes(':')) return undefined;

	// A trailing IPv4 becomes two groups.
	const tail = s.match(/:(\d{1,3}(?:\.\d{1,3}){3})$/);
	if (tail) {
		const o = parseIPv4(tail[1]);
		if (!o) return undefined;
		s = s.slice(0, -tail[1].length) + ((o[0] << 8) | o[1]).toString(16) + ':' + ((o[2] << 8) | o[3]).toString(16);
	}

	const halves = s.split('::');
	if (halves.length > 2) return undefined;
	const group = (part: string) => (part === '' ? [] : part.split(':'));
	const head = group(halves[0]);
	const rest = halves.length === 2 ? group(halves[1]) : [];
	const missing = 8 - head.length - rest.length;
	if (halves.length === 2 ? missing < 1 : missing !== 0) return undefined;

	const groups: number[] = [];
	for (const g of [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...rest]) {
		if (!/^[0-9a-f]{1,4}$/.test(g)) return undefined;
		groups.push(parseInt(g, 16));
	}
	return groups;
}

function publicV6(g: number[]): boolean {
	const zeroUpTo = (n: number) => g.slice(0, n).every((x) => x === 0);
	// :: and ::1
	if (zeroUpTo(7) && g[7] <= 1) return false;
	// IPv4-mapped ::ffff:a.b.c.d and IPv4-compatible ::a.b.c.d: judged as the IPv4 they carry.
	const embedded = [g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff];
	if (zeroUpTo(5) && (g[5] === 0xffff || g[5] === 0)) return publicV4(embedded);
	// NAT64 64:ff9b::/96, the same.
	if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return publicV4(embedded);
	// 6to4 2002::/16 carries an IPv4 in groups 1 and 2.
	if (g[0] === 0x2002) return publicV4([g[1] >> 8, g[1] & 0xff, g[2] >> 8, g[2] & 0xff]);
	const first = g[0];
	if ((first & 0xfe00) === 0xfc00) return false; // ULA fc00::/7
	if ((first & 0xffc0) === 0xfe80) return false; // link-local fe80::/10
	if ((first & 0xffc0) === 0xfec0) return false; // site-local, deprecated
	if ((first & 0xff00) === 0xff00) return false; // multicast
	if (first === 0x2001 && g[1] === 0x0db8) return false; // documentation
	if (first === 0x0100 && g.slice(1, 4).every((x) => x === 0)) return false; // discard-only 100::/64
	if (first === 0x2001 && g[1] < 0x200) return false; // 2001::/23, Teredo and IETF assignments
	// Global unicast is 2000::/3; everything outside it is unassigned.
	return (first & 0xe000) === 0x2000;
}

/**
 * Whether `ip` — a literal IPv4 or IPv6 address — is public unicast, the only
 * kind the scraper connects to. Anything that does not parse is refused.
 */
export function isPublicAddress(ip: string): boolean {
	const v4 = parseIPv4(ip);
	if (v4) return publicV4(v4);
	const v6 = parseIPv6(ip);
	if (v6) return publicV6(v6);
	return false;
}
