import type { ApiMapReplay, ApiMapSessions } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import { FRAME_MS, formatAt, frameIndex, isSessionDate, parseAt, stampMinute } from '$lib/domain/mapReplay';
import { metrics } from './metrics.svelte';
import { Resource } from './resource.svelte';

/**
 * The market map's replay: which session, which frame, playing or not
 * (`design/heatmap-replay.md`, section 4).
 *
 * The URL carries the choice — `/map?session=2026-11-05&at=1045` — and the
 * map page syncs it both ways (an outside system, an effect's first job),
 * which keeps `$app/navigation` out of this module. `at` is the frame's
 * minute on the **exchange's** clock, so a link names the same frame for a
 * reader in any zone; absent, it is the last frame, which is where opening
 * replay lands — the map the reader just left, paused.
 *
 * Playback is a timer started by `play()` and stopped by `pause()`, never an
 * effect: a frame changes only because the reader asked (Motion rule 1), and
 * nothing here moves on a poll. It stops on the last frame; it does not loop.
 */

/** The list changes once a day; five minutes, as the edge holds it. */
const LIST_TTL_MS = 5 * 60_000;
/** A stored session never changes once its bases are in. */
const REPLAY_TTL_MS = 10 * 60_000;

const LIST_KEY = 'stored';

const list = new Resource<ApiMapSessions>(
	async (_key, signal) => (provider.mapSessions ? provider.mapSessions(signal) : null),
	{ ttl: LIST_TTL_MS }
);

const replays = new Resource<ApiMapReplay>(
	async (date, signal) => (provider.mapReplay ? provider.mapReplay(date, signal) : null),
	{ ttl: REPLAY_TTL_MS }
);

class ReplayState {
	/** Replay mode is on: the transport is shown and the map takes a frame's colours. */
	open = $state(false);
	/** The session the reader or the URL chose; absent, the newest stored one. */
	chosen = $state<string | undefined>();
	/** The frame, as its exchange minute; absent, the last frame. */
	at = $state<number | undefined>();
	playing = $state(false);

	#timer: ReturnType<typeof setInterval> | null = null;

	sessions = $derived(list.get(LIST_KEY));
	listPending = $derived(list.pending(LIST_KEY));
	listFailure = $derived(list.failure(LIST_KEY));

	/**
	 * Whether the map offers Replay at all. The memory driver keeps no
	 * sessions (`durable: false`) and has no button — unless a session was
	 * stored by hand in this process, which is replayable until the restart.
	 */
	available = $derived(!!this.sessions && (this.sessions.durable || this.sessions.sessions.length > 0));

	session = $derived(this.chosen ?? this.sessions?.sessions[0]?.date);
	entry = $derived(this.sessions?.sessions.find((s) => s.date === this.session));

	replay = $derived(this.session ? replays.get(this.session) : undefined);
	replayPending = $derived(this.session ? replays.pending(this.session) : false);
	replaySettled = $derived(this.session ? replays.settled(this.session) : false);
	replayFailure = $derived(this.session ? replays.failure(this.session) : undefined);

	frames = $derived(this.replay?.frames ?? []);
	index = $derived(frameIndex(this.frames, this.at));
	last = $derived(this.frames.length > 0 && this.index === this.frames.length - 1);

	/** The query string the state stands for: what the page writes into the address. */
	search = $derived.by(() => {
		if (!this.open) return '';
		const params = new URLSearchParams();
		params.set('session', this.session ?? '');
		// Kept until the frames land, so a link's frame survives the first write.
		if (this.at !== undefined && !(this.frames.length && this.last)) params.set('at', formatAt(this.at));
		return `?${params}`;
	});

	/** Idempotent and TTL-gated: the page calls it from an effect. */
	load(force = false): void {
		list.load(LIST_KEY, force);
		// Only a session the list offers: a link to one that expired, or was
		// never stored, is answered from the list without a request that 404s.
		if (this.open && this.entry) replays.load(this.entry.date, force);
	}

	/** The address into state, when it says something else. */
	fromUrl(params: URLSearchParams): void {
		if (!params.has('session')) {
			if (this.open) this.leave();
			return;
		}
		const session = params.get('session') ?? '';
		const chosen = isSessionDate(session) ? session : undefined;
		const at = parseAt(params.get('at'));
		this.open = true;
		if (chosen !== this.chosen) {
			this.pause();
			this.chosen = chosen;
		}
		if (at !== this.at && !this.playing) this.at = at;
	}

	enter(): void {
		this.open = true;
		this.at = undefined;
	}

	leave(): void {
		this.pause();
		this.open = false;
		this.chosen = undefined;
		this.at = undefined;
	}

	choose(date: string): void {
		this.pause();
		this.chosen = date;
		this.at = undefined;
	}

	seek(index: number): void {
		const frames = this.frames;
		if (!frames.length) return;
		const i = Math.max(0, Math.min(frames.length - 1, Math.round(index)));
		this.at = stampMinute(frames[i]);
	}

	step(by: number): void {
		this.pause();
		this.seek(this.index + by);
	}

	/** From the first frame when on the last; one frame every `FRAME_MS`; stops at the close. */
	play(): void {
		if (!this.frames.length || this.playing) return;
		if (this.last) this.seek(0);
		this.playing = true;
		metrics.track('map.replay_play');
		this.#timer = setInterval(() => {
			if (this.index >= this.frames.length - 1) return this.pause();
			this.seek(this.index + 1);
			if (this.last) this.pause();
		}, FRAME_MS);
	}

	pause(): void {
		if (this.#timer) clearInterval(this.#timer);
		this.#timer = null;
		this.playing = false;
	}

	toggle(): void {
		if (this.playing) this.pause();
		else this.play();
	}
}

export const replay = new ReplayState();
