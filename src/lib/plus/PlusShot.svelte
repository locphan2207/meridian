<script lang="ts" module>
	/** The pictures `npm run plus:shots` writes to `static/plus/`, one per locked surface. */
	export type PlusShotKey = 'earnings' | 'flow' | 'ownership' | 'notes' | 'macro' | 'politicians' | 'member';
</script>

<script lang="ts">
	/**
	 * A product screenshot of a Plus feature, under its lock card (owner, 11
	 * December 2026: "Sample data here means the pictures that is like a
	 * product advertisement screenshots").
	 *
	 * The picture is the feature's own components drawn from `data/samples.ts`
	 * — Example Corp (`EXMPL`), made-up holders, insiders and House members, a
	 * 2029–2031 sample year — and captured by `scripts/plus-shots.mjs` from
	 * `/dev/plus-shots/{shot}`, a desktop and a phone shot each, committed as
	 * WebP under `static/plus/`. A phone gets the phone shot (`<picture>`).
	 *
	 * It is a picture, not a panel: nothing in it can be read by a script or
	 * a screen reader as the open name's figures, it makes no request but its
	 * own image, and the caption says it is example data. The `alt` says what
	 * the feature is.
	 */
	import sizes from '$lib/data/plusShots.json';

	interface Props {
		shot: PlusShotKey;
		/** What the picture shows, for a screen reader: "The Earnings tab: four prints as bar cards…" */
		alt: string;
	}

	let { shot, alt }: Props = $props();

	const size = $derived(sizes[shot]);
</script>

<figure class="shot" data-plus-shot={shot}>
	<picture>
		<source media="(max-width: 767px)" srcset="/plus/{shot}-phone.webp" width={size.phone[0]} height={size.phone[1]} />
		<img
			src="/plus/{shot}-desktop.webp"
			{alt}
			width={size.desktop[0]}
			height={size.desktop[1]}
			loading="lazy"
			decoding="async"
		/>
	</picture>
	<figcaption>What Plus shows · example data</figcaption>
</figure>

<style>
	.shot {
		flex: none;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}

	img {
		display: block;
		width: 100%;
		height: auto;
		border-radius: var(--r-frame);
		box-shadow: var(--frame-shadow);
		background: var(--panel);
	}

	figcaption {
		font-size: var(--text-caption);
		line-height: 1.4;
		color: var(--ink-label);
	}
</style>
