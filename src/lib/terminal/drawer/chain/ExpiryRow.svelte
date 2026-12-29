<script lang="ts">
	import { tick } from 'svelte';
	import { expiryRow, laterLabel, monthYear, type ExpiryChip } from '$lib/domain/options';
	import { terminal } from '$lib/state/terminal.svelte';

	/**
	 * The expiry control: one row (#244).
	 *
	 * Twenty-four chips wrapped to three rows took about 130px over the grid on
	 * a desk. Now it is the label, the nearest expiries as many as fit, and a
	 * menu button for the rest ("14 later, to Jan 2029"). Which ones fit is
	 * `expiryRow` in `domain/options.ts`, over widths measured from a hidden
	 * copy of every chip — and the chosen expiry is always one of them, so the
	 * row always says what the grid below it is showing.
	 *
	 * Below 768 it is the phone's control instead: every expiry in one sideways
	 * row of 44px chips, under a heading that says how many there are. Both are
	 * drawn and CSS picks one, as everywhere else in the app.
	 *
	 * The menu follows the menu-button pattern, as the account menu does: focus
	 * moves to the chosen item (or the first) on open, the arrows and Home/End
	 * move between items, Escape closes it and hands focus back, Tab closes it
	 * and carries on. No animation on open.
	 */
	let { expiries, current }: { expiries: ExpiryChip[]; current: string } = $props();

	const selected = $derived(terminal.expiry ?? current);

	/** The chips' gap, in px — the same figure as `.chips { gap }` below. */
	const GAP = 4;

	let rowWidth = $state(0);
	let labelWidth = $state(0);
	let menuWidth = $state(0);
	let widths = $state<number[]>([]);

	// The label's own right margin is 8px, so its share of the row is that more.
	// The row's own gaps (label | chips | spacer | menu) are two more than
	// `expiryRow` counts, less the 4px the chips' negative margin gives back:
	// without them the chosen chip ran 4px past the row's edge at 1024 when the
	// menu's last expiry was chosen.
	const fitted = $derived(
		expiryRow(expiries, selected, widths, rowWidth - labelWidth - 8 - 2 * GAP, GAP, menuWidth)
	);
	// The widest the menu's face can be, so the fit does not flip as its count changes.
	const widestLater = $derived(laterLabel(expiries.slice(1)));
	const lastListed = $derived(expiries.at(-1));

	let open = $state(false);
	let root = $state<HTMLElement>();
	let button = $state<HTMLButtonElement>();
	let menu = $state<HTMLElement>();

	const items = () => [...(menu?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];

	function choose(date: string) {
		if (date === selected) return;
		terminal.setExpiry(date);
	}

	function close(refocus: boolean) {
		open = false;
		if (refocus) button?.focus();
	}

	async function toggle() {
		open = !open;
		if (open) {
			await tick();
			const all = items();
			(all.find((el) => el.getAttribute('aria-checked') === 'true') ?? all[0])?.focus();
		}
	}

	function pick(date: string) {
		choose(date);
		close(true);
	}

	function onMenuKey(event: KeyboardEvent) {
		const all = items();
		const at = all.indexOf(document.activeElement as HTMLElement);
		const move = (to: number) => {
			event.preventDefault();
			all[(to + all.length) % all.length]?.focus();
		};

		if (event.key === 'ArrowDown') move(at + 1);
		else if (event.key === 'ArrowUp') move(at - 1);
		else if (event.key === 'Home') move(0);
		else if (event.key === 'End') move(all.length - 1);
		else if (event.key === 'Escape') {
			event.preventDefault();
			close(true);
		} else if (event.key === 'Tab') close(false);
	}

	/*
	 * On a phone the chosen chip is scrolled into its track — chosen from the
	 * search overlay, or before a reload, it can be twenty chips along. An
	 * outside system (the track's scroll position), so an effect.
	 */
	let phoneTrack = $state<HTMLElement>();
	$effect(() => {
		const track = phoneTrack;
		const chip = track?.querySelector<HTMLElement>(`[data-date="${selected}"]`);
		if (!track || !chip || !track.clientWidth) return;
		const start = chip.offsetLeft;
		const end = start + chip.offsetWidth;
		if (start < track.scrollLeft || end > track.scrollLeft + track.clientWidth) {
			track.scrollLeft = Math.max(0, start - 12);
		}
	});

	function onWindowPointer(event: PointerEvent) {
		if (open && root && !root.contains(event.target as Node)) close(false);
	}
</script>

<svelte:window onpointerdown={onWindowPointer} />

{#snippet face(expiry: ExpiryChip)}
	{expiry.label}<span class="dte">{expiry.dte}d</span>
{/snippet}

<div class="desk" bind:clientWidth={rowWidth} bind:this={root}>
	<span class="title" bind:offsetWidth={labelWidth}>Expiry</span>
	<div class="chips">
		{#each fitted.shown as expiry (expiry.date)}
			<button
				type="button"
				class="chip"
				aria-pressed={expiry.date === selected}
				onclick={() => choose(expiry.date)}
			>
				{@render face(expiry)}
			</button>
		{/each}
	</div>
	<span class="spacer"></span>
	{#if fitted.later.length}
		<div class="more">
			<button
				bind:this={button}
				type="button"
				class="menu-button"
				aria-haspopup="menu"
				aria-expanded={open}
				aria-controls="expiry-menu"
				onclick={toggle}
				onkeydown={(event) => {
					if (event.key === 'Escape' && open) close(true);
				}}
			>
				{laterLabel(fitted.later)}
				<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"
					><path d="m2 3.5 3 3 3-3"></path></svg
				>
			</button>
			{#if open}
				<div
					bind:this={menu}
					id="expiry-menu"
					class="menu"
					role="menu"
					tabindex="-1"
					aria-label="Later expiries"
					onkeydown={onMenuKey}
				>
					{#each fitted.later as expiry (expiry.date)}
						<button
							type="button"
							class="item"
							role="menuitemradio"
							aria-checked={expiry.date === selected}
							tabindex="-1"
							onclick={() => pick(expiry.date)}
						>
							<span>{expiry.long}</span><span class="dte">{expiry.dte}d</span>
						</button>
					{/each}
				</div>
			{/if}
		</div>
	{/if}

	<!-- Every chip and the menu's widest face, drawn unseen, for their widths. -->
	<div class="measure" aria-hidden="true">
		{#each expiries as expiry, i (expiry.date)}
			<span class="chip" bind:offsetWidth={widths[i]}>{@render face(expiry)}</span>
		{/each}
		<span class="menu-button" bind:offsetWidth={menuWidth}>
			{widestLater}
			<svg width="10" height="10" viewBox="0 0 10 10"></svg>
		</span>
	</div>
</div>

<section class="phone" aria-label="Expiry">
	<div class="phone-head">
		<h2 class="title">Expiry</h2>
		{#if lastListed}
			<span class="count">{expiries.length} listed, to {monthYear(lastListed.date)}</span>
		{/if}
	</div>
	<!-- One deliberate sideways row: a pick-one control reads across. -->
	<div class="track" data-sideways bind:this={phoneTrack}>
		{#each expiries as expiry (expiry.date)}
			<button
				type="button"
				data-date={expiry.date}
				class="chip"
				aria-pressed={expiry.date === selected}
				onclick={() => choose(expiry.date)}
			>
				{@render face(expiry)}
			</button>
		{/each}
	</div>
</section>

<style>
	.desk {
		position: relative;
		display: flex;
		align-items: center;
		gap: 4px;
	}

	.title {
		flex: none;
		margin: 0 8px 0 0;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	.chips {
		flex: 0 1 auto;
		min-width: 0;
		display: flex;
		gap: 4px;
		/* Holds the one frame before the chips are measured. Padded so a
		   focus ring is not cut by it. */
		overflow: hidden;
		padding: 2px;
		margin: -2px;
	}

	.spacer {
		flex: 1 1 0;
	}

	.chip {
		flex: none;
		display: flex;
		align-items: baseline;
		gap: 6px;
		height: 32px;
		padding: 0 12px;
		border-radius: var(--r-control);
		font-size: var(--text-ui);
		line-height: 32px;
		white-space: nowrap;
		color: var(--ink-secondary);
	}

	button.chip:hover:not([aria-pressed='true']) {
		background: var(--surface-hover);
		color: var(--ink-body);
	}

	.chip[aria-pressed='true'] {
		background: var(--accent-selected);
		color: var(--accent-text);
		font-weight: 600;
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.dte {
		font-family: var(--font-num);
		font-size: var(--text-tag);
		font-weight: 400;
		color: var(--ink-label);
	}

	.chip[aria-pressed='true'] .dte {
		color: var(--accent-text);
	}

	.more {
		position: relative;
		flex: none;
	}

	.menu-button {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 32px;
		padding: 0 12px;
		border-radius: var(--r-control);
		box-shadow: inset 0 0 0 1px rgb(var(--ink) / 0.16);
		font-size: var(--text-ui);
		white-space: nowrap;
		color: var(--ink-body);
	}

	button.menu-button:hover {
		background: var(--surface-hover);
	}

	/* A menu floats, so it is glass (#185, principle 5). */
	.menu {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		z-index: 20;
		min-width: 100%;
		max-height: 320px;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		padding: 4px;
		border-radius: var(--r-glass);
		background: var(--glass);
		backdrop-filter: var(--glass-blur);
		-webkit-backdrop-filter: var(--glass-blur);
		box-shadow: var(--glass-shadow);
	}

	.item {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 16px;
		min-height: 32px;
		padding: 6px 10px;
		border-radius: var(--r-chip);
		font-size: var(--text-ui);
		white-space: nowrap;
		color: var(--ink-body);
		text-align: left;
	}

	.item:hover,
	.item:focus-visible {
		background: var(--surface-hover);
	}

	.item[aria-checked='true'] {
		color: var(--accent-text);
		font-weight: 600;
	}

	.measure {
		position: absolute;
		top: 0;
		left: 0;
		width: max-content;
		height: 0;
		overflow: hidden;
		visibility: hidden;
		display: flex;
		pointer-events: none;
	}

	.measure .chip {
		font-weight: 600;
	}

	.phone {
		display: none;
	}

	/* Touch from 1023 down: every control 44px (design/README.md, Targets). */
	@media (max-width: 1023px) {
		.chip,
		.menu-button,
		.item {
			height: 44px;
			min-height: 44px;
			line-height: 44px;
		}

		.item {
			padding: 0 12px;
		}
	}

	@media (max-width: 767px) {
		.desk {
			display: none;
		}

		.phone {
			display: block;
		}

		.phone-head {
			display: flex;
			align-items: baseline;
			gap: 8px;
		}

		.phone .title {
			font-size: var(--text-control);
		}

		.count {
			font-size: var(--text-ui);
			color: var(--ink-label);
		}

		.track {
			position: relative;
			display: flex;
			gap: 4px;
			margin-top: 8px;
			overflow-x: auto;
			scrollbar-width: none;
			/* Room for a chip's focus ring, which the scroller would cut. */
			padding: 2px 0;
		}

		.track::-webkit-scrollbar {
			display: none;
		}

		.phone .chip {
			padding: 0 14px;
		}
	}
</style>
