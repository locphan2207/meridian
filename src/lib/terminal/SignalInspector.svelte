<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import SidebarSimple from 'phosphor-svelte/lib/SidebarSimple';
	import type { SymbolView } from '$lib/data/view';
	import { nameOf } from '$lib/domain/checkNames';
	import { boardSections, verdictWord } from '$lib/domain/signalBoard';
	import { moodForRead } from '$lib/domain/signalAura';
	import { glueTails, scaleLabel, type Read, type ReadPart } from '$lib/domain/theRead';
	import { terminal } from '$lib/state/terminal.svelte';
	import { viewport } from '$lib/state/viewport.svelte';
	import CheckMark from '$lib/ui/CheckMark.svelte';
	import SignalAura from '$lib/ui/SignalAura.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import ConvictionMeter from './ConvictionMeter.svelte';
	import { showSignal } from './drawer/SignalsTab.svelte';
	import AgainstMarketBlock from './rail/AgainstMarketBlock.svelte';
	import IndexFundsBlock from './rail/IndexFundsBlock.svelte';
	import RatesBlock from './rail/RatesBlock.svelte';

	/*
	 * The always-on right inspector pane from 1024px up (#485, #523).
	 *
	 * Promotes Signal Read out of the centre stack so QuoteHeader, PriceChart
	 * and the top of the Drawer sit above the fold on desktop while all eleven
	 * checks stay visible beside the chart without opening a buried drawer tab.
	 * A second tab ("Market") holds the three market-context blocks that used
	 * to occupy RightRail (IndexFundsBlock, AgainstMarketBlock, RatesBlock).
	 *
	 * Hovering or focusing a check in the thesis sentence, on the fluid
	 * ConvictionMeter, or in the grouped 11-check breakdown highlights all
	 * three surfaces in sync; clicking any check jumps straight to its full
	 * evidence row in the drawer's Signals tab.
	 */

	type InspectorTab = 'signals' | 'market';

	const TABS: readonly { id: InspectorTab; label: string }[] = [
		{ id: 'signals', label: 'Signal Read' },
		{ id: 'market', label: 'Market' }
	];

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
		read: Read;
		/** The checks are still waiting on their inputs — see the terminal page. */
		pending?: boolean;
		/**
		 * Corner actions (Notes + Share), composed by the terminal route so
		 * `lib/terminal/` never imports `lib/share/`.
		 */
		action?: Snippet;
	}

	let { symbol, view, read, pending = false, action }: Props = $props();

	let tab = $state<InspectorTab>('signals');

	/*
	 * Bidirectional cross-highlight across all three Signal Read surfaces:
	 * sentence checks, the fluid 11-bar meter, and the grouped 11-check list.
	 * Pointer states stay separate from keyboard focus so leaving a hovered
	 * element never drops a keyboard-focused check's highlight.
	 */
	let sentenceHover = $state<string>();
	let sentenceFocus = $state<string>();
	let rowHover = $state<string>();
	let rowFocus = $state<string>();
	let meterHover = $state<string>();

	const active = $derived(
		pending ? undefined : (sentenceHover ?? rowHover ?? meterHover ?? sentenceFocus ?? rowFocus)
	);

	const parts = $derived(glueTails(read.parts));
	const sections = $derived(boardSections(read.checks));
	/* Where the stance's mark sits, 0 to 1 from the bearish end; none without a step. */
	const at = $derived(read.step === undefined ? undefined : (read.step + 3) / 6);
	const auraMood = $derived(moodForRead(read, pending));

	function selectTab(next: InspectorTab) {
		if (next === tab) return;
		tab = next;
		sentenceHover = undefined;
		sentenceFocus = undefined;
		rowHover = undefined;
		rowFocus = undefined;
		meterHover = undefined;
	}

	function onTabKeydown(e: KeyboardEvent, index: number) {
		let next: number | undefined;
		if (e.key === 'ArrowRight') next = (index + 1) % TABS.length;
		else if (e.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
		else if (e.key === 'Home') next = 0;
		else if (e.key === 'End') next = TABS.length - 1;
		if (next === undefined) return;
		e.preventDefault();
		const target = TABS[next].id;
		selectTab(target);
		document.getElementById(`inspector-tab-${target}`)?.focus();
	}

	/** Jump to the full evidence row for a check in the drawer's Signals tab. */
	async function openCheck(name: string) {
		terminal.selectTab('signals');
		await tick();
		if (!showSignal(name)) requestAnimationFrame(() => showSignal(name));
	}
</script>

<aside
	class="inspector"
	aria-label="Signal Read and market context for {symbol || 'the open name'}"
>
	<!-- Pinned outside `.body` so scrolling the 11-check list never hides the
	     tab switch, and so SharePanel (420px wide, right-aligned) floats freely
	     over `.centre` without being clipped by the 320px scroller. -->
	<header class="head">
		<div class="tabs" role="tablist" aria-label="Inspector view">
			{#each TABS as item, i (item.id)}
				<button
					type="button"
					class="tab"
					class:active={tab === item.id}
					id="inspector-tab-{item.id}"
					role="tab"
					aria-selected={tab === item.id}
					aria-controls="inspector-panel"
					tabindex={tab === item.id ? 0 : -1}
					data-label={item.label}
					onclick={() => selectTab(item.id)}
					onkeydown={(e) => onTabKeydown(e, i)}
				>
					{item.label}
				</button>
			{/each}
		</div>

		<div class="head-actions">
			{#if action}
				<div class="action">{@render action()}</div>
			{/if}
			<button
				type="button"
				class="collapse target"
				aria-label="Collapse signal inspector"
				title="Hide signal inspector"
				onclick={() => viewport.toggleInspectorCollapsed()}
			>
				<SidebarSimple size={15} aria-hidden="true" />
			</button>
		</div>
	</header>

	<div
		class="body"
		id="inspector-panel"
		role="tabpanel"
		aria-labelledby="inspector-tab-{tab}"
	>
		{#if tab === 'signals'}
			<section class="summary" aria-label="Signal Read">
				<SignalAura mood={auraMood} />
				{#if pending}
					<p class="sentence loading">
						<Skeleton width="94%" height="14px" />
						<Skeleton width="82%" height="14px" />
						<Skeleton width="56%" height="14px" />
					</p>
				{:else}
					{#snippet named(part: Extract<ReadPart, { kind: 'check' }>)}<button
							type="button"
							class="check"
							data-check={part.check}
							data-active={active === part.check || undefined}
							onpointerenter={(e) => {
								if (e.pointerType !== 'touch') sentenceHover = part.check;
							}}
							onpointerleave={() => {
								if (sentenceHover === part.check) sentenceHover = undefined;
							}}
							onfocus={() => (sentenceFocus = part.check)}
							onblur={() => {
								if (sentenceFocus === part.check) sentenceFocus = undefined;
							}}
							onclick={() => openCheck(part.check)}>{part.text}</button>{/snippet}
					<p class="sentence">{#each parts as part, i (i)}{#if part.kind === 'stance'}<em
								class="stance"
								data-tone={part.tone}>{part.text}</em
							>{:else if part.kind === 'check'}{#if part.tail}<span class="glue"
									>{@render named(part)}{part.tail}</span
								>{:else}{@render named(part)}{/if}{:else if part.kind === 'basis'}<span
								class="basis">{part.text}</span
							>{:else}{part.text}{/if}{/each}</p>
				{/if}

				{#if !pending && at !== undefined && read.step !== undefined}
					<div class="scale-row">
						<span class="end">bearish</span>
						<span class="scale" role="img" aria-label={scaleLabel(read.stance, read.step)}>
							<span class="track"></span>
							{#each [0, 1, 2, 3, 4, 5, 6] as k (k)}
								<span class="tick" class:mid={k === 3} style:left="{(k / 6) * 100}%"></span>
							{/each}
							<span
								class="mark"
								data-tone={read.step > 0 ? 'bull' : read.step < 0 ? 'bear' : 'ink'}
								style:left="{at * 100}%"
							></span>
						</span>
						<span class="end">bullish</span>
					</div>
				{/if}

				<div class="meter-wrap">
					<ConvictionMeter
						{read}
						{pending}
						fluid
						raised={pending ? undefined : active}
						onhover={(name) => (meterHover = name)}
					/>
				</div>
			</section>

			<div class="breakdown" aria-label="Eleven checks">
				{#each sections as section (section.id)}
					<section
						class="group"
						aria-label="{section.label}: {section.reads || section.label}"
					>
						<div class="group-head">
							<span class="group-label">{section.label}</span>
							{#if !pending}
								<span class="group-tally">{section.tally}</span>
							{/if}
						</div>

						<div class="rows">
							{#each section.checks as check (check.name)}
								{@const verdict = verdictWord(check.verdict, check.failed)}
								{@const isActive = active === check.name}
								<button
									type="button"
									class="check-row"
									data-check={check.name}
									data-active={isActive || undefined}
									title={pending ? check.name : `${check.name} — ${check.detail}`}
									aria-label={pending
										? `${check.name}, loading`
										: `${check.name}: ${verdict}, ${check.value}. Open on Signal Board.`}
									onpointerenter={(e) => {
										if (e.pointerType !== 'touch' && !pending) rowHover = check.name;
									}}
									onpointerleave={() => {
										if (rowHover === check.name) rowHover = undefined;
									}}
									onfocus={() => {
										if (!pending) rowFocus = check.name;
									}}
									onblur={() => {
										if (rowFocus === check.name) rowFocus = undefined;
									}}
									onclick={() => openCheck(check.name)}
								>
									{#if pending}
										<span class="cell-mark">
											<Skeleton width="8px" height="10px" radius="var(--r-bar)" />
										</span>
										<span class="cell-name">{nameOf(check).card}</span>
										<span class="cell-val loading">
											<Skeleton width="34px" height="10px" />
										</span>
										<span class="cell-verdict loading">
											<Skeleton width="44px" height="10px" />
										</span>
									{:else}
										<span class="cell-mark">
											<CheckMark verdict={check.verdict} />
										</span>
										<span class="cell-name">{nameOf(check).card}</span>
										<span
											class="cell-val"
											data-absent={check.verdict === 'ABSENT' || undefined}
											>{check.value}</span
										>
										<span
											class="cell-verdict"
											data-verdict={check.verdict}
											data-failed={check.failed || undefined}>{verdict}</span
										>
									{/if}
								</button>
							{/each}
						</div>
					</section>
				{/each}
			</div>
		{:else}
			<div class="market-panel">
				<IndexFundsBlock />
				<AgainstMarketBlock {symbol} {view} />
				<RatesBlock />
			</div>
		{/if}
	</div>
</aside>

<style>
	.inspector {
		width: var(--inspector-w);
		flex: none;
		display: flex;
		flex-direction: column;
		min-height: 0;
		background: var(--panel-chrome);
	}

	/* Trimmer docked width on 1024–1279px so the centre chart keeps 660–915px
	   while Watchlist stays an overlay drawer; expands to `--inspector-w` (320px)
	   at >= 1280px (#523). */
	@media (max-width: 1279px) {
		.inspector {
			width: 296px;
		}
	}

	.head {
		position: relative;
		z-index: 3;
		flex: none;
		display: flex;
		align-items: stretch;
		justify-content: space-between;
		gap: 8px;
		height: 38px;
		padding: 0 10px 0 14px;
		border-bottom: 1px solid var(--seam);
		background: var(--panel-chrome);
	}

	.tabs {
		display: flex;
		align-items: stretch;
		gap: 14px;
		min-width: 0;
	}

	.tab {
		display: inline-flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		min-height: var(--target);
		padding: 0 2px;
		border-bottom: 2px solid transparent;
		font-size: var(--text-ui);
		color: var(--ink-secondary);
		white-space: nowrap;
		transition:
			color var(--dur-hover) var(--ease),
			border-color var(--dur-hover) var(--ease);
	}

	/* Reserve bold width so switching tabs never shifts the neighbour. */
	.tab::after {
		content: attr(data-label);
		font-weight: 600;
		height: 0;
		visibility: hidden;
		overflow: hidden;
	}

	.tab:hover {
		color: var(--ink-body);
	}

	.tab.active {
		color: var(--ink-body);
		font-weight: 600;
		border-bottom-color: var(--accent);
	}

	.head-actions {
		display: flex;
		align-items: center;
		gap: 2px;
		flex: none;
	}

	.action {
		display: flex;
		align-items: center;
		flex: none;
	}

	.collapse {
		display: grid;
		place-items: center;
		width: var(--target);
		height: var(--target);
		border-radius: var(--r-control);
		color: var(--ink-tertiary);
		flex: none;
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.collapse:hover {
		background: var(--surface-hover);
		color: var(--ink-body);
	}

	.collapse :global(svg) {
		transform: scaleX(-1);
	}

	.body {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
	}

	/* ---- Signal Read summary -------------------------------------------- */
	.summary {
		position: relative;
		isolation: isolate;
		overflow: hidden;
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px 14px 12px;
		border-bottom: 1px solid var(--seam);
	}

	.sentence {
		position: relative;
		z-index: 1;
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-read-card);
		line-height: 1.24;
		letter-spacing: -0.01em;
		text-wrap: pretty;
		min-height: 3lh;
	}

	.sentence.loading {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		justify-content: center;
		gap: 8px;
	}

	.stance {
		font-style: italic;
	}

	.stance[data-tone='bull'] {
		color: var(--verdict-bull-text);
	}

	.stance[data-tone='bear'] {
		color: var(--verdict-bear-text);
	}

	.basis {
		color: var(--ink-label);
	}

	.glue {
		white-space: nowrap;
	}

	.check {
		white-space: normal;
		position: relative;
		display: inline;
		margin: 0;
		padding: 0 1px;
		border: none;
		border-radius: var(--r-tag);
		background: none;
		color: inherit;
		font: inherit;
		letter-spacing: inherit;
		text-align: inherit;
		text-decoration: underline dotted var(--ink-mark-faint);
		text-decoration-thickness: 1px;
		text-underline-offset: 0.18em;
		cursor: pointer;
		transition:
			background var(--dur-hover) var(--ease),
			text-decoration-color var(--dur-hover) var(--ease);
	}

	.check:hover,
	.check:focus-visible,
	.check[data-active] {
		background: var(--accent-hover);
		text-decoration-style: solid;
		text-decoration-color: var(--accent);
	}

	/* ---- 7-step stance scale -------------------------------------------- */
	.scale-row {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		gap: 10px;
		height: 16px;
		font-family: var(--font-ui);
		font-size: var(--text-label);
		line-height: 1;
		color: var(--ink-label);
	}

	.end {
		flex: none;
	}

	.scale {
		position: relative;
		flex: 1;
		min-width: 0;
		height: 16px;
	}

	.track {
		position: absolute;
		left: 0;
		right: 0;
		top: 7.5px;
		height: 1px;
		background: var(--meter-line);
	}

	.tick {
		position: absolute;
		top: 5px;
		width: 1px;
		height: 6px;
		margin-left: -0.5px;
		background: var(--ink-mark-faint);
	}

	.tick.mid {
		top: 3px;
		height: 10px;
	}

	.mark {
		position: absolute;
		top: 1px;
		width: 14px;
		height: 14px;
		translate: -50% 0;
		border: 1.5px solid currentColor;
		border-radius: 50%;
		background: var(--panel-chrome);
		color: var(--ink-body);
	}

	.mark::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: 4.75px;
		height: 1.5px;
		background: currentColor;
	}

	.mark[data-tone='bull'] {
		color: var(--verdict-bull-text);
	}

	.mark[data-tone='bear'] {
		color: var(--verdict-bear-text);
	}

	.meter-wrap {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
		padding-top: 2px;
	}

	/* ---- Live 11-check breakdown ---------------------------------------- */
	.breakdown {
		flex: 1;
		display: flex;
		flex-direction: column;
		padding-bottom: 10px;
	}

	.group + .group {
		border-top: 1px solid var(--seam);
	}

	.group-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
		padding: 8px 14px 4px;
	}

	.group-label {
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-secondary);
		white-space: nowrap;
	}

	.group-tally {
		font-size: var(--text-label);
		color: var(--ink-label);
		text-align: right;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.rows {
		display: flex;
		flex-direction: column;
		padding-bottom: 4px;
	}

	.check-row {
		display: grid;
		grid-template-columns: 12px minmax(0, 1fr) auto auto;
		align-items: center;
		column-gap: 8px;
		width: 100%;
		min-height: 30px;
		padding: 4px 14px;
		text-align: left;
		--mark-surface: var(--panel-chrome);
		transition: background var(--dur-hover) var(--ease);
	}

	.check-row:hover {
		background: var(--surface-hover);
		--mark-surface: var(--surface-hover);
	}

	.check-row[data-active],
	.check-row:focus-visible {
		background: var(--surface-active);
		box-shadow: inset 2px 0 0 var(--accent);
		--mark-surface: var(--surface-active);
	}

	.cell-mark {
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.cell-name {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--text-small);
		color: var(--ink-body);
	}

	.cell-val {
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-secondary);
		text-align: right;
		white-space: nowrap;
	}

	.cell-val[data-absent] {
		color: var(--ink-label);
	}

	.cell-val.loading,
	.cell-verdict.loading {
		display: flex;
		align-items: center;
		justify-content: flex-end;
	}

	.cell-verdict {
		min-width: 56px;
		font-size: var(--text-label);
		text-align: right;
		white-space: nowrap;
		color: var(--ink-label);
	}

	.cell-verdict[data-verdict='BULLISH'] {
		color: var(--verdict-bull-text);
		font-weight: 600;
	}

	.cell-verdict[data-verdict='BEARISH'] {
		color: var(--verdict-bear-text);
		font-weight: 600;
	}

	.cell-verdict[data-verdict='NEUTRAL'] {
		color: var(--ink-secondary);
	}

	/* ---- Market tab ----------------------------------------------------- */
	.market-panel {
		display: flex;
		flex-direction: column;
	}

	/* Recessed on `--panel-chrome` with crisp 1px `--seam` dividers, matching
	   `WatchlistRail` so no `--panel` island box clashes against the chrome pane. */
	.market-panel > :global(.island) {
		background: var(--panel-chrome);
		box-shadow: none;
	}

	.market-panel > :global(* + *) {
		border-top: 1px solid var(--seam);
	}
</style>
