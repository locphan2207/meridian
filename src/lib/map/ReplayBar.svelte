<script lang="ts">
	import { earlyClose, frameTime, sessionChip } from '$lib/domain/mapReplay';
	import { replay } from '$lib/state/replay.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';

	interface Props {
		/**
		 * Which half to draw. At desk width the page draws both, one block under
		 * the header. On a phone the chips sit in the header's scroll and the
		 * transport is the strip pinned above the bottom bar (`design/heatmap-replay.md`, 390 px).
		 */
		part: 'chips' | 'transport';
		/** The phone's pinned strip: play, the scrubber and the time on one 44px line. */
		strip?: boolean;
	}

	let { part, strip = false }: Props = $props();

	const sessions = $derived(replay.sessions?.sessions ?? []);
	const frames = $derived(replay.frames);
	const early = $derived(earlyClose(frames));
	const date = $derived(replay.session ?? '');

	const time = $derived(
		frames.length ? frameTime(frames[replay.index], date, { last: replay.last, early }) : ''
	);
	const first = $derived(frames.length ? frameTime(frames[0], date) : '');
	const end = $derived(frames.length ? frameTime(frames[frames.length - 1], date) : '');

	/*
	 * Space plays, ← → step, Home and End jump. The scrubber is a native range,
	 * which already answers arrows and Home/End, so those keys are taken here
	 * only off it; Space on a focused button is that button's own press.
	 */
	function onkeydown(event: KeyboardEvent) {
		const target = event.target as HTMLElement;
		const onRange = target instanceof HTMLInputElement && target.type === 'range';
		if (event.key === ' ' && !(target instanceof HTMLButtonElement)) {
			event.preventDefault();
			replay.toggle();
		} else if (!onRange && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
			event.preventDefault();
			replay.step(event.key === 'ArrowLeft' ? -1 : 1);
		} else if (!onRange && (event.key === 'Home' || event.key === 'End')) {
			event.preventDefault();
			replay.pause();
			replay.seek(event.key === 'Home' ? 0 : frames.length - 1);
		}
	}

	function onscrub(event: Event) {
		replay.pause();
		replay.seek(Number((event.currentTarget as HTMLInputElement).value));
	}
</script>

{#if part === 'chips'}
	<div class="chips-row">
		{#if sessions.length}
			<!-- A pick-one list; on a phone it scrolls sideways on purpose. -->
			<div class="chips" role="group" aria-label="Stored sessions" data-sideways>
				{#each sessions as s (s.date)}
					<button
						class="chip"
						class:active={s.date === replay.session}
						aria-pressed={s.date === replay.session}
						onclick={() => replay.choose(s.date)}>{sessionChip(s.date)}</button
					>
				{/each}
			</div>
		{/if}
		<button class="live" onclick={() => replay.leave()} aria-label="Back to the live map">Live ✕</button>
	</div>
{:else}
	<div class="transport" class:strip {onkeydown} role="toolbar" tabindex="-1" aria-label="Replay">
		{#if replay.listFailure}
			<ErrorPanel
				title="Stored sessions are unavailable"
				detail={replay.listFailure.message}
				onretry={() => replay.load(true)}
			/>
		{:else if replay.sessions && !sessions.length}
			<p class="note">No session stored yet — the first is kept after today's close.</p>
		{:else if replay.sessions && !replay.entry}
			<p class="note">No stored session for {sessionChip(date)} — pick one of the sessions above.</p>
		{:else if replay.replayFailure}
			{#if replay.replayFailure.status === 404}
				<p class="note">{replay.replayFailure.message[0].toUpperCase()}{replay.replayFailure.message.slice(1)}.</p>
			{:else}
				<ErrorPanel
					title="This session is unavailable"
					detail={replay.replayFailure.message}
					onretry={() => replay.load(true)}
				/>
			{/if}
		{:else if replay.replaySettled && !replay.replay}
			<p class="note">No stored session for {date}.</p>
		{:else if !frames.length}
			<p class="note">Reading the stored session…</p>
		{:else}
			<button
				class="play"
				onclick={() => replay.toggle()}
				aria-label={replay.playing ? 'Pause' : 'Play'}
				aria-pressed={replay.playing}
			>
				{#if replay.playing}
					<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 3h3v10H4zM9 3h3v10H9z" /></svg>
				{:else}
					<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.5v11l9-5.5z" /></svg>
				{/if}
			</button>
			{#if !strip}
				<button class="step" onclick={() => replay.step(-1)} aria-label="Previous frame" disabled={replay.index === 0}
					>‹</button
				>
				<button class="step" onclick={() => replay.step(1)} aria-label="Next frame" disabled={replay.last}>›</button>
			{/if}

			<div class="scrub">
				<input
					type="range"
					min="0"
					max={frames.length - 1}
					step="1"
					value={replay.index}
					oninput={onscrub}
					aria-label="Frame"
					aria-valuetext={time}
				/>
				{#if !strip}
					<div class="ends" aria-hidden="true"><span>{first}</span><span>{end}</span></div>
				{/if}
			</div>

			<span class="time" aria-live="off">{time}</span>
		{/if}
	</div>
{/if}

<style>
	.chips-row {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}

	.chips {
		display: flex;
		gap: 6px;
		min-width: 0;
		overflow-x: auto;
		scrollbar-width: none;
	}

	.chip,
	.live {
		flex: none;
		font-size: var(--text-small);
		padding: 4px 10px;
		border-radius: var(--r-chip);
		white-space: nowrap;
		color: var(--ink-tertiary);
		border: 1px solid var(--ink-rule);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.chip:hover:not(.active),
	.live:hover {
		color: var(--ink-body);
	}

	.chip.active {
		background: var(--accent-chip-active);
		color: var(--accent-text);
		border-color: transparent;
	}

	.live {
		margin-left: auto;
	}

	.transport {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		min-height: 44px;
	}

	.transport :global(.error) {
		flex: 1;
		margin: 0;
		padding: 12px;
	}

	.note {
		margin: 0;
		font-size: var(--text-ui);
		color: var(--ink-secondary);
	}

	.play,
	.step {
		flex: none;
		display: grid;
		place-items: center;
		border-radius: var(--r-control);
		color: var(--ink-body);
		border: 1px solid var(--ink-rule);
		transition: background var(--dur-hover) var(--ease);
	}

	.play {
		width: 44px;
		height: 44px;
		background: var(--accent-chip);
		color: var(--accent-text);
		border-color: transparent;
	}

	.play svg {
		width: 16px;
		height: 16px;
		fill: currentColor;
	}

	.step {
		width: 32px;
		height: 32px;
		font-size: var(--text-body);
	}

	.step:disabled {
		color: var(--ink-caption);
	}

	.play:hover,
	.step:hover:not(:disabled) {
		background: var(--surface-hover);
	}

	.scrub {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	input[type='range'] {
		width: 100%;
		margin: 0;
		min-height: 24px;
		accent-color: var(--accent);
	}

	.ends {
		font-family: var(--font-num);
		display: flex;
		justify-content: space-between;
		font-size: var(--text-caption);
		color: var(--ink-caption-dim);
	}

	.time {
		font-family: var(--font-num);
		flex: none;
		min-width: 0;
		font-size: var(--text-small);
		color: var(--ink-body);
		white-space: nowrap;
	}

	.strip {
		gap: 10px;
		min-height: 44px;
	}
</style>
