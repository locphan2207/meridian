<script lang="ts">
	import ActionOutcome from '$lib/auth/ActionOutcome.svelte';
	import AuthForm from '$lib/auth/AuthForm.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{data.mode === 'resetPassword' ? 'Choose a new password · Meridian' : 'Account · Meridian'}</title>
</svelte:head>

{#if data.mode === 'resetPassword'}
	<AuthForm mode="reset" code={data.code} />
{:else}
	{#key `${data.mode} ${data.code}`}
		<ActionOutcome mode={data.mode} code={data.code} />
	{/key}
{/if}
