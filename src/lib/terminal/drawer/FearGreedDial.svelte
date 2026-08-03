<script lang="ts">
	import type { Sentiment } from '$lib/domain/sentiment';

	let { s }: { s: Sentiment } = $props();

	// Semicircular gauge: r=54 sweeping 180°, so the arc length is π·r.
	const R = 54;
	const ARC = Math.PI * R;
	const dash = $derived(`${((ARC * s.fg) / 100).toFixed(1)} ${ARC.toFixed(1)}`);
	// -90° puts the needle at the left end; 1.8° per point covers the sweep.
	const needle = $derived(`rotate(${-90 + s.fg * 1.8} 66 62)`);
</script>

<div class="dial">
	<svg viewBox="0 0 132 76" role="img" aria-label="Fear and greed {s.fg} — {s.fgLabel}">
		<path
			d="M12 62 A{R} {R} 0 0 1 120 62"
			fill="none"
			stroke="rgb(var(--ink) / 0.12)"
			stroke-width="8"
			stroke-linecap="round"
		/>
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
	</svg>

	<div class="readout">
		<span class="score" data-tone={s.fgTone}>{s.fg}</span>
		<span class="label">{s.fgLabel}</span>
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
