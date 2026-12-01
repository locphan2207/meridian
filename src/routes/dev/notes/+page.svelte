<script lang="ts">
	/*
	 * Every shared note component in every state (#315), on fixed fixtures.
	 * Dev only (`+page.ts`), linked from nowhere, outside the app's frame so
	 * nothing else on the page reads an upstream. Each state is a `section`
	 * with a `data-state` the checks and the screenshots address.
	 */
	import NoteText from '$lib/notes/NoteText.svelte';
	import TagButtons from '$lib/notes/TagButtons.svelte';
	import NoteEditor from '$lib/notes/NoteEditor.svelte';
	import DeleteConfirm from '$lib/notes/DeleteConfirm.svelte';
	import NoteMeta from '$lib/notes/NoteMeta.svelte';

	const HEADLINE = 355.58;
	const DAY = 86_400_000;
	const written = Date.UTC(2026, 10, 30, 21, 41);

	const full = { price: 341, basis: 'close' as const, meridian: 'tilt bearish', about: '2026-11-19', writtenAt: written };
	const partial = { price: 327.4, basis: 'post' as const, about: '2026-11-30', writtenAt: written };
	const noPrice = { meridian: 'lean bullish', about: '2026-11-30', writtenAt: written };
	const loss = { price: 371.12, basis: 'live' as const, about: '2026-11-20', writtenAt: written - 10 * DAY };

	let tags = $state(['Trimming if it loses 340.', 'Trimming if it loses 340. #bullish', 'Trimming if it loses 340. #neutral', 'Trimming if it loses 340. #bearish']);
	let focusTags = $state('Watching the 200-day. #neutral');

	let live = $state('');
	let saved = $state<string[]>([]);
	let cancelled = $state(0);
	let typing = $state('Bounced off the 20-day #bullish and held it into the close.');
	let suggesting = $state('Bounced off the 20-day #bu');
	let pending = $state('Guidance light, services margin held. #bullish');
	let failed = $state('Guidance light, services margin held. #bullish');
	let editing = $state(
		'Holding through the March print. Out on a close under the 200-day, or if services growth drops below 10%. #bullish'
	);

	let confirmOpen = $state(true);
	let confirmLog = $state('');
</script>

<svelte:head><title>Notes components · dev</title></svelte:head>

<main class="page">
	<h1>Notes components <span>#315 · dev only</span></h1>

	<section data-state="text">
		<h2>NoteText</h2>
		<div class="card">
			<p class="row" data-case="two-tags"><span class="k">two tags</span><NoteText text="Was #bearish into the print; now #bullish on the guide." /></p>
			<p class="row" data-case="case"><span class="k">case</span><NoteText text="Fading the gap. #BEARISH" /></p>
			<p class="row" data-case="neutral"><span class="k">neutral</span><NoteText text="#Neutral until the 10-Q lands." /></p>
			<p class="row" data-case="none"><span class="k">no tag</span><NoteText text="No view yet. Waiting on the March print." /></p>
			<p class="row" data-case="highlight"><span class="k">highlight “margin”</span><NoteText text="Margin held; services margins up 2pts. #bullish" highlight="margin" /></p>
			<p class="row" data-case="multiline"><span class="k">lines</span><NoteText text={'Out on a close under 340.\nAdd under 320. #bullish'} /></p>
		</div>
	</section>

	<section data-state="buttons">
		<h2>TagButtons</h2>
		<div class="card">
			{#each ['none', 'bullish', 'neutral', 'bearish'] as name, i (name)}
				<div class="row" data-case={name}>
					<span class="k">{name === 'none' ? 'none selected' : `${name} selected`}</span>
					<TagButtons text={tags[i]} onchange={(e) => (tags[i] = e.text)} />
					<span class="out"><NoteText text={tags[i]} /></span>
				</div>
			{/each}
			<div class="row" data-case="focus">
				<span class="k">focus</span>
				<TagButtons text={focusTags} label="Sentiment, focused" onchange={(e) => (focusTags = e.text)} />
				<span class="out"><NoteText text={focusTags} /></span>
			</div>
		</div>
	</section>

	<section data-state="editor">
		<h2>NoteEditor</h2>
		<div class="grid">
			<div class="card" data-case="empty">
				<span class="k">empty · live</span>
				<NoteEditor
					bind:text={live}
					label="Note on AAPL"
					placeholder="What do you think about AAPL, and what would change your mind?"
					context="Saves with 355.58 · Nov 28 close / Meridian now: lean bullish"
					onsave={() => {
						saved = [...saved, live];
						live = '';
					}}
					oncancel={() => (cancelled += 1)}
				/>
				<p class="log" data-log>saved {saved.length} · cancelled {cancelled}{saved.length ? ` · last: ${saved.at(-1)}` : ''}</p>
			</div>
			<div class="card" data-case="typing">
				<span class="k">typing</span>
				<NoteEditor bind:text={typing} label="Note on AAPL, typing" context="Saves with 355.58 · Nov 28 close" onsave={() => {}} />
			</div>
			<div class="card" data-case="suggest">
				<span class="k">TagSuggest · open</span>
				<NoteEditor bind:text={suggesting} label="Note on AAPL, suggesting" onsave={() => {}} oncancel={() => {}} autofocus />
				<div class="spacer"></div>
			</div>
			<div class="card" data-case="pending">
				<span class="k">pending</span>
				<NoteEditor bind:text={pending} label="Note on AAPL, saving" context="Saves with 355.58 · Nov 28 close" pending onsave={() => {}} oncancel={() => {}} />
			</div>
			<div class="card" data-case="failed">
				<span class="k">failed</span>
				<NoteEditor bind:text={failed} label="Note on AAPL, failed" context="Saves with 355.58 · Nov 28 close" failed onsave={() => {}} oncancel={() => {}} />
			</div>
			<div class="card" data-case="edit">
				<span class="k">edit mode</span>
				<NoteEditor bind:text={editing} label="Edit note" onsave={() => {}} oncancel={() => {}}>
					{#snippet kept()}<NoteMeta note={full} kept />{/snippet}
				</NoteEditor>
			</div>
		</div>
	</section>

	<section data-state="confirm">
		<h2>DeleteConfirm</h2>
		<div class="grid">
			<div class="card" data-case="rest">
				<span class="k">at rest · live</span>
				<!-- The note under a delete question dims (design §6): not the text being read. -->
				<p class="dim" data-contrast-exempt><NoteText text="Holding through the March print. Out on a close under the 200-day. #bullish" /></p>
				{#if confirmOpen}
					<DeleteConfirm
						onkeep={() => {
							confirmOpen = false;
							confirmLog = 'kept';
						}}
						ondelete={() => {
							confirmOpen = false;
							confirmLog = 'deleted';
						}}
					/>
				{:else}
					<button type="button" class="again" onclick={() => (confirmOpen = true)}>Ask again</button>
				{/if}
				<p class="log" data-log>{confirmLog}</p>
			</div>
			<div class="card" data-case="failed">
				<span class="k">failed</span>
				<p class="dim" data-contrast-exempt><NoteText text="Holding through the March print. #bullish" /></p>
				<DeleteConfirm failed onkeep={() => {}} ondelete={() => {}} />
			</div>
		</div>
	</section>

	<section data-state="meta">
		<h2>NoteMeta</h2>
		<div class="card">
			<div class="row" data-case="full"><span class="k">full</span><NoteMeta note={full} headline={HEADLINE} /></div>
			<div class="row" data-case="loss"><span class="k">a loss</span><NoteMeta note={loss} headline={HEADLINE} /></div>
			<div class="row" data-case="partial"><span class="k">partial</span><NoteMeta note={partial} headline={HEADLINE} /></div>
			<div class="row" data-case="no-headline"><span class="k">no headline</span><NoteMeta note={full} /></div>
			<div class="row" data-case="no-price"><span class="k">no price</span><NoteMeta note={noPrice} headline={HEADLINE} /></div>
		</div>
	</section>
</main>

<style>
	.page {
		height: 100%;
		overflow-y: auto;
		padding: 24px 16px 96px;
		display: grid;
		align-content: start;
		gap: 28px;
		max-width: 1100px;
		margin: 0 auto;
	}

	h1 {
		margin: 0;
		font-family: var(--font-display);
		font-weight: 400;
		font-size: var(--text-page-title);
	}

	h1 span,
	h2,
	.k {
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
		font-weight: 400;
	}

	section {
		display: grid;
		gap: 10px;
	}

	h2 {
		margin: 0;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr));
		gap: 8px;
		align-items: start;
	}

	.card {
		display: grid;
		gap: 12px;
		padding: 16px;
		border-radius: var(--r-frame);
		background: var(--panel);
		box-shadow: var(--island-ring);
		min-width: 0;
	}

	.row {
		display: grid;
		grid-template-columns: 150px minmax(0, 1fr);
		gap: 6px 14px;
		align-items: center;
		margin: 0;
		font-size: var(--text-body);
		line-height: 1.55;
	}

	.row .out {
		grid-column: 2;
		font-size: var(--text-ui);
		color: var(--ink-secondary);
	}

	.dim {
		margin: 0;
		font-size: var(--text-body);
		opacity: 0.55;
	}

	.log {
		margin: 0;
		font-family: var(--font-num);
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.spacer {
		height: 72px;
	}

	.again {
		justify-self: start;
		min-height: var(--target);
		color: var(--accent-text);
	}

	@media (max-width: 600px) {
		.row {
			grid-template-columns: minmax(0, 1fr);
		}

		.row .out {
			grid-column: 1;
		}
	}
</style>
