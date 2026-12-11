<script lang="ts" module>
	import { getContext, setContext, type Snippet } from 'svelte';

	const KEY = Symbol('plus-sample');

	/**
	 * Whether a component is drawn inside a sample preview. A component that
	 * would ask the network for something of its own — a member's portrait —
	 * asks this first, so the preview makes no request.
	 */
	export function inSample(): boolean {
		return getContext<boolean | undefined>(KEY) === true;
	}
</script>

<script lang="ts">
	/**
	 * The sample under a Plus lock (owner, 10 December 2026: "I still want the
	 * fake screenshot to be shown … that should just be fake screenshots
	 * rather than real data").
	 *
	 * The feature's own components, drawn from `data/samples.ts` — a fictional
	 * company and fictional people in a sample year, never the open name's
	 * data — so a reader without Plus sees what the feature is. It is an
	 * illustration and is built to read as one:
	 *
	 * - **Labelled.** "Sample data" in the preview's corner, kept in view while
	 *   the preview scrolls past (`position: sticky`), and never dimmed.
	 * - **Dimmed and faded** (`--sample-dim`, `--sample-fade`) — the shape of
	 *   the feature stays legible, its figures do not pass for a reading.
	 * - **Inert and hidden from assistive technology.** Nothing in it can be
	 *   focused, pressed or hovered; a screen reader hears the lock card and
	 *   the one line here saying a sample is shown. Its text is exempt from
	 *   `check:ui`'s contrast rule (`data-contrast-exempt`) because it is a
	 *   picture of a panel, not a panel.
	 *
	 * It lays its children out as the panel it stands in lays out its own: a
	 * column with the parent's `gap`, so a tab's sections keep their spacing.
	 * Nothing here decides who sees it — the panel draws it beside its
	 * `PlusLock`, where the route answered `locked` or `402`.
	 */
	interface Props {
		/** What is shown, for the screen-reader line: "the Earnings tab". */
		what: string;
		/** After "Sample data" on the label: "a made-up company". */
		note?: string;
		/**
		 * A whole view's preview: from 768 it takes the rest of the view's
		 * height and scrolls inside it, under the lock card, as the view's own
		 * workspace scrolls under its header. Below 768 the view scrolls as
		 * one (`ViewScroll`) and this changes nothing.
		 */
		fill?: boolean;
		children: Snippet;
	}

	let { what, note = 'a made-up company', fill = false, children }: Props = $props();

	setContext(KEY, true);
</script>

<div class="sample" data-sample-preview data-fill={fill ? '' : undefined}>
	<p class="sr">Below the card, a preview of {what} drawn from made-up sample data.</p>
	<div class="frame" inert aria-hidden="true">
		<div class="label-row">
			<span class="label"><b>Sample data</b>{#if note}<span class="note">· {note}</span>{/if}</span>
		</div>
		<div class="body" data-contrast-exempt>
			{@render children()}
		</div>
	</div>
</div>

<style>
	.sample,
	.frame,
	.body {
		display: flex;
		flex-direction: column;
		gap: inherit;
		min-width: 0;
	}

	.sample {
		flex: none;
	}

	@media (min-width: 768px) {
		.sample[data-fill] {
			flex: 1 1 auto;
			min-height: 0;
			overflow-y: auto;
		}
	}

	.frame {
		position: relative;
		user-select: none;
	}

	.body {
		opacity: var(--sample-dim);
		mask-image: linear-gradient(to bottom, var(--panel) calc(100% - var(--sample-fade)), transparent);
	}

	/*
	 * The label sits over the preview's top right and stays there while the
	 * panel scrolls past it — the scroller is the panel's, so sticky holds it
	 * in view for as long as any of the sample is. No height of its own, so
	 * it adds nothing to the panel's spacing.
	 */
	.label-row {
		position: sticky;
		/* Under whatever the panel pins above it — the drawer's tab bar sets
		   this — else the scroller's top. */
		top: var(--sample-top, 0px);
		z-index: 2;
		height: 0;
		display: flex;
		justify-content: flex-end;
		overflow: visible;
	}

	.label {
		display: inline-flex;
		align-items: baseline;
		gap: 6px;
		margin-top: 8px;
		padding: 4px 10px;
		border-radius: var(--r-round);
		background: var(--desk);
		box-shadow: inset 0 0 0 1px var(--ink-border-soft);
		color: var(--ink-secondary);
		font-size: var(--text-tag);
		white-space: nowrap;
	}

	.label b {
		color: var(--accent-text);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: -1px;
		padding: 0;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
		border: 0;
	}
</style>
