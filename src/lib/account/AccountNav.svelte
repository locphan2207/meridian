<script lang="ts">
	import { accountSections, type AccountSection } from '$lib/domain/accountPage';

	/**
	 * The account page's sections, as links to their hashes (design §2).
	 *
	 * From 1024 a column in its own island, the open section in the rail's
	 * selected style (`--accent-selected`, a 2px inner edge). Below it a row of
	 * links that scrolls sideways when five do not fit, on purpose — so it is
	 * marked `data-sideways` for the phone suite.
	 *
	 * Plain links: the hash is the section, so a link can open one, and a
	 * section change is the browser's jump to an id — a scroll, not a
	 * transition.
	 */
	let {
		current,
		sections = accountSections()
	}: { current: AccountSection; sections?: ReturnType<typeof accountSections> } = $props();
</script>

<nav class="nav" aria-label="Account sections" data-sideways>
	{#each sections as s (s.id)}
		<a
			class="item"
			class:selected={s.id === current}
			href="#{s.id}"
			aria-current={s.id === current ? 'location' : undefined}>{s.label}</a
		>
	{/each}
</nav>

<style>
	.nav {
		display: flex;
		gap: 2px;
		overflow-x: auto;
		scrollbar-width: none;
		padding: 6px 8px;
	}

	.nav::-webkit-scrollbar {
		display: none;
	}

	.item {
		flex: none;
		display: flex;
		align-items: center;
		min-height: var(--target);
		padding: 6px 10px;
		border-radius: var(--r-field);
		font-size: var(--text-ui);
		color: var(--ink-secondary);
		white-space: nowrap;
		text-decoration: none;
		transition: background var(--dur-hover) var(--ease);
	}

	.item:hover {
		background: var(--accent-hover);
		color: var(--ink-body);
	}

	.item.selected {
		background: var(--accent-selected);
		color: var(--accent-text);
	}

	/* A column from 1024, the rail's selected edge on the open section. */
	@media (min-width: 1024px) {
		.nav {
			flex-direction: column;
			overflow-x: visible;
			padding: 8px;
		}

		.item {
			min-height: 36px;
		}

		.item.selected {
			box-shadow: inset 2px 0 0 var(--accent);
		}
	}
</style>
