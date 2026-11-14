<script lang="ts">
	import { goto } from '$app/navigation';
	import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';

	import { type SearchResult } from '$lib/domain/search';
	import { lookup } from '$lib/state/lookup.svelte';
	import { search } from '$lib/state/search.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { terminal } from '$lib/state/terminal.svelte';
	import { screener } from '$lib/state/screener.svelte';
	import SearchResultRow from './SearchResultRow.svelte';

	const rowId = (index: number) => `search-result-${index}`;

	// Groups keep their own item lists, but the keyboard walks every row as one
	// flat list — so each item carries the index that cursor is measured in.
	const groups = $derived.by(() => {
		let index = 0;
		return search.model.groups.map((group) => ({
			label: group.label,
			hint: group.hint,
			items: group.items.map((item) => ({ item, index: index++ }))
		}));
	});

	let input = $state<HTMLInputElement | null>(null);

	/**
	 * The hotkey is global, so the listener has to be too. `svelte:document`
	 * binds it on mount and releases it on unmount without the bookkeeping.
	 */
	function ondocumentkeydown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
			event.preventDefault();
			search.toggle();
			return;
		}

		// Esc lives here rather than on the input so it still dismisses once
		// focus has moved to a control inside the panel.
		if (event.key === 'Escape' && search.open) search.close();
	}

	function onkeydown(event: KeyboardEvent) {
		switch (event.key) {
			case 'ArrowDown':
				event.preventDefault();
				search.move(1);
				break;
			case 'ArrowUp':
				event.preventDefault();
				search.move(-1);
				break;
			case 'Enter':
				if (search.active) run(search.active);
				break;
		}
	}

	// Clearing removes the button that was clicked, which would otherwise drop
	// focus to the body and strand the keyboard.
	function clear() {
		search.clear();
		input?.focus();
	}

	function run(result: SearchResult) {
		const action = result.action;
		if (!action) return;

		// Only symbol results are written to Recent.
		if (action.to === 'symbol') search.pushRecent(action.symbol);
		search.close();

		switch (action.to) {
			case 'symbol':
				openSymbol(action.symbol);
				break;
			case 'map':
				goto('/map');
				break;
			case 'screener':
				goto('/screener');
				break;
			case 'movers':
				// The biggest gainers across every listing priced.
				goto(screener.href({ filters: [], sort: 'pct', dir: 'desc', page: 1 }));
				break;
			case 'sector':
				goto(screener.href({ filters: [{ column: 'sector', op: 'is', value: action.sector }], sort: 'cap', dir: 'desc', page: 1 }));
				break;
			case 'option':
				terminal.selectTab('chain');
				terminal.expiry = action.expiry;
				openSymbol(action.symbol);
				break;
			case 'article':
				// A wire item lives on the publisher's site — the terminal has no
				// page for it. `noopener` because the opened tab is not ours.
				window.open(action.url, '_blank', 'noopener,noreferrer');
				break;
		}
	}

	/**
	 * Running a result sets the symbol and switches view — it never touches the
	 * watchlist. An off-list name surfaces as the rail's Viewing row instead.
	 * Names without full data can't be selected, so they leave it unchanged.
	 */
	function openSymbol(symbol: string) {
		// Every listed symbol opens. This was gated on the thirteen-name fixture,
		// so picking a real result could silently leave the previous symbol up.
		selection.select(symbol);
		goto(`/terminal/${selection.symbol}`);
	}

	// Keeping the cursor visible is DOM state, not app state — the one thing
	// here that genuinely has to reach outside Svelte.
	$effect(() => {
		if (!search.open || search.count === 0) return;
		document.getElementById(rowId(search.cursor))?.scrollIntoView({ block: 'nearest' });
	});
</script>

<svelte:document onkeydown={ondocumentkeydown} />

{#if search.open}
	<div class="backdrop">
		<button class="scrim" aria-label="Close search" onclick={() => search.close()}></button>

		<div class="panel" role="dialog" aria-modal="true" aria-label="Search">
			<div class="input-row">
				<span class="magnifier"><MagnifyingGlass size={17} /></span>

				<input
					type="text"
					placeholder="Symbol, strike, sector, or headline…"
					value={search.q}
					oninput={(e) => search.setQuery(e.currentTarget.value)}
					{onkeydown}
					role="combobox"
					aria-expanded="true"
					aria-controls="search-results"
					aria-activedescendant={search.count ? rowId(search.cursor) : undefined}
					aria-label="Search symbols, options, sectors and headlines"
					bind:this={input}
					{@attach (node) => node.focus()}
				/>

				{#if search.q}
					<button class="clear" onclick={clear}>Clear</button>
				{/if}

				<button class="esc" onclick={() => search.close()}>ESC</button>
			</div>

			<div class="results" id="search-results" role="listbox" aria-label="Search results">
				{#each groups as group (group.label)}
					<div class="group">
						<div class="group-head">
							<span class="group-label">{group.label}</span>
							<span class="group-hint">{group.hint}</span>
						</div>

						{#each group.items as { item, index } (item.key)}
							<SearchResultRow
								result={item}
								id={rowId(index)}
								selected={index === search.cursor}
								onrun={run}
							/>
						{/each}
					</div>
				{/each}

				{#if search.model.empty}
					<div class="no-results">
						<span class="no-results-line">Nothing matches “{search.q.trim()}”.</span>
						<span class="no-results-note">{search.model.note}</span>
						<button class="start-over" onclick={clear}>Start over</button>
					</div>
				{/if}
			</div>

			<div class="footer">
				<span class="key"><kbd>↑↓</kbd> move</span>
				<span class="key"><kbd>↵</kbd> open</span>
				<span class="key"><kbd>esc</kbd> dismiss</span>
				<div class="spacer"></div>

				<!--
					The local universe answers instantly and the lookup follows, so
					this reads as "more may still arrive" rather than as a spinner
					standing in front of results that are already on screen.
				-->
				{#if lookup.loading}
					<span class="working">searching listings…</span>
				{:else if lookup.error}
					<span class="working failed" title={lookup.error}>listing lookup unavailable</span>
				{/if}

				<span class="count">{search.count} results</span>
			</div>
		</div>
	</div>
{/if}

<style>
	.backdrop {
		position: absolute;
		inset: 0;
		z-index: 20;
		display: flex;
		justify-content: center;
		padding-top: 88px;
	}

	.scrim {
		position: absolute;
		inset: 0;
		background: var(--overlay-scrim);
		cursor: default;
	}

	.panel {
		position: relative;
		width: 680px;
		max-width: calc(100% - 32px);
		max-height: min(704px, calc(100% - 120px));
		background: var(--overlay);
		border-radius: var(--r-frame);
		box-shadow: var(--overlay-shadow);
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}

	/* ---- Input row ------------------------------------------------------ */

	.input-row {
		flex: none;
		display: flex;
		align-items: center;
		gap: 10px;
		height: 52px;
		padding: 0 16px;
		border-bottom: 1px solid var(--ink-rule-soft);
	}

	.magnifier {
		display: flex;
		color: var(--accent);
	}

	input {
		flex: 1;
		height: 100%;
		min-width: 0;
		border: none;
		outline: none;
		background: transparent;
		color: var(--ink-body);
		font-family: inherit;
		font-size: calc(17px * var(--type-scale) + var(--type-lift));
		letter-spacing: -0.01em;
	}

	input::placeholder {
		color: var(--ink-caption);
	}

	.clear {
		flex: none;
		padding: 3px 8px;
		border-radius: var(--r-chip);
		background: var(--ink-hover);
		color: rgb(var(--ink) / 0.6);
		font-size: var(--text-small);
		transition: background var(--dur-hover) var(--ease);
	}

	.clear:hover {
		background: rgb(var(--ink) / 0.18);
	}

	.esc {
		font-family: var(--font-num);
		flex: none;
		padding: 3px 7px;
		border: 1px solid rgb(var(--ink) / 0.18);
		border-radius: 5px;
		color: var(--ink-label);
		font-size: var(--text-micro);
		letter-spacing: 0.06em;
	}

	/* ---- Results -------------------------------------------------------- */

	.results {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 8px;
	}

	.group {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding-bottom: 6px;
	}

	.group-head {
		display: flex;
		align-items: baseline;
		gap: 8px;
		padding: 8px 12px 4px;
	}

	.group-label {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-caption);
	}

	.group-hint {
		font-size: var(--text-caption);
		color: var(--ink-caption);
	}

	/* ---- No results ------------------------------------------------------ */

	.no-results {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 11px;
		padding: 44px 20px 48px;
		text-align: center;
	}

	.no-results-line {
		font-family: var(--font-display);
		font-size: calc(20px * var(--type-scale) + var(--type-lift));
	}

	.no-results-note {
		max-width: 330px;
		font-size: var(--text-figure);
		color: var(--ink-label);
		text-wrap: pretty;
	}

	.start-over {
		padding: 5px 12px;
		border: 1px solid var(--accent);
		border-radius: var(--r-control);
		color: var(--accent);
		font-size: var(--text-row);
		transition: background var(--dur-hover) var(--ease);
	}

	.start-over:hover {
		background: var(--accent-chip);
	}

	/* ---- Footer ---------------------------------------------------------- */

	.footer {
		flex: none;
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 8px 16px;
		border-top: 1px solid var(--ink-rule-soft);
		background: var(--panel);
		font-size: var(--text-caption);
		color: var(--ink-caption-dim);
	}

	.key {
		display: flex;
		align-items: center;
		gap: 5px;
	}

	kbd {
		padding: 1px 5px;
		border-radius: var(--r-pill);
		background: var(--ink-hover);
		font: inherit;
		font-family: var(--font-num);
	}

	.spacer {
		flex: 1;
	}

	.working {
		color: var(--ink-caption);
	}

	.working.failed {
		color: var(--down-text);
	}

	.count {
		font-family: var(--font-num);
		font-variant-numeric: tabular-nums;
	}

	/*
	 * The phone: a sheet, not a floating palette.
	 *
	 * The panel is a 680px card held 88px down from the top with a 704px cap,
	 * which on an 844px screen is a card covering almost everything, rounded on
	 * all four corners, with a strip of dimmed terminal above and below it and
	 * — since a phone match list is usually one or two rows — six hundred
	 * pixels of empty panel under the results. It reads as a dialog that failed
	 * to size itself.
	 *
	 * A sheet from the top instead: full width, square at the top edge, as tall
	 * as it needs up to most of the screen. The scrim is still there and still
	 * dismisses, so the way out is unchanged.
	 *
	 * The keyboard legend goes with it. `↑↓ move` and `esc dismiss` name keys a
	 * phone does not have, and the three of them wrapped the footer onto two
	 * lines to say so; what is left is the half that is true here — whether the
	 * listings search is still working, and how many names matched.
	 */
	@media (max-width: 767px) {
		.backdrop {
			padding-top: 0;
		}

		.panel {
			width: 100%;
			max-width: 100%;
			max-height: 100%;
			border-radius: 0 0 var(--r-frame) var(--r-frame);
		}

		/* 18px with the phone's lift; 16 is the floor that stops iOS zooming
		 * the page on focus. Kept explicit here so a future trim of the desk
		 * size can't take it below. */
		input {
			font-size: calc(17px * var(--type-scale) + var(--type-lift));
		}

		.footer {
			padding: 8px 14px;
			/* Nothing left of the legend, so the count sits where it is read. */
			justify-content: flex-end;
		}

		.key,
		.spacer {
			display: none;
		}
	}
</style>
