<script lang="ts">
	import { API } from '$lib/data/api';

	/**
	 * A company's logo on the light plate, from `/api/logo` (#202).
	 *
	 * The plate is light because a mark on Commons is drawn for a white page,
	 * and Apple's is black. The image is `/api/logo/{symbol}`, the same URL
	 * Overview's profile block draws, so the browser holds one copy and no
	 * second read exists; the caller decides whether there is a logo at all,
	 * from the profile record's `logo`, the same field that block reads.
	 *
	 * An image that fails to load removes the plate rather than leaving a
	 * broken frame, per symbol, so the next name tries again.
	 *
	 * Its size is the caller's, through CSS (`--logo-size`, `--logo-radius`),
	 * so a breakpoint changes it without a size prop to fight.
	 */
	interface Props {
		symbol: string;
		/** The image's text; empty where the symbol beside it already names it. */
		alt?: string;
	}

	let { symbol, alt = '' }: Props = $props();

	let broken = $state<string | undefined>();
</script>

{#if broken !== symbol}
	<span class="plate">
		<img src={API.logo(symbol)} {alt} onerror={() => (broken = symbol)} />
	</span>
{/if}

<style>
	.plate {
		flex: none;
		width: var(--logo-size, 40px);
		height: var(--logo-size, 40px);
		padding: calc(var(--logo-size, 40px) * 0.2);
		box-sizing: border-box;
		border-radius: var(--logo-radius, var(--r-control));
		background: var(--logo-plate);
		display: grid;
		place-items: center;
	}

	.plate img {
		width: 100%;
		height: 100%;
		object-fit: contain;
		display: block;
	}
</style>
