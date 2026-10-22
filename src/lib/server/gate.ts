/**
 * Admission to one upstream host: a concurrency cap, and a cool-down after the
 * host has said it is refusing us.
 *
 * Production is one VM, so every request this server makes reaches an upstream
 * from one address. A cold start or a screener page is hundreds of reads in a
 * few seconds, and to a CDN's bot rules that is what a scraper looks like.
 * Nasdaq's CDN answers it by refusing the address for a window — `403` — and
 * keeps refusing while the address keeps asking. Hammering a refusal is what
 * keeps an address on a block list, so:
 *
 * - **The cap** bounds how many requests are out at once. A burst becomes a
 *   queue, which costs the last request in it a little latency and costs the
 *   upstream nothing.
 *
 * - **The pace** bounds how many *start* per second, which the cap alone does
 *   not: measured, Nasdaq answered a screener page in ~30ms a read, and six
 *   slots then put 94 requests on it in one second. A short burst is allowed
 *   (`burst`), past it starts are spaced evenly.
 *
 * - **The cool-down** starts on a refusal status. Until it ends nothing new is
 *   sent; every request — new or already queued — fails at once with the status
 *   and the words of the refusal that started it. The window doubles on each
 *   refusal in a row, up to a ceiling, and the first request after it is the
 *   only one out (the cap drops to one) until something answers, so a host that
 *   is still refusing is asked once per window rather than once per caller.
 *
 * Pure apart from the clock, which is injected, so the tests drive both.
 */

export interface GateOptions {
	/** How many requests may be out at once. */
	concurrency: number;
	/** How many may start per second, on average. Omit for no pace. */
	ratePerSecond?: number;
	/** How many may start back to back before the pace applies. Default 1. */
	burst?: number;
	/** Statuses that mean "this address is being refused". Empty: no cool-down. */
	refusals?: readonly number[];
	/** The first cool-down, in ms. */
	cooldownMs?: number;
	/** The longest one, however many refusals in a row. */
	maxCooldownMs?: number;
	now?: () => number;
	/** Waits `ms`. Injected with `now` so a test can drive both. */
	sleep?: (ms: number) => Promise<void>;
}

/** The refusal a cool-down is serving out. */
export interface Refusal {
	status: number;
	/** The upstream's words for it, as the request that met it recorded them. */
	message: string;
	/** When the cool-down ends, epoch ms. */
	until: number;
}

/** Thrown in place of a request the gate did not send. */
export class GateClosed extends Error {
	constructor(readonly refusal: Refusal) {
		super(refusal.message);
		this.name = 'GateClosed';
	}
}

export class Gate {
	readonly #concurrency: number;
	readonly #refusals: ReadonlySet<number>;
	readonly #cooldownMs: number;
	readonly #maxCooldownMs: number;
	readonly #now: () => number;
	readonly #sleep: (ms: number) => Promise<void>;
	/** Ms between starts at the pace, and how far ahead of it a burst may run. */
	readonly #interval: number;
	readonly #tolerance: number;
	/** When the next start is due at the pace (a GCRA's theoretical arrival time). */
	#due = 0;

	#active = 0;
	#queue: { admit: () => void; reject: (e: unknown) => void }[] = [];
	#refusal: Refusal | undefined;
	/** Refusals since the last answer. Non-zero means probing: one at a time. */
	#strikes = 0;

	constructor(options: GateOptions) {
		this.#concurrency = Math.max(1, options.concurrency);
		this.#refusals = new Set(options.refusals ?? []);
		this.#cooldownMs = options.cooldownMs ?? 30_000;
		this.#maxCooldownMs = options.maxCooldownMs ?? 5 * 60_000;
		this.#now = options.now ?? Date.now;
		this.#sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
		this.#interval = options.ratePerSecond ? 1000 / options.ratePerSecond : 0;
		this.#tolerance = this.#interval * (Math.max(1, options.burst ?? 1) - 1);
	}

	/** Whether `status` is one this host refuses an address with. */
	refuses(status: number): boolean {
		return this.#refusals.has(status);
	}

	/** The cool-down in force, if there is one. */
	refusal(): Refusal | undefined {
		const r = this.#refusal;
		return r && this.#now() < r.until ? r : undefined;
	}

	/** Requests out right now, and waiting for a slot. Diagnostics and tests. */
	get active(): number {
		return this.#active;
	}

	get queued(): number {
		return this.#queue.length;
	}

	/**
	 * Runs `work` once a slot is free and no cool-down is in force.
	 *
	 * Throws `GateClosed` instead of running it during a cool-down — checked on
	 * entry and again on leaving the queue, since a refusal can land while a
	 * request waits.
	 */
	async run<T>(work: () => Promise<T>): Promise<T> {
		const closed = this.refusal();
		if (closed) throw new GateClosed(closed);

		if (this.#active >= this.#limit()) {
			await new Promise<void>((admit, reject) => this.#queue.push({ admit, reject }));
		} else {
			this.#active++;
		}

		try {
			await this.#pace();
			const now = this.refusal();
			if (now) throw new GateClosed(now);
			return await work();
		} finally {
			this.#release();
		}
	}

	/**
	 * Records how the host answered a request this gate admitted.
	 *
	 * A refusal status starts (or lengthens) the cool-down and turns away
	 * everything still queued; any other answer that reached the host ends the
	 * probing. A timeout or a dropped socket is not an answer and changes
	 * nothing.
	 */
	observe(status: number, message: string): void {
		if (this.#refusals.has(status)) {
			// The other requests of a burst that was already out when the first
			// refusal landed are the same refusal, not a second one in a row.
			if (!this.refusal()) {
				const window = Math.min(this.#cooldownMs * 2 ** this.#strikes, this.#maxCooldownMs);
				this.#strikes++;
				this.#refusal = { status, message, until: this.#now() + window };
			}
			// Queued requests never took a slot, so there is nothing to release.
			const closed = new GateClosed(this.#refusal!);
			for (const q of this.#queue.splice(0)) q.reject(closed);
			return;
		}
		if (status > 0) {
			this.#strikes = 0;
			this.#drain();
		}
	}

	/**
	 * Waits for this request's turn at the pace. The turn is reserved before
	 * waiting, synchronously, so concurrent callers are spaced rather than all
	 * waking together.
	 */
	async #pace(): Promise<void> {
		if (!this.#interval) return;
		const now = this.#now();
		const due = Math.max(this.#due, now);
		this.#due = due + this.#interval;
		const wait = due - now - this.#tolerance;
		if (wait > 0) await this.#sleep(wait);
	}

	#limit(): number {
		return this.#strikes > 0 ? 1 : this.#concurrency;
	}

	#release(): void {
		this.#active--;
		this.#drain();
	}

	#drain(): void {
		while (this.#queue.length && this.#active < this.#limit()) {
			this.#active++;
			this.#queue.shift()!.admit();
		}
	}
}
