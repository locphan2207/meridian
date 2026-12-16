<script lang="ts">
	/**
	 * A locked Plus feature, shown the way a product page would show it (owner,
	 * 11 December 2026: "Think of this similarly to product marketing page,
	 * when the feature is locked, we show case them what the feature can be
	 * for … Make it nice"). What a panel draws, and all it draws, where its
	 * route answered `locked` or `402`.
	 *
	 * Two halves. **The copy**: a "Meridian Plus" eyebrow with the lock, a
	 * headline about what the reader gets, a lede, two or three points with
	 * icons, and the lock's buttons — every word from `data/plusShowcase.ts`,
	 * one entry a surface. **The visual**: the feature's product shots on a
	 * stage of their own, the desktop shot in a browser window and the phone
	 * shot in a phone in front of its corner, with "Preview · example data" on
	 * it. The framing is what says "picture of the product": nothing on the
	 * stage is drawn at the app's own size or on the app's own panels.
	 *
	 * The pictures are the feature's own components drawn from the fictional
	 * example data in `data/samples.ts` (`npm run plus:shots`): no name, figure
	 * or date of the open name, no publisher. The section asks for nothing but
	 * its two images, lazily.
	 *
	 * The buttons are the lock's (#359): `unlock` and `join` open the upgrade
	 * sheet for this feature, `trial` links to sign-up with the offer's line
	 * and back here after (`trialHref`). While it is mounted the launch
	 * offer's corner card stays away (`offer.lockShown`). `state` overrides
	 * the reader's own, for the dev page alone — a panel never passes it.
	 *
	 * How it sits is the width it is given, not a prop: a container query on
	 * its own box. Under 720px — a phone, a narrow drawer — the copy, the
	 * buttons, then the visual, full width. From 720 the copy on the left and
	 * the visual on the right, capped so the shots stay thumbnail-sized. No
	 * animation: it is simply there when it loads.
	 */
	import { onMount, type Component } from 'svelte';
	import { page } from '$app/state';
	import Lock from 'phosphor-svelte/lib/Lock';
	import Bank from 'phosphor-svelte/lib/Bank';
	import Briefcase from 'phosphor-svelte/lib/Briefcase';
	import Buildings from 'phosphor-svelte/lib/Buildings';
	import CalendarDots from 'phosphor-svelte/lib/CalendarDots';
	import ChartBar from 'phosphor-svelte/lib/ChartBar';
	import ChartLine from 'phosphor-svelte/lib/ChartLine';
	import FlowArrow from 'phosphor-svelte/lib/FlowArrow';
	import IdentificationCard from 'phosphor-svelte/lib/IdentificationCard';
	import Notebook from 'phosphor-svelte/lib/Notebook';
	import Path from 'phosphor-svelte/lib/Path';
	import Scales from 'phosphor-svelte/lib/Scales';
	import Stamp from 'phosphor-svelte/lib/Stamp';
	import Table from 'phosphor-svelte/lib/Table';
	import Tag from 'phosphor-svelte/lib/Tag';
	import UserSwitch from 'phosphor-svelte/lib/UserSwitch';
	import UsersThree from 'phosphor-svelte/lib/UsersThree';
	import sizes from '$lib/data/plusShots.json';
	import { SHOWCASES, SHOWCASE_ADDRESS, SHOWCASE_CHIP, type ShowcaseIcon, type ShowcaseKey } from '$lib/data/plusShowcase';
	import { LOCK_BUTTONS, PLANS_HREF, trialHref, type LockAction } from '$lib/domain/plusLock';
	import { returnFrom } from '$lib/domain/upgrade';
	import { offer } from '$lib/state/offer.svelte';
	import { plus } from '$lib/state/plus.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { terminal } from '$lib/state/terminal.svelte';

	interface Props {
		surface: ShowcaseKey;
		/** The headline's level in the page's outline. */
		heading?: 'h2' | 'h3';
		state?: LockAction;
	}

	let { surface, heading = 'h2', state }: Props = $props();

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const ICONS: Record<ShowcaseIcon, Component<any>> = {
		bars: ChartBar,
		flow: FlowArrow,
		scales: Scales,
		buildings: Buildings,
		insider: UserSwitch,
		stamp: Stamp,
		notebook: Notebook,
		tag: Tag,
		bank: Bank,
		calendar: CalendarDots,
		curve: ChartLine,
		table: Table,
		members: UsersThree,
		member: IdentificationCard,
		timeline: Path,
		briefcase: Briefcase
	};

	const id = $props.id();
	const copy = $derived(SHOWCASES[surface]);
	const desktop = $derived(sizes[copy.desktop].desktop);
	const phone = $derived(sizes[copy.phone].phone);

	const shown = $derived(state ?? plus.action);
	const button = $derived(LOCK_BUTTONS[shown]);
	const trial = $derived(
		shown === 'trial' ? trialHref(returnFrom(page.url.pathname, selection.symbol, terminal.tab)) : undefined
	);

	onMount(() => offer.lockShown());
</script>

<div class="host">
	<section class="showcase" data-plus-showcase={surface} aria-labelledby="{id}-h">
		<div class="copy">
			<span class="eyebrow"><Lock size="1.05em" weight="bold" aria-hidden="true" />Meridian Plus</span>
			<svelte:element this={heading} id="{id}-h" class="headline">{copy.headline}</svelte:element>
			<p class="lede">{copy.lede}</p>
			<ul class="points">
				{#each copy.points as point (point.text)}
					{@const Icon = ICONS[point.icon]}
					<li>
						<span class="glyph" aria-hidden="true"><Icon size={16} weight="bold" /></span>
						<span>{point.text}</span>
					</li>
				{/each}
			</ul>

			<div class="act">
				<div class="buttons">
					{#if trial}
						<a class="btn primary" href={trial}>{button.label}</a>
					{:else}
						<button type="button" class="btn primary" onclick={() => plus.openSheet(copy.feature)}>{button.label}</button>
					{/if}
					<a class="btn secondary" href={PLANS_HREF}>What’s in Plus</a>
				</div>
				{#if button.note}
					<p class="note"><span class="note-eyebrow">{button.note.eyebrow}</span>{button.note.text}</p>
				{/if}
			</div>
		</div>

		<figure class="stage" data-plus-shot={surface}>
			<div class="window">
				<div class="bar" aria-hidden="true">
					<span class="dots"><i></i><i></i><i></i></span>
					<span class="address">{SHOWCASE_ADDRESS}</span>
				</div>
				<img
					class="desktop"
					src="/plus/{copy.desktop}-desktop.webp"
					alt={copy.alt.desktop}
					width={desktop[0]}
					height={desktop[1]}
					loading="lazy"
					decoding="async"
				/>
			</div>
			<div class="device">
				<img
					class="phone"
					src="/plus/{copy.phone}-phone.webp"
					alt={copy.alt.phone}
					width={phone[0]}
					height={phone[1]}
					loading="lazy"
					decoding="async"
				/>
			</div>
			<figcaption class="chip">{SHOWCASE_CHIP}</figcaption>
		</figure>
	</section>
</div>

<style>
	.host {
		container-type: inline-size;
		min-width: 0;
	}

	/* Narrow: copy, buttons, then the visual, full width. */
	.showcase {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 28px;
		padding: 20px 4px 8px;
	}

	.copy {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		min-width: 0;
	}

	.eyebrow {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 4px 10px;
		border-radius: var(--r-round);
		box-shadow: inset 0 0 0 1px var(--plus-chip-edge);
		color: var(--plus-chip-ink);
		font-size: var(--text-label);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.headline {
		margin: 16px 0 0;
		font-family: var(--font-display);
		font-weight: 400;
		font-size: var(--text-read-earnings);
		line-height: 1.18;
		color: var(--ink-body);
		text-wrap: balance;
	}

	.lede {
		margin: 10px 0 0;
		max-width: 52ch;
		font-size: var(--text-lead);
		line-height: 1.55;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	.points {
		margin: 20px 0 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.points li {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		font-size: var(--text-ui);
		line-height: 1.45;
		color: var(--ink-body);
	}

	.glyph {
		flex: none;
		display: grid;
		place-items: center;
		width: 26px;
		height: 26px;
		margin-top: -3px;
		border-radius: var(--r-control);
		background: var(--showcase-point-fill);
		color: var(--accent-text);
	}

	.act {
		align-self: stretch;
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin-top: 24px;
	}

	.buttons {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.btn {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 48px;
		padding: 0 20px;
		border: 0;
		border-radius: var(--r-control);
		font: inherit;
		font-size: var(--text-control);
		text-decoration: none;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background var(--dur-hover) var(--ease),
			box-shadow var(--dur-hover) var(--ease);
	}

	.btn.primary {
		background: var(--accent);
		color: var(--desk);
		font-weight: 600;
	}

	.btn.primary:hover {
		background: var(--accent-text);
	}

	/* On a phone "What's in Plus" is a link under the button, not a second box. */
	.btn.secondary {
		min-height: 44px;
		background: none;
		color: var(--accent-text);
		font-weight: 500;
	}

	.btn.secondary:hover {
		color: var(--accent);
	}

	.btn:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.note {
		order: -1;
		margin: 0;
		font-size: var(--text-caption);
		line-height: 1.5;
		color: var(--ink-secondary);
	}

	.note-eyebrow {
		display: block;
		color: var(--accent-text);
		font-size: var(--text-tag);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	/*
	 * The stage. Its own container, so the window and the phone are measured
	 * from the stage's width and keep their composition at any size: the
	 * window across the top-left, the phone over its lower-right corner, the
	 * chip under the window's lower-left.
	 */
	.stage {
		container-type: inline-size;
		position: relative;
		width: 100%;
		max-width: 560px;
		justify-self: center;
		margin: 0;
		border-radius: var(--r-frame);
		background: var(--showcase-stage);
		box-shadow: var(--showcase-stage-edge);
		overflow: hidden;
	}

	/* Lengths in `cqw` are the stage's: the window, the phone and the chip are its children. */
	.window {
		width: 80cqw;
		margin: 7cqw 7cqw 15cqw;
		border-radius: var(--r-window);
		background: var(--panel);
		box-shadow: var(--showcase-shadow);
		overflow: hidden;
	}

	.bar {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 22px;
		padding: 0 8px;
		background: var(--showcase-window-bar);
	}

	.dots {
		flex: none;
		display: flex;
		gap: 4px;
	}

	.dots i {
		width: 6px;
		height: 6px;
		border-radius: var(--r-round);
		background: var(--showcase-window-dot);
	}

	.address {
		flex: 0 1 auto;
		min-width: 0;
		margin: 0 auto;
		padding: 0 10px;
		border-radius: var(--r-tag);
		background: var(--showcase-window-address);
		color: var(--ink-label);
		font-size: var(--text-tag);
		line-height: 15px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	img {
		display: block;
		width: 100%;
		height: auto;
		object-fit: cover;
		object-position: top;
		background: var(--panel);
	}

	.desktop {
		aspect-ratio: 16 / 10;
	}

	.device {
		position: absolute;
		right: 6cqw;
		bottom: 5cqw;
		width: 24cqw;
		padding: 1.2cqw;
		border-radius: var(--r-device);
		background: var(--showcase-device);
		box-shadow: var(--showcase-shadow);
	}

	.phone {
		aspect-ratio: 390 / 800;
		border-radius: calc(var(--r-device) - 4px);
	}

	.chip {
		position: absolute;
		left: 7cqw;
		bottom: 4.5cqw;
		padding: 3px 10px;
		border-radius: var(--r-round);
		background: var(--showcase-chip-fill);
		box-shadow: inset 0 0 0 1px var(--showcase-chip-edge);
		color: var(--ink-secondary);
		font-size: var(--text-tag);
		font-weight: 500;
		line-height: 16px;
		white-space: nowrap;
	}

	/* From 420: the buttons side by side, the secondary outlined, the note under them. */
	@container (min-width: 420px) {
		.buttons {
			flex-direction: row;
			flex-wrap: wrap;
			gap: 10px;
		}

		.btn {
			min-height: 44px;
		}

		.btn.secondary {
			color: var(--ink-body);
			box-shadow: inset 0 0 0 1px var(--ink-line-strong);
		}

		.btn.secondary:hover {
			color: var(--ink-body);
			background: var(--surface-hover);
		}

		.note {
			order: 0;
		}
	}

	/* From 720: copy on the left, the visual on the right. */
	@container (min-width: 720px) {
		.showcase {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.08fr);
			align-items: center;
			column-gap: 48px;
			padding: 36px 32px;
		}

		.copy {
			max-width: 460px;
		}

		.stage {
			justify-self: end;
		}
	}

	@container (min-width: 1000px) {
		.showcase {
			column-gap: 64px;
			padding: 56px 48px;
		}

		.headline {
			font-size: var(--text-auth-title);
		}

		.copy {
			max-width: 480px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.btn {
			transition: none;
		}
	}
</style>
