<script lang="ts">
	import '@fontsource-variable/newsreader';
	import '@fontsource-variable/onest';
	import '../styles/global.css';
	import favicon from '$lib/assets/favicon.svg';

	// `children` is a snippet, Svelte 5's replacement for slots. Rendering it
	// with {@render} is the equivalent of React's {props.children}.
	let { children } = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Meridian</title>
</svelte:head>

{@render children()}
