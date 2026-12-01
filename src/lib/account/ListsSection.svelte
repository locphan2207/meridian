<script lang="ts">
	import { watchlist } from '$lib/state/watchlist.svelte';
	import SectionFrame from './SectionFrame.svelte';
	import SettingRow from './SettingRow.svelte';

	/**
	 * Lists and notes (design §6) — the shell #321 fills.
	 *
	 * Until two watchlists and notes exist (#310) there is one list and no
	 * notes, so the section says what is true today: the one watchlist and how
	 * many names it holds, edited from the rail. #321 replaces this body with
	 * every list (rename, delete, "opens first") and every name with notes.
	 */
	let { status, onretry }: { status: 'loading' | 'failed' | 'ready'; onretry: () => void } = $props();

	const n = $derived(watchlist.symbols.length);
</script>

<SectionFrame id="lists" title="Lists and notes" {status} rows={1} {onretry}>
	<SettingRow
		label="Watchlist"
		value="{n === 0 ? 'No names' : `${n} ${n === 1 ? 'name' : 'names'}`} · edited from the rail"
	/>
</SectionFrame>
