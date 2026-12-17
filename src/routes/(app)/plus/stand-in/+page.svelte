<script lang="ts">
	/**
	 * `/plus/stand-in` — where Stripe's Customer Portal would open, in the
	 * owner's preview of Plus (`PLUS_PREVIEW`). Manage subscription, Keep Plus
	 * and Update card land here instead of on Stripe: the preview has no Stripe
	 * behind it, and says so rather than pretending to change anything.
	 *
	 * Outside the preview there is nothing to stand in for, and the page goes
	 * back to the account.
	 */
	import { goto } from '$app/navigation';
	import { previewing } from '$lib/data/preview';
	import { session } from '$lib/state/session.svelte';
	import ViewScroll from '$lib/ui/ViewScroll.svelte';

	$effect(() => {
		if (session.settled && !previewing()) {
			void goto('/account', { replaceState: true });
		}
	});
</script>

<svelte:head><title>Meridian Plus · Meridian</title></svelte:head>

<ViewScroll>
	<div class="island">
		<section class="stand-in">
			<span class="cap">Preview</span>
			<h1 class="title">Stripe's billing portal opens here</h1>
			<p class="line">
				This is the owner's preview of Meridian Plus, with no Stripe account behind it. Once the Stripe keys are
				set, this button opens Stripe's own page to add a card, change the plan or cancel. Nothing was changed.
			</p>
			<a class="btn outline" href="/account#billing">Back to Plan &amp; billing</a>
		</section>
	</div>
</ViewScroll>

<style>
	.island {
		flex: 1;
		display: flex;
		min-width: 0;
		border-radius: var(--r-frame);
		background: var(--panel);
	}

	.stand-in {
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: flex-start;
		gap: 14px;
		width: 100%;
		max-width: 480px;
		margin: 0 auto;
		padding: 40px 28px;
		box-sizing: border-box;
	}

	@media (max-width: 767px) {
		.island {
			border-radius: 0;
		}

		.stand-in {
			justify-content: flex-start;
			padding: 32px var(--phone-gutter);
		}
	}

	.cap {
		font-size: var(--text-label);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.title {
		margin: 0;
		font-family: var(--font-display);
		font-weight: 400;
		font-size: var(--text-read-earnings);
		line-height: 1.15;
		color: var(--ink-body);
	}

	.line {
		margin: 0;
		color: var(--ink-secondary);
		font-size: var(--text-ui);
		line-height: 1.5;
	}

	.btn {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		padding: 0 18px;
		border-radius: var(--r-control);
		color: var(--ink-body);
		font-size: var(--text-control);
		font-weight: 500;
		text-decoration: none;
		box-shadow: inset 0 0 0 1px var(--ink-line-strong);
		transition: background var(--dur-hover) var(--ease);
	}

	.btn:hover {
		background: var(--surface-hover);
	}

	.btn:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (prefers-reduced-motion: reduce) {
		.btn {
			transition: none;
		}
	}
</style>
