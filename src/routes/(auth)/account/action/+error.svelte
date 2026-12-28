<script lang="ts">
	import { page } from '$app/state';
</script>

<!--
	An action link with a mode Meridian never sends, or none: a 404 drawn in the
	(auth) shell rather than the bare default, so it still reads as Meridian's.
-->
<svelte:head><title>Not found · Meridian</title></svelte:head>

<div class="gone">
	<h2>{page.status === 404 ? 'Link not recognised' : 'Something went wrong'}</h2>
	<p>{page.error?.message ?? 'Not found'}</p>
	<p class="back"><a href="/signin">Sign in</a> · <a href="/">Back to Meridian</a></p>
</div>

<style>
	.gone {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-auth-title);
		font-weight: 400;
		letter-spacing: -0.01em;
	}

	p {
		margin: 0;
		font-size: var(--text-lead);
		line-height: 1.45;
		color: var(--ink-label);
	}

	a {
		color: var(--accent-text);
		text-decoration: none;
	}

	a:hover {
		color: var(--accent);
		text-decoration: underline;
	}
</style>
