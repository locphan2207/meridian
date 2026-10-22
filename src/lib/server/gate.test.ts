import { describe, expect, it } from 'vitest';
import { Gate, GateClosed } from './gate';

/** A request that settles only when the test says so. */
function deferred<T = string>() {
	let resolve!: (v: T) => void;
	const promise = new Promise<T>((r) => (resolve = r));
	return { promise, resolve };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

function clock(start = 1_000_000) {
	let t = start;
	return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe('Gate: the concurrency cap', () => {
	it('never has more than the cap out, and queues the rest in order', async () => {
		const gate = new Gate({ concurrency: 3 });
		const work = Array.from({ length: 10 }, () => deferred());
		let out = 0;
		let peak = 0;
		const order: number[] = [];

		const runs = work.map((w, i) =>
			gate.run(async () => {
				out++;
				peak = Math.max(peak, out);
				order.push(i);
				const v = await w.promise;
				out--;
				return v;
			})
		);

		await tick();
		expect(gate.active).toBe(3);
		expect(gate.queued).toBe(7);

		for (const w of work) {
			w.resolve('ok');
			await tick();
		}
		await Promise.all(runs);

		expect(peak).toBe(3);
		expect(order).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
		expect(gate.active).toBe(0);
	});

	it('frees the slot of a request that failed', async () => {
		const gate = new Gate({ concurrency: 1 });
		await expect(gate.run(() => Promise.reject(new Error('socket')))).rejects.toThrow('socket');
		await expect(gate.run(async () => 'next')).resolves.toBe('next');
		expect(gate.active).toBe(0);
	});
});

describe('Gate: the pace', () => {
	it('lets a burst start together, then spaces the rest evenly', async () => {
		const slept: number[] = [];
		const gate = new Gate({
			concurrency: 100,
			ratePerSecond: 10,
			burst: 3,
			now: clock(0).now,
			sleep: async (ms) => void slept.push(ms)
		});

		await Promise.all(Array.from({ length: 6 }, () => gate.run(async () => {})));

		// Three start at once; the next three wait for turns 100ms apart.
		expect(slept).toEqual([100, 200, 300]);
	});

	it('recovers its burst after a quiet spell', async () => {
		const c = clock(0);
		const slept: number[] = [];
		const gate = new Gate({
			concurrency: 10,
			ratePerSecond: 10,
			burst: 2,
			now: c.now,
			sleep: async (ms) => void slept.push(ms)
		});
		await Promise.all([1, 2].map(() => gate.run(async () => {})));
		expect(slept).toEqual([]);
		await gate.run(async () => {});
		expect(slept).toEqual([100]);

		c.advance(10_000);
		await Promise.all([1, 2].map(() => gate.run(async () => {})));
		expect(slept).toEqual([100]);
	});
});

describe('Gate: the cool-down', () => {
	const options = (c: ReturnType<typeof clock>) => ({
		concurrency: 4,
		refusals: [403, 429],
		cooldownMs: 30_000,
		maxCooldownMs: 120_000,
		now: c.now
	});

	it('sends nothing while it lasts, and fails with the refusal it is serving', async () => {
		const c = clock();
		const gate = new Gate(options(c));
		let sent = 0;
		const send = () => gate.run(async () => void sent++);

		await send();
		gate.observe(403, 'nasdaq/chart 403: CDN block page (Access Denied, reference #18.abc)');
		expect(gate.refusal()?.until).toBe(c.now() + 30_000);

		const err = await send().catch((e) => e);
		expect(err).toBeInstanceOf(GateClosed);
		expect(err.refusal.status).toBe(403);
		expect(err.message).toContain('Access Denied');
		expect(sent).toBe(1);

		c.advance(29_999);
		await expect(send()).rejects.toBeInstanceOf(GateClosed);
		expect(sent).toBe(1);

		c.advance(1);
		await send();
		expect(sent).toBe(2);
	});

	it('turns away what was already queued when the refusal landed', async () => {
		const c = clock();
		const gate = new Gate({ ...options(c), concurrency: 1 });
		const first = deferred<number>();

		const running = gate.run(() => first.promise);
		const queued = [gate.run(async () => 'b'), gate.run(async () => 'c')];
		await tick();
		expect(gate.queued).toBe(2);

		gate.observe(429, 'nasdaq/watchlist 429: JSON');
		for (const q of queued) await expect(q).rejects.toBeInstanceOf(GateClosed);
		expect(gate.queued).toBe(0);

		first.resolve(1);
		await expect(running).resolves.toBe(1);
		expect(gate.active).toBe(0);
	});

	it('doubles on each refusal in a row, to the ceiling, and resets on an answer', () => {
		const c = clock();
		const gate = new Gate(options(c));
		const windowAfter = (status: number) => {
			gate.observe(status, 'refused');
			const w = gate.refusal()!.until - c.now();
			c.advance(w);
			return w;
		};

		expect([403, 403, 403, 403].map(windowAfter)).toEqual([30_000, 60_000, 120_000, 120_000]);

		gate.observe(200, 'ok');
		expect(windowAfter(403)).toBe(30_000);
	});

	it('counts a burst that was already out as one refusal, not six', () => {
		const c = clock();
		const gate = new Gate(options(c));
		for (let i = 0; i < 6; i++) gate.observe(403, `refused ${i}`);
		expect(gate.refusal()?.until).toBe(c.now() + 30_000);
		// And keeps the words of the first.
		expect(gate.refusal()?.message).toBe('refused 0');
	});

	it('probes one at a time after a cool-down, until something answers', async () => {
		const c = clock();
		const gate = new Gate(options(c));
		gate.observe(403, 'refused');
		c.advance(30_000);

		const probe = deferred();
		const runs = [gate.run(() => probe.promise), gate.run(async () => 'second')];
		await tick();
		expect(gate.active).toBe(1);
		expect(gate.queued).toBe(1);

		gate.observe(200, 'ok');
		probe.resolve('first');
		await expect(Promise.all(runs)).resolves.toEqual(['first', 'second']);
	});

	it('leaves the gate open on statuses that are not refusals, and on a timeout', async () => {
		const gate = new Gate(options(clock()));
		gate.observe(404, 'no such symbol');
		gate.observe(502, 'vendor');
		gate.observe(0, 'unreachable');
		expect(gate.refusal()).toBeUndefined();
		await expect(gate.run(async () => 'sent')).resolves.toBe('sent');
	});

	it('has no cool-down at all for a host without refusal statuses', () => {
		const gate = new Gate({ concurrency: 2 });
		gate.observe(403, 'refused');
		gate.observe(429, 'refused');
		expect(gate.refusal()).toBeUndefined();
	});
});
