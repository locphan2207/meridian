<script lang="ts">
	import { chain } from '$lib/domain/options';
	import { terminal } from '$lib/state/terminal.svelte';
	import ContextStrip from './ContextStrip.svelte';
	import ChainGrid from './ChainGrid.svelte';
	import Ticket from './Ticket.svelte';

	let { symbol }: { symbol: string } = $props();

	const data = $derived(chain(symbol, terminal.expiry));
</script>

<ContextStrip {data} />
<ChainGrid {data} {symbol} />
<Ticket {data} />
