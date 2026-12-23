<script lang="ts">
	import { page } from '$app/state';
	import { selection } from '$lib/state/selection.svelte';
	import { plus } from '$lib/state/plus.svelte';
	import PlusChip from '$lib/ui/PlusChip.svelte';
	import { destinations } from './destinations';

	const pathname = $derived(page.url.pathname);
	const items = $derived(destinations(selection.symbol));
</script>

<!--
	Below 768 the top nav becomes this bar.

	It floats (#209): `--dock-inset` off the left, right and bottom edges, 64px
	tall and `--r-dock` round, on glass — the raised surface at 72%, blurred —
	with an inner hairline and a soft shadow. It is the one place the app puts
	glass over content, and nothing has to be read through it: what passes
	under it is a view's rows on their way off the screen. Each view's scroller
	ends `--dock-clear` lower, so its last row scrolls clear of it. Where
	`backdrop-filter` is not supported, or the reader asks for reduced
	transparency, the fill is `--raised` and opaque.

	It is positioned against the frame (`AppFrame`), not laid out in it, so the
	workspace runs to the bottom of the screen under it. It used to be a 58px
	strip on `--raised` flush on the content.

	The active treatment is the top bar's, not a second invention: the same
	`--surface-active` fill and body ink it gives `.nav-item.active` at desk
	width, behind the icon and the label — never the accent (#446 A2).

	A Plus view the reader lacks — Macro, Congress — carries an accent dot at
	its icon's shoulder (#359), and says "Plus" in its label for a screen
	reader. Entitled, and while billing is off, there is none.

	The watchlist is not a tab. It is the toggle before the logo in the top bar,
	as it is from 1024 to 1279: on the left, where the rail is at desk width, and
	out of a bar whose tabs replace the view rather than open over it.
-->
<nav class="bottom-tabs">
	{#each items as item (item.href)}
		{@const active = pathname.startsWith(item.match)}
		{@const locked = plus.locked(item.feature)}
		<a
			href={item.href}
			class:active
			aria-current={active ? 'page' : undefined}
			aria-label={locked ? `${item.short}, Plus` : undefined}
		>
			<span class="mark"
				><item.icon size={20} aria-hidden="true" />{#if locked}<span class="dot"><PlusChip form="dot" /></span>{/if}</span
			>
			<span class="label">{item.short}</span>
		</a>
	{/each}
</nav>

<style>
	.bottom-tabs {
		position: absolute;
		left: var(--dock-inset);
		right: var(--dock-inset);
		bottom: calc(var(--dock-inset) + env(safe-area-inset-bottom));
		/* Over the views and the watchlist's overlay; under the search panel
		 * (20) and the account menu (10), which open over everything. */
		z-index: 5;
		height: var(--dock-h);
		display: flex;
		align-items: stretch;
		gap: 2px;
		padding: 6px;
		border-radius: var(--r-dock);
		background: var(--raised);
		box-shadow: var(--dock-shadow);
	}

	@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
		@media not (prefers-reduced-transparency: reduce) {
			.bottom-tabs {
				background: var(--dock-fill);
				backdrop-filter: var(--dock-blur);
				-webkit-backdrop-filter: var(--dock-blur);
			}
		}
	}

	a {
		flex: 1;
		/* Five equal targets in 370px are 71px each, so the label has to be
		 * free to shrink rather than widen the bar past the viewport. */
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		border-radius: calc(var(--r-dock) - 6px);
		color: var(--ink-secondary);
		text-decoration: none;
		transition:
			color var(--dur-hover) var(--ease),
			background var(--dur-hover) var(--ease);
	}

	.mark {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		height: 24px;
	}

	/* A Plus view the reader lacks (#359): a dot at the icon's shoulder, where
	   a word has no room under five tabs at 360. The tab keeps its place. */
	.dot {
		position: absolute;
		top: 1px;
		right: -6px;
	}

	/* 11px at every width: the bar's own size, not the type ladder's lifted
	 * label, so five words fit 360. */
	.label {
		font-size: var(--text-dock);
		font-weight: 500;
		max-width: 100%;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	a.active {
		color: var(--ink-body);
		background: var(--surface-active);
	}
</style>
