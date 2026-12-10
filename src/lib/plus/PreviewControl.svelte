<script lang="ts">
	import Eye from 'phosphor-svelte/lib/Eye';
	import X from 'phosphor-svelte/lib/X';
	import { PREVIEW_STATES, type ApiPlusPreview, type PreviewAs } from '$lib/data/api';
	import { PREVIEW_LABELS } from '$lib/domain/plusPreview';
	import { offer } from '$lib/state/offer.svelte';
	import { preview } from '$lib/state/preview.svelte';

	/**
	 * The owner's "View as" control (`PLUS_PREVIEW`): a small chip in the
	 * bottom-left corner, out of the top bar, drawn only while `preview.view`
	 * is set — which is only in a browser the server marked for an account the
	 * switch names. It opens a panel that picks the state the server answers
	 * for: Free, Plus, Trial (with its last day), Past due, Plus ended or
	 * Visitor, and the launch offer on or off (with its last day). Apply
	 * writes the state to this browser's cookie and reloads into it; nothing
	 * is written to the account.
	 *
	 * On a phone it sits above the tab bar, and moves to the top of the view
	 * while the launch offer's corner card holds that place.
	 */

	const view = $derived(preview.view);

	let open = $state(false);
	let as = $state<PreviewAs>('free');
	let trialEnd = $state('');
	let offerOn = $state(false);
	let offerUntil = $state('');

	/** The form starts from the state in force each time it opens. */
	function show() {
		if (!view) return;
		as = view.as;
		trialEnd = view.trialEnd ?? '';
		offerOn = view.offer;
		offerUntil = view.offerUntil ?? '';
		open = true;
	}

	function apply(event: SubmitEvent) {
		event.preventDefault();
		const next: ApiPlusPreview = { as, offer: offerOn };
		if (as === 'trial' && trialEnd) next.trialEnd = trialEnd;
		if (offerOn && offerUntil) next.offerUntil = offerUntil;
		void preview.choose(next);
	}

	const label = $derived(view ? `${PREVIEW_LABELS[view.as]}${view.offer ? ' · offer' : ''}` : '');
</script>

{#if view}
	<div class="preview" class:lifted={offer.corner} data-preview-control>
		{#if open}
			<form class="panel" aria-label="View Meridian Plus as" onsubmit={apply}>
				<div class="head">
					<span class="eyebrow">Preview · View as</span>
					<button type="button" class="close" aria-label="Close" onclick={() => (open = false)}>
						<X size="14" aria-hidden="true" />
					</button>
				</div>

				<fieldset class="states">
					<legend class="sr">State</legend>
					{#each PREVIEW_STATES as state (state)}
						<label class="state" class:on={as === state}>
							<input type="radio" name="preview-as" value={state} bind:group={as} />
							<span>{PREVIEW_LABELS[state]}</span>
						</label>
					{/each}
				</fieldset>

				{#if as === 'trial'}
					<label class="field">
						<span>Trial's last day</span>
						<input type="date" bind:value={trialEnd} />
					</label>
				{/if}

				<label class="toggle">
					<input type="checkbox" bind:checked={offerOn} />
					<span>Launch offer on</span>
				</label>
				{#if offerOn}
					<label class="field">
						<span>Offer's last day <em>(optional)</em></span>
						<input type="date" bind:value={offerUntil} />
					</label>
				{/if}

				<p class="note">Only this browser, and only accounts PLUS_PREVIEW names. Nothing is saved to the account.</p>
				{#if preview.error}<p class="error" role="alert">{preview.error}</p>{/if}

				<button type="submit" class="apply" disabled={preview.busy}>Apply</button>
			</form>
		{:else}
			<button type="button" class="chip" aria-label="Preview of Meridian Plus: viewing as {label}" onclick={show}>
				<Eye size="14" aria-hidden="true" />
				<span>Preview · {label}</span>
			</button>
		{/if}
	</div>
{/if}

<style>
	.preview {
		position: fixed;
		left: 24px;
		bottom: 24px;
		z-index: 25;
	}

	/* The phone: the frame's gutter, above the tab bar — or, while the offer's
	   corner card holds that place, under the top bar. */
	@media (max-width: 767px) {
		.preview {
			left: var(--phone-gutter);
			bottom: calc(var(--dock-clear) + 12px);
		}

		.preview.lifted {
			top: calc(var(--topbar-h) + 12px);
			bottom: auto;
		}
	}

	.chip {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		padding: 0 12px;
		border: 0;
		border-radius: var(--r-round);
		background: var(--overlay);
		box-shadow: var(--overlay-shadow);
		color: var(--accent-text);
		font-size: var(--text-caption);
		font-weight: 500;
		cursor: pointer;
	}

	.chip:hover {
		background: var(--surface-hover);
	}

	.panel {
		width: 300px;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 16px;
		border-radius: var(--r-glass);
		background: var(--overlay);
		box-shadow: var(--overlay-shadow);
		color: var(--ink-body);
		font-size: var(--text-ui);
	}

	@media (max-width: 767px) {
		.panel {
			width: calc(100vw - 2 * var(--phone-gutter));
		}
	}

	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.eyebrow {
		color: var(--accent-text);
		font-size: var(--text-label);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.close {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		padding: 0;
		border: 0;
		border-radius: var(--r-control);
		background: transparent;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.close:hover {
		background: var(--surface-hover);
	}

	.states {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 4px;
		margin: 0;
		padding: 0;
		border: 0;
	}

	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	.state {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 36px;
		padding: 0 6px;
		border-radius: var(--r-control);
		background: var(--raised);
		color: var(--ink-secondary);
		font-size: var(--text-caption);
		text-align: center;
		cursor: pointer;
	}

	.state.on {
		background: var(--accent-segment);
		color: var(--accent-text);
	}

	.state input {
		position: absolute;
		opacity: 0;
		inset: 0;
		margin: 0;
		cursor: pointer;
	}

	.state:has(input:focus-visible) {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
		color: var(--ink-secondary);
		font-size: var(--text-caption);
	}

	.field em {
		font-style: normal;
		color: var(--ink-label);
	}

	.field input {
		min-height: 36px;
		padding: 0 10px;
		border: 0;
		border-radius: var(--r-control);
		background: var(--raised);
		color: var(--ink-body);
		font: inherit;
		font-size: var(--text-input);
		color-scheme: dark;
	}

	.toggle {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 32px;
		cursor: pointer;
	}

	.toggle input {
		width: 16px;
		height: 16px;
		margin: 0;
		accent-color: var(--accent);
	}

	.note {
		margin: 0;
		color: var(--ink-label);
		font-size: var(--text-caption);
		line-height: 1.4;
	}

	.error {
		margin: 0;
		color: var(--down);
		font-size: var(--text-caption);
	}

	.apply {
		min-height: 40px;
		border: 0;
		border-radius: var(--r-control);
		background: var(--accent);
		color: var(--desk);
		font-size: var(--text-control);
		font-weight: 600;
		cursor: pointer;
	}

	.apply:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.chip:focus-visible,
	.close:focus-visible,
	.apply:focus-visible,
	.field input:focus-visible,
	.toggle input:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
</style>
