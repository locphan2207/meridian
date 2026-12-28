<script lang="ts">
	import type { ApiActionResult, ApiAppliedMode, ApiError } from '$lib/data/api';
	import { isApiError } from '$lib/data/api';
	import { applyActionCode } from '$lib/data/account';
	import { actionCode, actionFailure, actionTitle, actionWords } from '$lib/domain/accountAction';

	/**
	 * A confirm, change-email or undo link, applied once on arrival (#324).
	 *
	 * The code is applied by a POST the page sends, never by the GET that
	 * opened it, so a mail scanner that fetches links without running script
	 * spends nothing. What the page says is `actionWords` on success and the
	 * server's own sentence on failure, which for a dead link is
	 * `actionFailure` — the same words either way.
	 */
	let { mode, code }: { mode: ApiAppliedMode; code: string } = $props();

	let outcome = $state<ApiActionResult | ApiError | undefined>();
	let started = false;

	$effect(() => {
		// Kicking off the one request; `started` keeps a rerun off the wire.
		if (started) return;
		started = true;
		const oobCode = actionCode(code);
		if (!oobCode) {
			outcome = { error: actionFailure(mode), status: 400, code: 'action_link_invalid' };
			return;
		}
		void applyActionCode(mode, oobCode).then((result) => (outcome = result));
	});

	const words = $derived(outcome && !isApiError(outcome) ? actionWords(outcome) : undefined);
	const failure = $derived(outcome && isApiError(outcome) ? outcome.error : undefined);
</script>

<div class="outcome">
	<header>
		<!-- h2: the brand panel's headline is the page's h1. -->
		<h2>{words ? words.title : actionTitle(mode)}</h2>
	</header>

	{#if words}
		{#if words.line}<p class="line" role="status">{words.line}</p>{/if}
		{#if words.nudge}
			<p class="nudge">
				{words.nudge}
				<a href="/account#security">Change your password</a>
			</p>
		{/if}
	{:else if failure}
		<p class="failure" role="alert">{failure}</p>
	{:else}
		<p class="line" role="status">Checking the link…</p>
	{/if}

	<p class="back"><a href="/">Back to Meridian</a></p>
</div>

<style>
	.outcome {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	header {
		margin-bottom: 4px;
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
		overflow-wrap: anywhere;
	}

	.line {
		color: inherit;
	}

	.nudge,
	.back {
		color: var(--ink-label);
	}

	/* As AuthForm's: a link that cannot be used is the palette's negative. */
	.failure {
		padding: 10px 12px;
		border-radius: var(--r-field);
		border: 1px solid color-mix(in oklch, var(--down) 45%, transparent);
		background: color-mix(in oklch, var(--down) 12%, transparent);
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
