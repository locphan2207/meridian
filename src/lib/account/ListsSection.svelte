<script lang="ts">
	import { MAX_LISTS } from '$lib/domain/account';
	import { watchlist } from '$lib/state/watchlist.svelte';
	import ListRow from './ListRow.svelte';
	import NotesIndex from './NotesIndex.svelte';
	import SectionFrame from './SectionFrame.svelte';

	/**
	 * Lists and notes (design/account.md §6): every watchlist the account
	 * keeps, "2 of 2" against `MAX_LISTS`, each renamed or deleted here as in
	 * the rail (`ListRow`); then every name with notes (`NotesIndex`).
	 *
	 * The lists are `watchlist.lists`, the one copy the rail draws too, so an
	 * edit on either side is on the other in the same frame. The section's own
	 * state is the account read's; the notes half has its own under it, so a
	 * failed index never takes the lists with it.
	 */
	let { status, onretry }: { status: 'loading' | 'failed' | 'ready'; onretry: () => void } = $props();
</script>

<SectionFrame id="lists" title="Lists and notes" {status} rows={3} {onretry}>
	<div class="half">
		<h3 class="section-label eyebrow">Watchlists · {watchlist.lists.length} of {MAX_LISTS}</h3>
		{#each watchlist.lists as list (list.id)}
			<ListRow {list} />
		{/each}
	</div>
	<NotesIndex />
</SectionFrame>

<style>
	.half {
		display: flex;
		flex-direction: column;
		padding-top: 6px;
	}

	.eyebrow {
		margin: 0 0 4px;
		font-weight: 400;
	}
</style>
