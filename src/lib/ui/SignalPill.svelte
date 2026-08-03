<script lang="ts">
	import type { Verdict } from '$lib/domain/screenerQuery';

	let { verdict }: { verdict: Verdict } = $props();
</script>

<span class="pill" data-verdict={verdict}>{verdict}</span>

<style>
	.pill {
		font-size: 9px;
		font-weight: 600;
		letter-spacing: 0.06em;
		padding: 1px 6px;
		border-radius: var(--r-pill);
		justify-self: start;
		border: 1px solid;
	}

	.pill[data-verdict='BULLISH'] {
		color: var(--up);
		border-color: var(--up);
	}

	.pill[data-verdict='BEARISH'] {
		color: var(--down);
		border-color: var(--down);
	}

	.pill[data-verdict='NEUTRAL'] {
		color: var(--ink-secondary);
		border-color: var(--ink-border);
	}
</style>
