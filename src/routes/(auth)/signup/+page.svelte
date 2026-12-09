<script lang="ts">
	import AuthForm from '$lib/auth/AuthForm.svelte';
	import { plus } from '$lib/state/plus.svelte';

	// The terms carry the launch offer the form's box is drawn from (#366).
	// The (auth) group has no app shell to load them; idempotent and TTL-gated.
	$effect(() => {
		plus.load();
	});
</script>

<svelte:head><title>Create your Meridian account</title></svelte:head>

<AuthForm mode="signup" />
