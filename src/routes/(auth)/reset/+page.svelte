<script lang="ts">
	import { page } from '$app/state';
	import AuthForm from '$lib/auth/AuthForm.svelte';

	// Where the reset mail's link lands. Identity Platform appends `mode`,
	// `oobCode`, `apiKey` and `lang` to the action URL; only the code is used.
	const code = $derived(page.url.searchParams.get('oobCode') ?? '');
</script>

<svelte:head><title>Choose a new Meridian password</title></svelte:head>

<AuthForm mode="reset" {code} />
