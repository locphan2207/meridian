<script lang="ts">
	import { NONE } from '$lib/domain/format';
	import type { Sentiment } from '$lib/domain/sentiment';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		s: Sentiment;
		/**
		 * The tape carrying the index has not answered yet.
		 *
		 * The dial already refuses to draw a needle without a score, and that is
		 * right — 50 would assert neutrality, which is a reading rather than the
		 * absence of one. But the readout beneath it printed `—` under the label
		 * the whole time, so an empty gauge over a dash said "there is no fear and
		 * greed index today" during the second before it arrived.
		 */
		pending?: boolean;
	}

	let { s, pending = false }: Props = $props();

	// Semicircular gauge: r=54 sweeping 180°, so the arc length is π·r.
	const R = 54;
	const ARC = Math.PI * R;

	/*
	 * The index is market-wide and may not have arrived. A dial has no honest
	 * resting position — pointing the needle at 50 would assert neutrality, which
	 * is a reading rather than the absence of one — so the arc and needle are
	 * simply not drawn until there is a score.
	 */
	const score = $derived(s.fg);
	const dash = $derived(
		score === undefined ? undefined : `${((ARC * score) / 100).toFixed(1)} ${ARC.toFixed(1)}`
	);
	// -90° puts the needle at the left end; 1.8° per point covers the sweep.
	const needle = $derived(score === undefined ? undefined : `rotate(${-90 + score * 1.8} 66 62)`);
</script>

<div class="dial">
	<svg
		viewBox="0 0 132 76"
		role="img"
		aria-label={pending
			? 'Fear and greed — loading'
			: score === undefined
				? 'Fear and greed — not available'
				: `Fear and greed ${score} — ${s.fgLabel}`}
	>
		<path
			d="M12 62 A{R} {R} 0 0 1 120 62"
			fill="none"
			stroke="rgb(var(--ink) / 0.12)"
			stroke-width="8"
			stroke-linecap="round"
		/>
		{#if dash && needle}
			<path
				d="M12 62 A{R} {R} 0 0 1 120 62"
				fill="none"
				stroke="currentColor"
				stroke-width="8"
				stroke-linecap="round"
				stroke-dasharray={dash}
				class="arc"
				data-tone={s.fgTone}
			/>
			<line
				x1="66"
				y1="62"
				x2="66"
				y2="20"
				stroke="var(--ink-body)"
				stroke-width="2"
				transform={needle}
			/>
			<circle cx="66" cy="62" r="3.5" fill="var(--ink-body)" />
		{/if}
	</svg>

	<div class="readout">
		{#if pending}
			<Skeleton width="46px" height="24px" />
			<span class="label"><Skeleton width="62px" height="8px" /></span>
		{:else}
			<span class="score" data-tone={s.fgTone}>{score ?? NONE}</span>
			<span class="label">{s.fgLabel}</span>
		{/if}
	</div>
</div>

<style>
	.dial {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
	}

	svg {
		width: 132px;
		height: 76px;
		display: block;
	}

	.arc[data-tone='up'] {
		color: var(--up);
	}

	.arc[data-tone='accent'] {
		color: #8ae6f2;
	}

	.arc[data-tone='neutral'] {
		color: var(--ink-body);
	}

	.arc[data-tone='down'] {
		color: var(--down);
	}

	.readout {
		display: flex;
		flex-direction: column;
		align-items: center;
		margin-top: -6px;
	}

	.score {
		font-family: var(--font-display);
		font-size: 25px;
		font-weight: 600;
	}

	.score[data-tone='up'] {
		color: var(--up);
	}

	.score[data-tone='accent'] {
		color: #8ae6f2;
	}

	.score[data-tone='down'] {
		color: var(--down);
	}

	.label {
		font-size: var(--text-label);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--ink-caption);
	}
</style>
