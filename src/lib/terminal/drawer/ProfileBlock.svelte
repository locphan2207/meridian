<script lang="ts">
	import { API, type ApiProfileSource } from '$lib/data/api';
	import { NONE, num } from '$lib/domain/format';
	import { excerptOf, hostOf } from '$lib/domain/profile';
	import { profile } from '$lib/state/profile.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/**
	 * What the company is, at the top of Overview: logo and name, one line of
	 * identity, who runs it, and the lead of its Wikipedia article.
	 *
	 * Reads its own store, as the Ownership tab does, and fails on its own:
	 * the profile's three upstreams failing draws an error here and leaves the
	 * statistics under it alone.
	 *
	 * **The CEO row is always drawn**, with an em dash when there is none, and
	 * that is deliberate: Intel's answer is the dash, because none of its
	 * nine Wikidata statements can be established as current
	 * (`domain/profile.ts`), and a row that vanished would hide that the
	 * question was asked. Everything else that is absent is left out of the
	 * identity line, which is a sentence, not a table.
	 *
	 * A name with no facts at all — a fund — says so in one line rather than
	 * drawing a block of dashes for founders it never had.
	 *
	 * The logo sits on a light plate: a mark on Commons is drawn for a white
	 * page, and Apple's is black. No logo is no plate; an image that fails to
	 * load removes itself rather than leaving a broken frame.
	 *
	 * The summary is Wikipedia's text, CC BY-SA 4.0, so it carries its
	 * attribution directly under it — the article, linked, and the licence —
	 * rather than only in the Sources line, where a reader of the paragraph
	 * would not connect the two. No article is no paragraph and no line.
	 */
	interface Props {
		symbol: string;
		/** The company record's name, for a profile that has none of its own. */
		fallbackName?: string;
	}

	let { symbol, fallbackName }: Props = $props();

	const record = $derived(profile.get(symbol));
	const pending = $derived(!symbol || profile.pending(symbol));
	const failure = $derived(profile.failure(symbol));

	const name = $derived(record?.name ?? fallbackName ?? symbol);
	const website = $derived(hostOf(record?.website));
	const founded = $derived(record?.founded?.slice(0, 4));

	const identity = $derived(
		[
			record?.headquarters,
			founded ? `Founded ${founded}` : undefined,
			record?.founders?.length
				? `${record.founders.length === 1 ? 'Founder' : 'Founders'} ${record.founders.join(', ')}`
				: undefined
		].filter((s): s is string => !!s)
	);

	const facts = $derived(
		!!record &&
			!!(
				record.summary ||
				record.headquarters ||
				record.founded ||
				record.founders ||
				record.ceo ||
				record.employees ||
				record.website ||
				record.logo
			)
	);

	// Per symbol, so opening another name starts collapsed.
	let expandedFor = $state<string | undefined>();
	const expanded = $derived(expandedFor === symbol);
	const excerpt = $derived(record?.summary ? excerptOf(record.summary) : undefined);

	let brokenLogo = $state<string | undefined>();
	const showLogo = $derived(!!record?.logo && brokenLogo !== symbol);

	const SOURCE_NAME: Record<ApiProfileSource, string> = {
		nasdaq: 'Nasdaq',
		sec: 'SEC',
		wikidata: 'Wikidata',
		wikipedia: 'Wikipedia'
	};
	const LICENCE = 'https://creativecommons.org/licenses/by-sa/4.0/';
	const SOURCE_FACTS: Record<string, string> = {
		name: 'name',
		summary: 'summary, the article’s lead',
		website: 'website',
		headquarters: 'headquarters',
		founded: 'founding date',
		founders: 'founders',
		ceo: 'CEO',
		employees: 'employees',
		logo: 'logo file'
	};

	/** Each source that supplied something, with what it supplied, in the order the block reads. */
	const sources = $derived.by(() => {
		const by = new Map<ApiProfileSource, string[]>();
		for (const [fact, source] of Object.entries(record?.sources ?? {})) {
			if (!source) continue;
			by.set(source, [...(by.get(source) ?? []), SOURCE_FACTS[fact] ?? fact]);
		}
		return (['nasdaq', 'sec', 'wikidata', 'wikipedia'] as const)
			.filter((s) => by.has(s))
			.map((s) => ({ source: s, name: SOURCE_NAME[s], facts: by.get(s)!.join(', ') }));
	});

	const PARTIAL_NAME: Record<string, string> = {
		'nasdaq/profile': 'Nasdaq',
		sec: 'the SEC',
		wikidata: 'Wikidata',
		wikipedia: 'Wikipedia'
	};
	const missing = $derived((record?.partial ?? []).map((p) => PARTIAL_NAME[p] ?? p));
</script>

<section class="profile" aria-label="Company profile">
	{#if failure && !record && !pending}
		<ErrorPanel
			title="The company profile is unavailable"
			detail={failure.message}
			onretry={() => profile.load(symbol, true)}
		/>
	{:else if pending && !record}
		<div class="head">
			<Skeleton width="48px" height="48px" radius="var(--r-tile)" />
			<div class="titles">
				<Skeleton width="180px" height="16px" />
				<Skeleton width="260px" height="10px" />
			</div>
		</div>
		<div class="summary-loading">
			<Skeleton height="10px" />
			<Skeleton height="10px" />
			<Skeleton width="60%" height="10px" />
		</div>
	{:else if record}
		<div class="head">
			{#if showLogo}
				<span class="plate">
					<img
						src={API.logo(symbol)}
						alt="{name} logo"
						width="28"
						height="28"
						onerror={() => (brokenLogo = symbol)}
					/>
				</span>
			{/if}
			<div class="titles">
				<h2 class="name">{name}</h2>
				{#if identity.length}
					<p class="identity">{identity.join(' · ')}</p>
				{/if}
			</div>
		</div>

		{#if facts}
			<dl class="facts">
				<div class="fact">
					<dt>CEO</dt>
					<dd>
						{#if record.ceo}
							{record.ceo.name}{#if record.ceo.since}<span class="aside">&nbsp;· since {record.ceo.since}</span>{/if}
						{:else}
							{NONE}
						{/if}
					</dd>
				</div>
				{#if record.employees}
					<div class="fact">
						<dt>Employees</dt>
						<dd><span class="count">{num(record.employees.count, 0)}</span><span class="aside">&nbsp;· {record.employees.asOf}</span></dd>
					</div>
				{/if}
				{#if website}
					<div class="fact">
						<dt>Website</dt>
						<dd><a class="target" href={record.website} target="_blank" rel="noopener noreferrer">{website}</a></dd>
					</div>
				{/if}
			</dl>

			{#if excerpt}
				<div class="lead">
					<p class="summary">
						{expanded ? record.summary : excerpt.text}
						{#if excerpt.cut}
							<button
								class="more"
								aria-expanded={expanded}
								onclick={() => (expandedFor = expanded ? undefined : symbol)}>{expanded ? 'Less' : 'More'}</button
							>
						{/if}
					</p>
					{#if record.article}
						<!-- A credit line, read as one: its two links are words in it,
						     and SC 2.5.8 exempts a target whose size is set by the
						     line of text it sits in. (`check:ui` reads only a link with
						     words beside it as inline, and these are joined by a dot.) -->
						<p class="attribution" data-target-exempt>
							<a href={record.article.url} target="_blank" rel="noopener noreferrer" title="“{record.article.title}” on English Wikipedia"
								>From Wikipedia</a
							><span class="dot" aria-hidden="true">·</span><a
								href={LICENCE}
								target="_blank"
								rel="noopener noreferrer license"
								title="Creative Commons Attribution-ShareAlike 4.0">CC BY-SA 4.0</a
							>
						</p>
					{/if}
				</div>
			{/if}
		{:else}
			<p class="none">No company profile for {symbol} — a fund or a listing none of the sources describe.</p>
		{/if}

		{#if sources.length || missing.length}
			<p class="sources">
				{#if sources.length}
					Sources:
					{#each sources as s, i (s.source)}{#if i}<span class="dot" aria-hidden="true">·</span>{/if}{#if s.source === 'wikidata' && record.wikidata}<a
								href="https://www.wikidata.org/wiki/{record.wikidata}"
								target="_blank"
								rel="noopener noreferrer"
								title="{s.name}, CC0: {s.facts}">{s.name}</a
							>{:else if s.source === 'wikipedia' && record.article}<a
								href={record.article.url}
								target="_blank"
								rel="noopener noreferrer"
								title="{s.name}, CC BY-SA 4.0: {s.facts}">{s.name}</a
							>{:else}<span title="{s.name}: {s.facts}">{s.name}</span>{/if}{/each}
				{/if}
				{#if record.logo && showLogo}
					<span class="dot" aria-hidden="true">·</span><a
						href={record.logo.page}
						target="_blank"
						rel="noopener noreferrer"
						title="The logo’s file and licence on Wikimedia Commons">Logo: Wikimedia Commons</a
					>
				{/if}
				{#if missing.length}
					{#if sources.length}<span class="dot" aria-hidden="true">·</span>{/if}<span class="missing"
						>{missing.join(' and ')} did not answer</span
					>
				{/if}
			</p>
		{/if}
	{/if}
</section>

<style>
	/* The card's contents: the card itself — raised, rounded, no outline — is
	   Overview's (#197), which sets this block beside the performance card. */
	.profile {
		padding: 18px 20px;
		display: flex;
		flex-direction: column;
		gap: 16px;
		min-width: 0;
	}

	/* The error panel brings its own margin. */
	.profile:has(> :global(.error)) {
		padding: 0;
	}

	.head {
		display: flex;
		align-items: center;
		gap: 14px;
		min-width: 0;
	}

	.plate {
		flex: none;
		width: 48px;
		height: 48px;
		padding: 9px;
		box-sizing: border-box;
		border: 1px solid var(--ink-line);
		border-radius: var(--r-tile);
		background: var(--logo-plate);
		background-clip: padding-box;
		display: grid;
		place-items: center;
	}

	.plate img {
		width: 100%;
		height: 100%;
		object-fit: contain;
		display: block;
	}

	.titles {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}

	.name {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-profile-name);
		font-weight: 500;
		line-height: 1.1;
		color: var(--ink-body);
		overflow-wrap: anywhere;
	}

	.identity {
		margin: 0;
		font-size: var(--text-row);
		color: var(--ink-secondary);
		line-height: 1.45;
		overflow-wrap: anywhere;
	}


	/* Each fact's label above its value, so the pair reads as one. */
	.facts {
		margin: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 10px 36px;
	}

	.fact {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}

	dt {
		font-family: var(--font-num);
		font-size: var(--text-label);
		color: var(--ink-label);
	}

	dd {
		margin: 0;
		font-size: var(--text-lead);
		color: var(--ink-body);
		overflow-wrap: anywhere;
	}

	.count {
		font-family: var(--font-num);
	}

	.aside {
		color: var(--ink-label);
	}

	a {
		color: var(--accent-text);
		text-decoration: none;
	}

	a:hover {
		text-decoration: underline;
	}

	.summary {
		margin: 0;
		font-size: var(--text-lead);
		line-height: 1.57;
		color: var(--ink-value);
		max-width: 620px;
		overflow-wrap: anywhere;
	}

	.lead {
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-width: 0;
	}

	.attribution {
		margin: 0;
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.attribution a {
		color: var(--ink-secondary);
		text-decoration: underline dotted rgb(var(--ink) / 0.3);
		text-underline-offset: 3px;
	}

	.attribution a:hover {
		color: var(--ink-body);
	}

	.more {
		font-size: var(--text-small);
		color: var(--accent-text);
		padding: 0 2px;
	}

	.more:hover {
		text-decoration: underline;
	}

	.summary-loading {
		display: flex;
		flex-direction: column;
		gap: 6px;
		max-width: 620px;
	}

	.none {
		margin: 0;
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}

	.sources {
		margin: 0;
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.sources a {
		color: var(--ink-secondary);
		text-decoration: underline dotted rgb(var(--ink) / 0.3);
		text-underline-offset: 3px;
	}

	.sources a:hover {
		color: var(--ink-body);
	}

	/* The credit and the Sources line read as one block, as on the board. */
	.lead:has(.attribution) + .sources {
		margin-top: -14px;
	}

	.dot {
		margin: 0 0.4em;
	}

	.missing {
		color: var(--ink-tertiary);
	}
</style>
