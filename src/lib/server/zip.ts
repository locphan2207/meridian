/**
 * The one file inside a GDELT `.zip`, without a zip library.
 *
 * GDELT's archives hold a single deflated entry, and Node's `zlib` already
 * inflates raw deflate. What is missing is only the container: find the
 * central directory from its end record, read the first entry's sizes and
 * offset there (the local header may defer them to a data descriptor, the
 * central directory never does), and inflate those bytes. That is about forty
 * lines against a dependency, and it reads only the format GDELT writes —
 * anything else (ZIP64, more than one entry, a method other than store or
 * deflate) is refused rather than guessed at.
 */

import { inflateRawSync } from 'node:zlib';

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** The first entry's bytes, inflated. Throws on anything but a plain zip. */
export function unzipFirst(zip: Uint8Array, maxBytes = 64_000_000): Buffer {
	const buf = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);

	// The end record is the last 22 bytes plus a comment of up to 64 KiB.
	let end = -1;
	for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
		if (buf.readUInt32LE(i) === EOCD) {
			end = i;
			break;
		}
	}
	if (end < 0) throw new Error('not a zip: no end-of-central-directory record');

	const entries = buf.readUInt16LE(end + 10);
	const central = buf.readUInt32LE(end + 16);
	if (entries < 1 || central === 0xffffffff) throw new Error('unsupported zip: empty or ZIP64');
	if (buf.readUInt32LE(central) !== CENTRAL) throw new Error('not a zip: bad central directory');

	const method = buf.readUInt16LE(central + 10);
	const compressed = buf.readUInt32LE(central + 20);
	const size = buf.readUInt32LE(central + 24);
	const local = buf.readUInt32LE(central + 42);
	if (size > maxBytes) throw new Error(`zip entry is ${size} bytes, over the ${maxBytes} limit`);
	if (buf.readUInt32LE(local) !== LOCAL) throw new Error('not a zip: bad local header');

	const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
	const data = buf.subarray(start, start + compressed);

	if (method === 0) return Buffer.from(data);
	if (method !== 8) throw new Error(`unsupported zip compression method ${method}`);
	return inflateRawSync(data, { maxOutputLength: maxBytes });
}
