<script lang="ts">
	import { passwordMeetsRule } from '$lib/domain/account';

	/**
	 * The password rule's hint, as sign-up, the reset form and the account
	 * page's Password row (#327) all state it: one sentence, which turns
	 * green when `passwordMeetsRule` — the server's own check — is met. One
	 * component, so the three cannot word or judge the rule differently.
	 */
	let { password, id }: { password: string; id?: string } = $props();
</script>

<span {id} class="password-hint" class:met={passwordMeetsRule(password)}>
	At least 10 characters, one of them not a letter.
</span>

<style>
	.password-hint {
		font-size: var(--text-small);
		color: var(--ink-caption-dim);
	}

	.met {
		color: var(--up-text);
	}
</style>
