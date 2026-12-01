<script lang="ts">
	import { BAR_RANGES, VIEWS, type ViewId } from '$lib/data/api';
	import { atDefaults } from '$lib/domain/accountPage';
	import { session } from '$lib/state/session.svelte';
	import { terminal } from '$lib/state/terminal.svelte';
	import SectionFrame from './SectionFrame.svelte';
	import SettingRow from './SettingRow.svelte';

	/**
	 * Preferences (design §5): the ones already saved silently, made visible.
	 *
	 * Every control writes the same state the toolbar does — `terminal.range`,
	 * the two mean toggles — or `session.defaultView`, and the session's one
	 * watcher writes them back, debounced, as it does for the toolbar. So the
	 * chart follows a change made here, and a change made on the chart shows
	 * here; a failed save is quiet, as preferences are everywhere else.
	 */
	let { status, onretry }: { status: 'loading' | 'failed' | 'ready'; onretry: () => void } = $props();

	const VIEW_WORDS: Record<ViewId, string> = {
		terminal: 'Terminal',
		map: 'Map',
		screener: 'Screener'
	};

	const shown = $derived({
		defaultView: session.defaultView,
		chartRange: terminal.range,
		showMean20: terminal.showMean20,
		showMean200: terminal.showMean200
	});
</script>

<SectionFrame id="preferences" title="Preferences" {status} rows={4} {onretry}>
	<SettingRow label="Opens on" id="pref-view" value="Where signing in lands">
		{#snippet control()}
			<div class="segmented" role="radiogroup" aria-labelledby="pref-view">
				{#each VIEWS as v (v)}
					<button
						class="segment"
						class:active={session.defaultView === v}
						role="radio"
						aria-checked={session.defaultView === v}
						onclick={() => (session.defaultView = v)}>{VIEW_WORDS[v]}</button
					>
				{/each}
			</div>
		{/snippet}
	</SettingRow>

	<SettingRow label="Chart range" id="pref-range" value="Also changes when you pick one on the chart">
		{#snippet control()}
			<div class="segmented" role="radiogroup" aria-labelledby="pref-range">
				{#each BAR_RANGES as r (r)}
					<button
						class="segment num"
						class:active={terminal.range === r}
						role="radio"
						aria-checked={terminal.range === r}
						onclick={() => (terminal.range = r)}>{r}</button
					>
				{/each}
			</div>
		{/snippet}
	</SettingRow>

	<SettingRow label="20-day mean" id="pref-mean20" value="A dashed line on the daily ranges">
		{#snippet control()}
			<button
				class="switch"
				role="switch"
				aria-checked={terminal.showMean20}
				aria-labelledby="pref-mean20"
				onclick={() => (terminal.showMean20 = !terminal.showMean20)}
				><span class="knob"></span></button
			>
		{/snippet}
	</SettingRow>

	<SettingRow label="200-day mean" id="pref-mean200" value="A dashed line on the daily ranges">
		{#snippet control()}
			<button
				class="switch"
				role="switch"
				aria-checked={terminal.showMean200}
				aria-labelledby="pref-mean200"
				onclick={() => (terminal.showMean200 = !terminal.showMean200)}
				><span class="knob"></span></button
			>
		{/snippet}
	</SettingRow>

	<div class="reset">
		<button class="action quiet" disabled={atDefaults(shown)} onclick={() => session.resetPrefs()}
			>Reset to Meridian's defaults</button
		>
	</div>
</SectionFrame>

<style>
	.segmented {
		display: flex;
		flex-wrap: wrap;
		gap: 1px;
		padding: 2px;
		background: var(--raised);
		border-radius: var(--r-control);
	}

	.segment {
		min-width: var(--target);
		min-height: var(--target);
		padding: 3px 10px;
		border-radius: var(--r-chip);
		font-size: var(--text-small);
		color: var(--ink-tertiary);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.segment.num {
		font-family: var(--font-num);
	}

	.segment:hover:not(.active) {
		color: var(--ink-body);
	}

	.segment.active {
		background: var(--accent-segment);
		color: var(--accent-text);
	}

	/* A switch: the accent when on, a quiet track when off. It is a control,
	   so cyan; it never says anything about a price. */
	.switch {
		position: relative;
		width: 36px;
		height: 20px;
		border-radius: var(--r-pill);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--ink-border-soft);
		transition: background var(--dur-hover) var(--ease);
	}

	/* The press is the target's height, the track drawn inside it. */
	.switch::after {
		content: '';
		position: absolute;
		top: 50%;
		left: 50%;
		width: max(100%, var(--target));
		height: max(100%, var(--target));
		transform: translate(-50%, -50%);
	}

	.knob {
		position: absolute;
		top: 3px;
		left: 3px;
		width: 14px;
		height: 14px;
		border-radius: 50%;
		background: var(--ink-secondary);
	}

	.switch[aria-checked='true'] {
		background: var(--accent-chip-active);
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.switch[aria-checked='true'] .knob {
		left: 19px;
		background: var(--accent);
	}

	.reset {
		padding: 12px 0 10px;
		border-top: 1px solid var(--ink-rule-soft);
	}
</style>
