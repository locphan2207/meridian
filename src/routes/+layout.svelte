<script lang="ts">
	import IconContext from 'phosphor-svelte/lib/IconContext';
	import { SITE_TITLE } from '$lib/domain/pageHead';

	import '@fontsource-variable/newsreader';
	import '@fontsource-variable/onest';
	import '@fontsource-variable/geist-mono';
	import '../styles/global.css';
	import favicon from '$lib/assets/favicon.svg';

	// `children` is a snippet, Svelte 5's replacement for slots. Rendering it
	// with {@render} is the equivalent of React's {props.children}.
	let { children } = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>{SITE_TITLE}</title>
</svelte:head>

<!--
	Every phosphor icon ships with a hardcoded `role="img"` and no name, which
	tells a screen reader "there is an image here" and then declines to say what
	it is — twelve times on the terminal alone. They are all decorative: each sits
	inside a control that already carries the real label ("Remove AAPL from
	watchlist", "Add a symbol"), so the icon has nothing to add and announcing it
	only interrupts.

	Set once here rather than per icon because there are dozens of call sites and
	the useful default is the same at all of them. The library spreads context
	attributes before per-icon props, so any icon that genuinely is the only
	content of its control can still pass its own `aria-label` and win. The
	hand-rolled SVGs — the fear/greed dial — are unaffected and keep theirs.
-->
<IconContext values={{ 'aria-hidden': 'true' }}>
	{@render children()}
</IconContext>
