<script lang="ts">
	interface Props {
		width?: string;
		height?: string;
		radius?: string;
		/** Bar placeholders pulse instead of shimmering. */
		variant?: 'block' | 'bar';
	}

	let { width = '100%', height = '12px', radius = '4px', variant = 'block' }: Props = $props();
</script>

<span
	class="skeleton"
	class:bar={variant === 'bar'}
	style:width
	style:height
	style:border-radius={radius}
	aria-hidden="true"
></span>

<style>
	/* Skeletons, never spinners — 1.4s shimmer, 1.6s pulse for bars. */
	.skeleton {
		display: block;
		background: rgb(var(--ink) / 0.06);
		position: relative;
		overflow: hidden;
	}

	.skeleton::after {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(
			90deg,
			transparent,
			rgb(var(--ink) / 0.07) 50%,
			transparent
		);
		animation: shimmer 1400ms linear infinite;
	}

	.bar::after {
		animation: pulse 1600ms linear infinite;
		background: rgb(var(--ink) / 0.05);
	}

	@keyframes shimmer {
		from {
			transform: translateX(-100%);
		}
		to {
			transform: translateX(100%);
		}
	}

	@keyframes pulse {
		0%,
		100% {
			opacity: 0.4;
		}
		50% {
			opacity: 1;
		}
	}

	/* Reduced motion drops shimmer and pulse; the tick flash is kept elsewhere. */
	@media (prefers-reduced-motion: reduce) {
		.skeleton::after {
			animation: none;
		}
	}
</style>
