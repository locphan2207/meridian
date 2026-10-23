<script lang="ts">
	import type { CheckVerdict } from '$lib/domain/checks';

	let { verdict }: { verdict: CheckVerdict } = $props();

	/*
	 * `ABSENT` is a fourth state, and it has to look unlike the other three.
	 *
	 * The pill used to carry only bullish / bearish / neutral, which was enough
	 * while every check read a fixture that had a value for everything. Real
	 * inputs are sparse — an ETF has no analyst coverage, most listings have no
	 * options chain, plenty of names have nobody posting about them — so a check
	 * can now have nothing to read.
	 *
	 * Rendering that as `NEUTRAL` would be the specific error this migration
	 * exists to remove: neutral is a reading, meaning the evidence is balanced.
	 * "No data" means there is no evidence. They must not share a pill.
	 */
	const label = $derived(verdict === 'ABSENT' ? 'NO DATA' : verdict);
</script>

<span class="pill" data-verdict={verdict}>{label}</span>

<style>
	.pill {
		font-size: var(--text-tag);
		font-weight: 600;
		letter-spacing: 0.06em;
		padding: 1px 6px;
		border-radius: var(--r-pill);
		justify-self: start;
		border: 1px solid;
	}

	.pill[data-verdict='BULLISH'] {
		color: var(--verdict-bull-strong);
		border-color: var(--verdict-bull-strong);
	}

	.pill[data-verdict='BEARISH'] {
		color: var(--verdict-bear-strong);
		border-color: var(--verdict-bear-strong);
	}

	.pill[data-verdict='NEUTRAL'] {
		color: var(--ink-secondary);
		border-color: var(--ink-border);
	}

	/* Deliberately the quietest of the four, and dashed: a verdict that isn't
	   there should not compete with three that are. */
	.pill[data-verdict='ABSENT'] {
		color: var(--ink-caption-dim);
		border-color: rgb(var(--ink) / 0.18);
		border-style: dashed;
	}
</style>
