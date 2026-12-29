<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { pctOr } from '$lib/domain/format';
	import { macroTapeItems, tapeLayout } from '$lib/domain/marketTape';
	import { indexFunds } from '$lib/state/indexFunds.svelte';
	import { macro } from '$lib/state/macro.svelte';
	import { feed } from '$lib/state/feed.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/*
	 * Unified Market Tape (#203, #484, #523, #525): carries all core market
	 * reads in one continuous bar — the four index funds (SPY, QQQ, DIA, IWM)
	 * plus a hairline divider and the three core macro reads (10Y, 2Y Treasury
	 * par yields and the next FOMC decision date).
	 *
	 * Index funds read `state/indexFunds.svelte.ts` (shared with the inspector
	 * and open terminal, so figures never disagree) and macro reads
	 * `state/macro.svelte.ts` (shared with `/macro` and `RatesBlock`; both
	 * whole and free-tier `macroLocked` responses carry 10Y, 2Y and next FOMC).
	 * Each upstream settles and degrades independently: pending reads draw
	 * skeletons, absent figures draw `—` (never `0`), and only the affected
	 * side dims with `.stale` when a feed fails.
	 *
	 * Layout adapts to available width (`domain/marketTape.ts`):
	 *   - Fits (wide desktop): calmly stationary on one line, right-aligned in
	 *     `TopBar`, with zero duplicate markup and zero unnecessary motion.
	 *   - Overflows (narrow desktop/tablet or the `< 768px` mobile ribbon):
	 *     seamless Nasdaq-style CSS marquee (`translate3d(0) → translate3d(-50%)`)
	 *     with an `aria-hidden="true"` / `tabindex="-1"` duplicate cycle, soft
	 *     alpha edge masks, and smooth pause on `:hover` and `:focus-within`.
	 *   - `prefers-reduced-motion: reduce`: disables the marquee, hides the
	 *     duplicate cycle, and falls back to clean horizontal scroll/swipe.
	 *
	 * Touch-width target exemption (`< 1024px`): on phones (`variant="ribbon"`,
	 * 28px tall) and tablets (`768–1023px`, 24px tall inside the 38px TopBar),
	 * a clipped single-line ticker tape cannot expand to 44px without doubling
	 * top chrome and pushing Signal Read / drawer tabs off the first screen —
	 * hence `data-target-exempt` below 1024px while desktop (`>= 1024px`) stays
	 * verified against the 24px floor.
	 */

	let { variant = 'bar' }: { variant?: 'bar' | 'ribbon' } = $props();

	const touchTargetFloor = new MediaQuery('(max-width: 1023px)');
	const owner = $derived(variant === 'ribbon' ? 'mobile-tape' : 'top-bar');

	$effect(() => {
		const id = owner;
		indexFunds.hold(id, [], { hot: true });
		return () => indexFunds.release(id);
	});

	// Idempotent and TTL-gated (5 min) inside `macro.svelte.ts`.
	$effect(() => {
		macro.load();
	});

	const funds = $derived(indexFunds.rows);
	const macroItems = $derived(
		macroTapeItems({
			answer: macro.answer,
			settled: macro.settled,
			error: macro.error
		})
	);

	let strip: HTMLElement | undefined = $state();
	let group: HTMLElement | undefined = $state();
	let containerWidth = $state(0);
	let trackWidth = $state(0);

	const layout = $derived(tapeLayout(trackWidth, containerWidth));

	// Synchronising an outside system: browser box dimensions via ResizeObserver.
	// Measuring the single primary `.group` (excluding any loop separator) and
	// `.strip` container prevents layout oscillation when toggling marquee mode.
	$effect(() => {
		if (!strip || !group) return;
		const containerEl = strip;
		const groupEl = group;
		const measure = () => {
			containerWidth = containerEl.clientWidth;
			trackWidth = groupEl.getBoundingClientRect().width;
		};
		const observer = new ResizeObserver(measure);
		observer.observe(containerEl);
		observer.observe(groupEl);
		measure();
		return () => observer.disconnect();
	});
</script>

{#snippet tapeItems(clone: boolean)}
	{#each funds as fund (fund.symbol)}
		<a
			href={`/terminal/${fund.symbol}`}
			class="item fund"
			class:target={variant === 'bar'}
			class:stale={feed.stale}
			title={`${fund.index} fund`}
			tabindex={clone ? -1 : undefined}
		>
			<span class="symbol">{fund.symbol}</span>
			{#if fund.pending}
				<span class="move"><Skeleton width="44px" height="9px" /></span>
			{:else}
				<span class="move" data-dir={fund.dir}>{pctOr(fund.pct)}</span>
			{/if}
		</a>
	{/each}

	<span class="divider" aria-hidden="true"></span>

	{#each macroItems as item (item.id)}
		<a
			href={item.href}
			class="item macro-item"
			class:target={variant === 'bar'}
			class:stale={item.stale}
			title={item.title}
			tabindex={clone ? -1 : undefined}
		>
			<span class="label">{item.label}</span>
			{#if item.pending}
				<span class="val"><Skeleton width={item.skeletonWidth} height="9px" /></span>
			{:else}
				<span class="val" class:absent={item.absent}>{item.value}</span>
			{/if}
		</a>
	{/each}
{/snippet}

<!--
	`data-sideways` when overflowing: intentional horizontal tape (marquee in
	normal motion, horizontal swipe under `prefers-reduced-motion`).
	`data-target-exempt` on `variant="ribbon"`: the mobile ribbon is 28px tall by
	design to preserve first-screen space for Signal Read and the drawer tabs.
-->
<div
	class="strip"
	class:ribbon={variant === 'ribbon'}
	class:scrolling={layout.overflow}
	bind:this={strip}
	role="group"
	aria-label="Market tape"
	data-sideways={layout.overflow ? '' : undefined}
	data-target-exempt={variant === 'ribbon' || touchTargetFloor.current ? '' : undefined}
>
	<div class="track" style:--tape-duration={`${layout.durationSec}s`}>
		<div class="cycle">
			<div class="group" bind:this={group}>
				{@render tapeItems(false)}
			</div>
			{#if layout.overflow}
				<span class="loop-sep" aria-hidden="true"></span>
			{/if}
		</div>

		{#if layout.overflow}
			<!-- Duplicate track for seamless -50% marquee wrap; hidden from screen
			     readers and keyboard tab order, and exempt from duplicate target
			     probing while remaining clickable under the pointer. -->
			<div class="cycle clone" aria-hidden="true" data-target-exempt>
				<div class="group">
					{@render tapeItems(true)}
				</div>
				<span class="loop-sep" aria-hidden="true"></span>
			</div>
		{/if}
	</div>
</div>

<style>
	/* Desktop top-bar slot: takes remaining width, right-aligned when stationary. */
	.strip {
		flex: 1 1 0;
		min-width: 0;
		height: 24px;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		overflow: hidden;
		font-size: var(--text-caption);
		white-space: nowrap;
	}

	/* Mobile (< 768px) slim running Nasdaq tape ribbon beneath TopBar. */
	.strip.ribbon {
		flex: none;
		width: 100%;
		height: 28px;
		justify-content: center;
		padding-inline: var(--phone-gutter);
		background: var(--canvas);
		border-bottom: 1px solid var(--seam);
		font-size: var(--text-label);
	}

	.strip.scrolling {
		justify-content: flex-start;
		padding-inline: 0;
		/* Alpha edge fade using full-opacity `--ink-body` so zero literal colours
		   are hard-coded and both dark and light surfaces blend cleanly. */
		mask-image: linear-gradient(
			to right,
			transparent,
			var(--ink-body) 18px,
			var(--ink-body) calc(100% - 18px),
			transparent
		);
		-webkit-mask-image: linear-gradient(
			to right,
			transparent,
			var(--ink-body) 18px,
			var(--ink-body) calc(100% - 18px),
			transparent
		);
	}

	.track {
		display: flex;
		align-items: center;
		width: max-content;
		flex: none;
	}

	@keyframes tape-scroll {
		from {
			transform: translate3d(0, 0, 0);
		}
		to {
			transform: translate3d(-50%, 0, 0);
		}
	}

	.strip.scrolling .track {
		animation: tape-scroll var(--tape-duration, calc(var(--dur-loop) * 12)) linear infinite;
		will-change: transform;
	}

	.strip.scrolling:hover .track,
	.strip.scrolling:focus-within .track {
		animation-play-state: paused;
	}

	.cycle {
		display: inline-flex;
		align-items: center;
		flex: none;
	}

	.group {
		display: inline-flex;
		align-items: center;
		gap: 12px;
		flex: none;
	}

	.strip.ribbon .group {
		gap: 14px;
	}

	.divider {
		width: 1px;
		height: 12px;
		background: var(--ink-line-strong);
		flex: none;
	}

	/* Matches `TAPE_LOOP_GAP_PX` (1px hairline + 16px margin each side = 33px). */
	.loop-sep {
		width: 1px;
		height: 12px;
		margin-inline: 16px;
		background: var(--ink-line-strong);
		flex: none;
	}

	/* 24px tall in desktop TopBar so clip never cuts the target; 28px in mobile ribbon. */
	.item {
		height: 24px;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		color: var(--ink-body);
		text-decoration: none;
		border-radius: var(--r-control);
		flex: none;
	}

	.strip.ribbon .item {
		height: 28px;
	}

	.item:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
	}

	/* A lost feed dims only the affected upstream reads (#425, #525). */
	.item.stale {
		opacity: var(--opacity-stale);
	}

	.symbol {
		font-weight: 600;
		letter-spacing: 0.01em;
		transition: color var(--dur-hover) var(--ease);
	}

	.fund:hover .symbol {
		color: var(--accent-text);
	}

	.move {
		font-family: var(--font-num);
		color: var(--ink-tertiary);
	}

	.move[data-dir='up'] {
		color: var(--up-text);
	}

	.move[data-dir='down'] {
		color: var(--down-text);
	}

	.label {
		font-weight: 600;
		letter-spacing: 0.01em;
		color: var(--ink-tertiary);
		transition: color var(--dur-hover) var(--ease);
	}

	.val {
		font-family: var(--font-num);
		color: var(--ink-value);
		transition: color var(--dur-hover) var(--ease);
	}

	.val.absent {
		color: var(--ink-tertiary);
	}

	.macro-item:hover .label,
	.macro-item:hover .val {
		color: var(--accent-text);
	}

	/* Reduced motion: stop the marquee, drop the duplicate track, and let the
	   reader scroll/swipe smoothly across the single set of reads. */
	@media (prefers-reduced-motion: reduce) {
		.strip.scrolling {
			overflow-x: auto;
			overflow-y: hidden;
			scrollbar-width: none;
			-webkit-overflow-scrolling: touch;
			mask-image: none;
			-webkit-mask-image: none;
		}

		.strip.scrolling::-webkit-scrollbar {
			display: none;
		}

		.strip.ribbon.scrolling {
			padding-inline: var(--phone-gutter);
		}

		.strip.scrolling .track {
			animation: none;
			transform: none;
			will-change: auto;
		}

		.strip.scrolling .cycle.clone,
		.strip.scrolling .loop-sep {
			display: none;
		}
	}
</style>
