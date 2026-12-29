<script lang="ts">
	import { goto } from '$app/navigation';
	import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';

	import { NOTE_QUERY_MIN, NOTES_WORD, type SearchResult } from '$lib/domain/search';
	import { notesHref } from '$lib/domain/notesLink';
	import { watchlistAddOf } from '$lib/domain/watchlistAdd';
	import { listPhrase } from '$lib/domain/account';
	import { lookup } from '$lib/state/lookup.svelte';
	import { metrics } from '$lib/state/metrics.svelte';
	import { notes } from '$lib/state/notes.svelte';
	import { search } from '$lib/state/search.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { watchlist } from '$lib/state/watchlist.svelte';
	import { signInNudge } from '$lib/state/signInNudge.svelte';
	import { terminal } from '$lib/state/terminal.svelte';
	import { screener } from '$lib/state/screener.svelte';
	import { trapStep } from '$lib/domain/focusTrap';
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

		// The Try row fills the box and stays open.
		if (action.to === 'query') {
			search.setQuery(action.query);
			input?.focus();
			return;
		}

		// Only symbol results are written to Recent.
		if (action.to === 'symbol') search.pushRecent(action.symbol);
		// Read before close() clears it: opened from the rail's Plus, the chosen
		// name joins the list (`add` ignores one already there) and then opens.
		const symbol = search.adding ? watchlistAddOf(action) : undefined;
		search.close();
		if (symbol && watchlist.add(symbol)) signInNudge.noteAdd();

		switch (action.to) {
			case 'symbol':
				metrics.track('search.select_symbol');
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
			case 'note':
				metrics.track('search.select_note');
				selection.select(action.symbol);
				goto(notesHref(action.symbol, action.id));
				break;
			case 'article':
				metrics.track('search.select_news');
				// A wire item lives on the publisher's site — the terminal has no
				// page for it. `noopener` because the opened tab is not ours.
				window.open(action.url, '_blank', 'noopener,noreferrer');
				break;
		}
	}

	/**
	 * Running a result sets the symbol and switches view — it only touches the
	 * watchlist when search was opened from the rail's Plus (see `run`). An off-list name surfaces as the rail's Viewing row instead.
	 * Names without full data can't be selected, so they leave it unchanged.
	 */
	function openSymbol(symbol: string) {
		// Every listed symbol opens. This was gated on the thirteen-name fixture,
		// so picking a real result could silently leave the previous symbol up.
		selection.select(symbol);
		goto(`/terminal/${selection.symbol}`);
	}

	/**
	 * The panel is modal: Tab cycles through its own controls, and closing
	 * hands focus back to whatever held it before the panel opened (the top
	 * bar's Search button, usually). An attachment because both halves are
	 * the panel's own lifetime — it runs on mount and its cleanup on unmount.
	 */
	function modal(panel: HTMLElement) {
		// Read before the field takes focus, which is why the field is focused
		// here rather than by an attachment of its own: a child's runs first.
		const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		panel.querySelector('input')?.focus();

		function onkeydown(event: KeyboardEvent) {
			if (event.key !== 'Tab') return;
			const stops = [...panel.querySelectorAll<HTMLElement>('input, button:not([tabindex="-1"])')].filter(
				(el) => el.checkVisibility()
			);
			const next = trapStep(stops.indexOf(document.activeElement as HTMLElement), stops.length, event.shiftKey);
			if (next === undefined) return;
			event.preventDefault();
			stops[next].focus();
		}

		document.addEventListener('keydown', onkeydown, true);
		return () => {
			document.removeEventListener('keydown', onkeydown, true);
			// Only if nothing else took focus: Enter navigates, and the page it
			// opens may have placed focus itself.
			const at = document.activeElement;
			if (before?.isConnected && (!at || at === document.body || panel.contains(at))) {
				before.focus();
			}
		};
	}

	/*
	 * Kicks the notes' reads (#320): the index when the panel opens, and a name's
	 * full list once a query could search note text — only names with more than
	 * one note, since the index's latest is the whole list of a name with one.
	 * Every loader is idempotent and TTL-gated, and does nothing signed out, so
	 * most opens send nothing; a first search sends 1 + the names with 2+ notes.
	 */
	$effect(() => {
		if (!search.open) return;
		notes.loadIndex();
		const q = search.q.trim().toLowerCase();
		if (q.length < NOTE_QUERY_MIN && q !== NOTES_WORD) return;
		for (const row of notes.index ?? []) if (row.count > 1) notes.load(row.symbol);
	});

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
		<button class="scrim" aria-label="Close search" tabindex="-1" onclick={() => search.close()}></button>

		<div class="panel" role="dialog" aria-modal="true" aria-label="Search" {@attach modal}>
			<div class="input-row">
				<span class="magnifier"><MagnifyingGlass size={18} /></span>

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
				/>

				{#if search.q}
					<button class="clear" onclick={clear}>Clear</button>
				{/if}

				<!-- The key hint at the desk, a word on a phone, which has no Esc. -->
				<button class="esc" aria-label="Close search" onclick={() => search.close()}><kbd>esc</kbd></button>
				<button class="cancel" onclick={() => search.close()}>Cancel</button>
			</div>

			<div class="results" id="search-results" role="listbox" aria-label="Search results">
				{#each groups as group (group.label)}
					<div class="group">
						<div class="group-head">
							<span class="group-label">{group.label}</span>
							{#if group.hint}<span class="group-hint">· {group.hint}</span>{/if}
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
				<span class="key"><kbd>↑↓</kbd>move</span>
				<span class="key"><kbd>↵</kbd>open</span>
				<span class="key"><kbd>esc</kbd>dismiss</span>
				<div class="spacer"></div>

				{#if search.adding && signInNudge.applies}
					<span class="nudge"><a href="/signin" onclick={() => search.close()}>Sign in</a> to save to your watchlist.</span>
				{:else if search.adding && watchlist.switchable}
					<!-- Opened from the rail's +: the list a choice is added to (#317). -->
					<span class="adding">Adding to <b>{listPhrase(watchlist.active.name)}</b></span>
				{/if}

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

				<span class="count">{search.count} {search.count === 1 ? 'result' : 'results'}</span>
			</div>
		</div>
	</div>
{/if}

<style>
	/*
	 * Glass at the desk (#248): the panel floats over the page and nothing is
	 * read through it, which is what principle 5 of #185 allows. It is as
	 * tall as its results, up to a cap — it used to stretch to the cap
	 * whatever it held, so seven results left its lower third empty. The
	 * glass is applied by the tab bar's test (#209): only where
	 * `backdrop-filter` exists and the reader has not asked for reduced
	 * transparency; otherwise the panel is `--raised`, opaque, and the scrim
	 * is a plain tint. Nothing about it animates.
	 */
	.backdrop {
		position: absolute;
		inset: 0;
		z-index: 20;
		display: flex;
		justify-content: center;
		align-items: flex-start;
		padding-top: 84px;
	}

	.scrim {
		position: absolute;
		inset: 0;
		background: var(--search-scrim);
		cursor: default;
	}

	.panel {
		position: relative;
		width: 680px;
		max-width: calc(100% - 32px);
		max-height: min(704px, calc(100% - 120px));
		background: var(--raised);
		border-radius: var(--r-search);
		box-shadow: var(--search-shadow);
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}

	@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
		@media not (prefers-reduced-transparency: reduce) {
			.scrim {
				backdrop-filter: var(--search-scrim-blur);
				-webkit-backdrop-filter: var(--search-scrim-blur);
			}

			.panel {
				background: var(--search-fill);
				backdrop-filter: var(--search-blur);
				-webkit-backdrop-filter: var(--search-blur);
			}
		}
	}

	kbd {
		padding: 2px 6px;
		border-radius: 5px;
		background: var(--search-kbd);
		color: var(--ink-secondary);
		font-family: var(--font-num);
		font-size: var(--text-tag);
		line-height: 1.35;
	}

	/* ---- Input row ------------------------------------------------------ */

	.input-row {
		flex: none;
		display: flex;
		align-items: center;
		gap: 12px;
		height: 58px;
		padding: 0 18px;
		border-bottom: 1px solid var(--ink-line-faint);
	}

	.magnifier {
		display: flex;
		color: var(--ink-secondary);
	}

	input {
		flex: 1;
		height: 44px;
		min-width: 0;
		padding: 0;
		border: none;
		outline: none;
		background: transparent;
		color: var(--ink-body);
		font-family: inherit;
		font-size: calc(18px * var(--type-scale));
		letter-spacing: -0.01em;
	}

	input::placeholder {
		color: var(--ink-label);
	}

	.clear {
		flex: none;
		height: 30px;
		padding: 0 10px;
		border-radius: 7px;
		color: var(--ink-secondary);
		font-size: var(--text-ui);
		transition: background var(--dur-hover) var(--ease);
	}

	.clear:hover {
		background: var(--ink-hover);
	}

	/* The hint is the visible part; the button around it is the 30px press. */
	.esc {
		flex: none;
		display: flex;
		align-items: center;
		height: 30px;
	}

	.cancel {
		display: none;
	}

	/* ---- Results -------------------------------------------------------- */

	.results {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 10px 8px 8px;
	}

	.group {
		display: flex;
		flex-direction: column;
	}

	.group + .group {
		margin-top: 10px;
	}

	.group-head {
		display: flex;
		align-items: baseline;
		gap: 4px;
		padding: 6px 10px;
		font-size: var(--text-caption);
	}

	.group-label {
		font-weight: 600;
		color: var(--ink-body);
	}

	.group-hint {
		color: var(--ink-label);
	}

	/* ---- No results ------------------------------------------------------ */

	.no-results {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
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
		padding: 4px 12px;
		/* A tap target's floor on touch (`--target`, tokens.css). */
		min-height: var(--target);
		min-width: var(--target);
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
		gap: 16px;
		height: 42px;
		padding: 0 18px;
		border-top: 1px solid var(--ink-line-faint);
		font-size: var(--text-caption);
		color: var(--ink-secondary);
	}

	.key {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.spacer {
		flex: 1;
	}

	.nudge a {
		color: var(--accent-text);
	}

	.adding {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.adding b {
		color: var(--ink-body);
		font-weight: 500;
	}

	.working {
		color: var(--ink-label);
	}

	.working.failed {
		color: var(--down-text);
	}

	.count {
		color: var(--ink-label);
		font-variant-numeric: tabular-nums;
	}

	/* Touch, phone and tablet alike: the input row's two controls take a full
	 * 44px press, which the 58px row has room for. */
	@media (max-width: 1023px) {
		.clear,
		.esc {
			height: 44px;
		}

		.esc {
			min-width: 44px;
			justify-content: center;
		}
	}

	/*
	 * The phone: a full-screen sheet, not a floating palette (#248).
	 *
	 * Opaque on `--desk`, edge to edge, over the tab bar: a phone match list
	 * is usually one or two rows, and a card held off the top with dimmed
	 * terminal around it read as a dialog that failed to size itself. The
	 * input row carries Clear and Cancel, each a 44px press; the key hints go,
	 * since a phone has none of those keys, and the count sits under the list.
	 */
	@media (max-width: 767px) {
		.backdrop {
			padding-top: 0;
			align-items: stretch;
		}

		.panel {
			width: 100%;
			max-width: 100%;
			max-height: none;
			border-radius: 0;
			padding-bottom: env(safe-area-inset-bottom);
		}

		.panel,
		.scrim {
			background: var(--desk);
			box-shadow: none;
			backdrop-filter: none;
			-webkit-backdrop-filter: none;
		}

		.input-row {
			height: 60px;
			padding: 0 12px;
		}

		/* 16 is the floor below which iOS zooms the page on focus. */
		input {
			font-size: max(16px, calc(18px * var(--type-scale)));
		}

		.clear {
			height: 44px;
		}

		.esc {
			display: none;
		}

		.cancel {
			display: block;
			flex: none;
			height: 44px;
			padding: 0 8px;
			color: var(--accent-text);
			font-size: var(--text-body);
			font-weight: 500;
		}

		.results {
			padding: 10px 8px 0;
		}

		.footer {
			height: auto;
			padding: 12px 20px 20px;
			border-top: none;
			font-size: var(--text-ui);
		}

		.key,
		.spacer {
			display: none;
		}
	}
</style>
