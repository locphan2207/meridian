<script lang="ts">
	import { API } from '$lib/data/api';
	import { initials } from '$lib/domain/congressFeed';
	import { inSample } from '$lib/plus/SamplePreview.svelte';

	interface Props {
		name: string;
		/** The bioguide ID. Absent for a filer on no current list, who has initials only. */
		id?: string;
		/** `row` 30px (the table), `panel` 26px (the side panel), `header` 72px (the member page). */
		size?: 'row' | 'panel' | 'header';
	}

	let { name, id, size = 'row' }: Props = $props();

	/** Set when the portrait route answers 404 (no portrait Wikidata can be sure of) or fails. */
	let broken = $state(false);
	const letters = $derived(initials(name));
	/** A Plus lock's sample asks for nothing: its members are made up, initials only. */
	const sample = inSample();
</script>

<!--
	A member's portrait, from `/api/politicians/{id}/portrait` (Wikimedia
	Commons, through the server; a day at the edge), over their initials. The
	initials are always drawn, so the mark is never empty while the image
	loads, and they are all that remains when it 404s. Lazy, so a 90-day feed
	asks only for the rows on screen. Decorative: the name is beside it.
-->
<span class="mark" data-size={size} aria-hidden="true">
	<span class="letters">{letters}</span>
	{#if id && !broken && !sample}
		<img src={API.portrait(id)} alt="" loading="lazy" decoding="async" onerror={() => (broken = true)} />
	{/if}
</span>

<style>
	.mark {
		position: relative;
		flex: none;
		width: 30px;
		height: 30px;
		border-radius: var(--r-round);
		background: var(--raised);
		border: 1px solid var(--ink-border-soft);
		display: grid;
		place-items: center;
		overflow: hidden;
		font-size: var(--text-caption);
		color: var(--ink-secondary);
	}

	.mark[data-size='panel'] {
		width: 26px;
		height: 26px;
		font-size: var(--text-label);
	}

	.mark[data-size='header'] {
		width: 72px;
		height: 72px;
		border-color: var(--ink-border);
		font-size: var(--text-hero-stat);
		font-family: var(--font-display);
	}

	img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: 50% 20%;
	}
</style>
