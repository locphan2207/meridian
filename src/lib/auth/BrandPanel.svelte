<script lang="ts">
	import type { ApiSignalRead } from '$lib/data/api';
	import { provider } from '$lib/data/provider';
	import { CHECK_COUNT, CHECK_NAMES, groupRuns } from '$lib/domain/checkNames';
	import { mapSentence } from '$lib/domain/heat';
	import { CARD, cellBox, gapAfter, placeOf } from '$lib/domain/meterCell';
	import { readingTime } from '$lib/domain/priceStamp';
	import { tape } from '$lib/state/tape.svelte';
	import Logo from '$lib/ui/Logo.svelte';
	import SignalAura from '$lib/ui/SignalAura.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/*
	 * The sign-in screen's left panel: the product working, not described (#207).
	 *
	 * It said "a terminal that tells you what it thinks" over three stats and
	 * showed nothing the terminal thinks. Now it shows two things it is saying
	 * right now — the market map's sentence over the S&P 500, and one name's
	 * Signal Read — each with the time it was read.
	 *
	 * ## Nothing here stands between a person and the form
	 *
	 * Every figure is a read that may fail, and none of them is why anyone came
	 * to this screen. So a card that is waiting is a skeleton, and a card whose
	 * read failed is not drawn at all: no error panel, no retry, no stand-in.
	 * The panel closes up around what is left — at worst the lockup, the
	 * headline and the one count no feed decides, the checks. The form beside
	 * it knows nothing about any of this.
	 *
	 * ## Three reads, once
	 *
	 * The tape (`tape.load()` — the shell's own one-shot, TTL-gated read, never
	 * `start()`, which polls), then the read of the tape's heaviest name, and
	 * one page of the screener for its count. Nothing polls while the form is
	 * up: the time on each card says how old it is instead. All three are the
	 * server's cached compositions, so a busy sign-in page adds no upstream
	 * load, and the tape this warms is the one the shell would read first after
	 * signing in.
	 *
	 * ## The name is chosen by rule
	 *
	 * The largest index weight in the same tape, not a name typed here, so it is
	 * the one a reader would pick from the map. Its sentence is the terminal's
	 * character for character: `/api/read` carries `readFor`'s own sentence
	 * (`server/read.ts`), and this draws its parts without rewording one.
	 *
	 * Nothing here reads the session, the account or a credential.
	 */

	let read = $state<ApiSignalRead | undefined>(undefined);
	/** The read for `asked` has come back, whatever it said. */
	let readSettled = $state(false);
	let listings = $state<number | undefined>(undefined);
	let listingsSettled = $state(false);

	/* Kicks off the tape and the count. `load` is idempotent, so a rerun costs nothing. */
	$effect(() => {
		tape.load();
		const ctl = new AbortController();
		const screen = provider.screen;
		if (!screen) {
			listingsSettled = true;
			return;
		}
		screen('', ctl.signal)
			.then((page) => {
				// No listing searched is a roster that could not be read, not a market of none.
				listings = page.total > 0 ? page.total : undefined;
			})
			.catch(() => (listings = undefined))
			.finally(() => {
				if (!ctl.signal.aborted) listingsSettled = true;
			});
		return () => ctl.abort();
	});

	const overview = $derived(tape.overview);

	/** Every member of the map, across its sectors. */
	const members = $derived(overview?.sectors.flatMap((s) => s.names) ?? []);

	/*
	 * The tape is drawable when the map has members and either a sector's
	 * move to rank or most of them unpriced — the two cases `mapSentence`
	 * words. A tape whose map failed (`mapError`, no members) is not drawn.
	 */
	const tapeDrawable = $derived(
		!!overview &&
			!overview.mapError &&
			members.length > 0 &&
			(overview.unpriced > members.length / 2 || overview.sectors.some((s) => s.pct !== undefined))
	);
	const tapePending = $derived(!overview && !tape.settled);

	const leader = $derived(
		tapeDrawable
			? members.reduce((top, m) => (m.weight > top.weight ? m : top), members[0]).symbol
			: undefined
	);

	/* The leader's read, once. A plain variable, not state: what was asked is control flow. */
	let asked = '';
	$effect(() => {
		const symbol = leader;
		const ask = provider.signalRead;
		if (!symbol || symbol === asked) return;
		asked = symbol;
		readSettled = false;
		if (!ask) {
			readSettled = true;
			return;
		}
		ask(symbol)
			.then((r) => (read = r ?? undefined))
			.catch(() => (read = undefined))
			.finally(() => (readSettled = true));
	});

	/*
	 * A read with no check answered says "nothing to read yet", which is true
	 * and is not a read; during an outage that is what most of a read is. It
	 * is left out, like a failed one.
	 */
	const readDrawable = $derived(
		!!read?.parts && read.parts.length > 0 && read.bullish + read.bearish + read.neutral > 0
	);
	const readPending = $derived(tapePending || (!!leader && !readSettled));

	const breadth = $derived(
		overview ? { up: overview.advancing, down: overview.declining } : { up: 0, down: 0 }
	);

	/*
	 * The meter's groups (#199) come from the check table, whose order is the
	 * meter's; a meter of another length is drawn ungrouped rather than grouped
	 * wrongly.
	 */
	const runs = $derived(
		read && read.meter.length === CHECK_COUNT
			? groupRuns(Object.keys(CHECK_NAMES).map((name) => ({ name })))
			: [read?.meter.length ?? 0]
	);
	const cells = $derived(
		(read?.meter ?? []).map((verdict, i) => {
			const place = placeOf(verdict);
			const box = cellBox(place, CARD);
			return { place, top: box.top, height: box.height, before: i ? gapAfter(CARD, runs, i - 1) : 0 };
		})
	);

	/* The tally in the band's words and order; "no data" only when some check had none. */
	const tally = $derived(
		read
			? [
					...(read.bullish + read.bearish + read.neutral
						? [
								{ n: read.bullish, k: 'bullish', tone: read.bullish ? 'bull' : '' },
								{ n: read.bearish, k: 'bearish', tone: read.bearish ? 'bear' : '' },
								{ n: read.neutral, k: 'neutral', tone: 'ink' }
							]
						: []),
					...(read.absent ? [{ n: read.absent, k: 'no data', tone: 'ink' }] : [])
				]
			: []
	);
	const tallyLabel = $derived(
		read ? `${read.symbol}: ${tally.map((t) => `${t.n} ${t.k}`).join(', ')}` : ''
	);

	const when = (at: number) => readingTime(at, Date.now(), { seconds: false });

	/* The figures under the cards, each a count read rather than typed. */
	const mapNames = $derived(tapeDrawable ? members.length : undefined);

	const anyCard = $derived(tapePending || tapeDrawable || readPending || readDrawable);
</script>

<section class="brand" aria-label="What Meridian is saying right now">
	<SignalAura mood="neutral" />
	<svg class="orbit" aria-hidden="true" width="560" height="560" viewBox="0 0 560 560" fill="none">
		<circle cx="280" cy="280" r="279" />
		<path d="M0 280h560" />
	</svg>

	<a class="logo target" href="/terminal">
		<Logo size={24} wordmarkSize={17} />
	</a>

	<div class="editorial">
		<div class="pitch">
			<h1>A terminal that tells you what it thinks</h1>
			<p>
				Every name read on its checks into one sentence, and a map of the whole tape.{#if anyCard}{' '}This
					is what it is saying right now.{/if}
			</p>
		</div>

		{#if anyCard}
			<div class="cards">
			{#if tapePending}
				<div class="card" aria-hidden="true">
					<Skeleton width="60%" height="11px" />
					<Skeleton height="20px" />
					<Skeleton width="80%" height="20px" />
					<Skeleton height="8px" />
				</div>
			{:else if tapeDrawable && overview}
				<a class="card card-link" href="/map">
					<div class="eyebrow">
						<span class="what">Market map · S&amp;P 500</span>
						<span class="when">{when(overview.at)}</span>
					</div>
					<p class="sentence">{mapSentence(overview)}</p>
					{#if breadth.up + breadth.down > 0}
						<div class="foot">
							<div
								class="breadth"
								role="img"
								aria-label="{breadth.up.toLocaleString('en-US')} names up, {breadth.down.toLocaleString('en-US')} down"
							>
								{#if breadth.up}<span class="up" style:flex-grow={breadth.up}></span>{/if}
								{#if breadth.down}<span class="down" style:flex-grow={breadth.down}></span>{/if}
							</div>
							<div class="counts">
								<span><span class="n" data-tone="up">{breadth.up.toLocaleString('en-US')}</span> up</span>
								<span><span class="n" data-tone="down">{breadth.down.toLocaleString('en-US')}</span> down</span>
							</div>
						</div>
					{/if}
				</a>
			{/if}

			{#if readPending}
				<div class="card" aria-hidden="true">
					<Skeleton width="50%" height="11px" />
					<Skeleton height="20px" />
					<Skeleton width="70%" height="20px" />
					<Skeleton height="36px" />
				</div>
			{:else if readDrawable && read?.parts}
				<a class="card card-link" href="/terminal/{encodeURIComponent(read.symbol)}">
					<div class="eyebrow">
						<span class="what">Signal Read · {read.symbol}</span>
						<span class="when">{when(read.at)}</span>
					</div>
					<p class="sentence">{#each read.parts as part, i (i)}{#if part.kind === 'stance'}<em class="stance" data-tone={part.tone}>{part.text}</em>{:else if part.kind === 'basis'}<span class="basis">{part.text}</span>{:else}{part.text}{/if}{/each}</p>
					<div class="foot">
						<div class="meter" role="img" aria-label={tallyLabel} style:height="{CARD.height}px">
							<span class="line" style:top="{CARD.height / 2 - 0.5}px"></span>
							{#each cells as c, i (i)}
								<span class="slot" style:margin-left="{c.before}px">
									<span class="cell" data-place={c.place} style:top="{c.top}px" style:height="{c.height}px"></span>
								</span>
							{/each}
						</div>
						<div class="counts tally">
							{#each tally as t (t.k)}
								<span><span class="n" data-tone={t.tone}>{t.n}</span> {t.k}</span>
							{/each}
						</div>
					</div>
				</a>
			{/if}
			</div>
		{/if}
	</div>

	<dl class="proof">
		{#if listings !== undefined}
			<div class="stat">
				<dt>{listings.toLocaleString('en-US')}</dt>
				<dd>US common stocks, every one searchable</dd>
			</div>
		{:else if !listingsSettled}
			<div class="stat" aria-hidden="true">
				<Skeleton width="72px" height="26px" />
				<Skeleton width="160px" height="12px" />
			</div>
		{/if}
		<div class="stat">
			<dt>{CHECK_COUNT}</dt>
			<dd>checks behind each sentence</dd>
		</div>
		{#if mapNames !== undefined}
			<div class="stat">
				<dt>{mapNames.toLocaleString('en-US')}</dt>
				<dd>S&amp;P 500 names on one map</dd>
			</div>
		{:else if tapePending}
			<div class="stat" aria-hidden="true">
				<Skeleton width="56px" height="26px" />
				<Skeleton width="140px" height="12px" />
			</div>
		{/if}
	</dl>
</section>

<style>
	.brand {
		position: relative;
		isolation: isolate;
		overflow: clip;
		display: flex;
		flex-direction: column;
		padding: 40px 48px 36px;
		background: var(--panel);
		min-width: 0;
	}

	/* Subtle blueprint corner registration ticks (#496, matching `.chart-island::after`
	   in `terminal/[[symbol]]/+page.svelte`): 8px × 1px L-shaped hairlines at the
	   four corners of the desktop editorial pane. Purely decorative and pointer-transparent. */
	@media (min-width: 1024px) {
		.brand::after {
			content: '';
			position: absolute;
			inset: 0;
			pointer-events: none;
			z-index: 1;
			--tick: rgb(var(--accent-rgb) / 0.35);
			background:
				linear-gradient(var(--tick), var(--tick)) 0 0 / 8px 1px no-repeat,
				linear-gradient(var(--tick), var(--tick)) 0 0 / 1px 8px no-repeat,
				linear-gradient(var(--tick), var(--tick)) 100% 0 / 8px 1px no-repeat,
				linear-gradient(var(--tick), var(--tick)) 100% 0 / 1px 8px no-repeat,
				linear-gradient(var(--tick), var(--tick)) 0 100% / 8px 1px no-repeat,
				linear-gradient(var(--tick), var(--tick)) 0 100% / 1px 8px no-repeat,
				linear-gradient(var(--tick), var(--tick)) 100% 100% / 8px 1px no-repeat,
				linear-gradient(var(--tick), var(--tick)) 100% 100% / 1px 8px no-repeat;
		}
	}

	/* The mark's circle and meridian, at the panel's corner. Decoration. */
	.orbit {
		position: absolute;
		right: -150px;
		top: -190px;
		pointer-events: none;
	}

	.orbit circle,
	.orbit path {
		stroke: var(--ink-line);
	}

	.logo {
		position: relative;
		z-index: 1;
		align-self: flex-start;
		display: inline-flex;
		align-items: center;
		color: inherit;
		text-decoration: none;
		border-radius: var(--r-chip);
		transition: opacity var(--dur-hover) var(--ease);
	}

	.logo:hover {
		opacity: 0.82;
	}

	.editorial {
		position: relative;
		z-index: 1;
		margin: auto 0;
		padding: 36px 0;
		display: flex;
		flex-direction: column;
	}

	.pitch {
		position: relative;
		max-width: 640px;
	}

	h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-auth-headline);
		font-weight: 400;
		line-height: 1.075;
		letter-spacing: -0.015em;
		text-wrap: balance;
	}

	.pitch p {
		margin: 18px 0 0;
		max-width: 520px;
		font-size: var(--text-body);
		line-height: 1.55;
		color: var(--ink-secondary);
		text-wrap: pretty;
	}

	.cards {
		position: relative;
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		margin-top: 32px;
	}

	.card {
		flex: 1 1 300px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 18px 20px;
		border-radius: var(--r-tile);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--seam);
	}

	.card-link {
		color: inherit;
		text-decoration: none;
		transition:
			background var(--dur-hover) var(--ease),
			box-shadow var(--dur-hover) var(--ease);
	}

	.card-link:hover {
		background: var(--surface-hover);
		box-shadow: inset 0 0 0 1px var(--ink-line-strong);
	}

	.card-link:hover .what {
		color: var(--accent-text);
	}

	.card-link:hover .cell[data-place='hollow'] {
		background: var(--surface-hover);
	}

	.eyebrow {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		font-family: var(--font-num);
		font-size: var(--text-label);
	}

	.what {
		color: var(--ink-label);
		transition: color var(--dur-hover) var(--ease);
	}

	.when {
		color: var(--ink-label);
		white-space: nowrap;
	}

	.sentence {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-read-narrow);
		line-height: 1.32;
		text-wrap: pretty;
	}

	/* The stance as the band sets it (`TheRead.svelte`): italic, in its side's text tone. */
	.stance {
		font-style: italic;
	}

	.stance[data-tone='bull'] {
		color: var(--verdict-bull-text);
	}

	.stance[data-tone='bear'] {
		color: var(--verdict-bear-text);
	}

	.basis {
		color: var(--ink-label);
	}

	.foot {
		margin-top: auto;
		padding-top: 6px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.breadth {
		display: flex;
		gap: 2px;
		height: 8px;
	}

	.breadth span {
		flex: 0 1 0;
		border-radius: var(--r-bar);
	}

	.breadth .up {
		background: var(--up);
	}

	.breadth .down {
		background: var(--down);
	}

	.counts {
		display: flex;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 2px 12px;
		font-size: var(--text-small);
		color: var(--ink-secondary);
	}

	.counts.tally {
		justify-content: flex-start;
	}

	.n {
		font-family: var(--font-num);
	}

	.n[data-tone='up'] {
		color: var(--up-text);
	}

	.n[data-tone='down'] {
		color: var(--down-text);
	}

	/* The tally's counts, in the verdict pair as the band's are; the breadth
	   line's up and down above are price, and keep its colours. */
	.n[data-tone='bull'] {
		color: var(--verdict-bull-text);
	}

	.n[data-tone='bear'] {
		color: var(--verdict-bear-text);
	}

	.n[data-tone='ink'] {
		color: var(--ink-body);
	}

	/* The meter, from `CARD` in `domain/meterCell.ts`: the band's four places at two-thirds. */
	.meter {
		position: relative;
		display: flex;
	}

	.line {
		position: absolute;
		left: 0;
		right: 0;
		height: 1px;
		background: var(--meter-line);
	}

	.slot {
		position: relative;
		flex: 1 1 0;
	}

	.cell {
		position: absolute;
		left: 0;
		right: 0;
		border-radius: var(--r-bar);
		background: var(--verdict-neutral);
	}

	.cell[data-place='above'] {
		background: var(--verdict-bull-strong);
	}

	.cell[data-place='below'] {
		background: var(--verdict-bear-strong);
	}

	.cell[data-place='hollow'] {
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--verdict-absent);
	}

	.proof {
		position: relative;
		z-index: 1;
		margin: 0;
		padding-top: 24px;
		border-top: 1px solid var(--seam);
		display: flex;
		flex-wrap: wrap;
		gap: 16px 48px;
	}

	.stat {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	dt {
		font-family: var(--font-num);
		font-size: var(--text-symbol);
		line-height: 1.1;
	}

	dd {
		margin: 0;
		font-size: var(--text-row);
		color: var(--ink-secondary);
	}

	@media (max-width: 1023px) {
		.brand {
			padding: 32px 24px;
		}

		/*
		 * The circle is the desk's alone. Stacked, its meridian runs through
		 * the headline at 390, and at 820 it hangs past the panel's edge, which
		 * the tablet suite reads as clipped content.
		 */
		.orbit {
			display: none;
		}

		.editorial {
			margin: 32px 0 0;
			padding: 0;
		}

		.proof {
			margin-top: 32px;
		}
	}

	@media (max-width: 767px) {
		.brand {
			padding: 28px var(--phone-gutter) 32px;
		}

		.editorial {
			margin-top: 24px;
		}

		.cards {
			margin-top: 24px;
		}

		.card {
			padding: 16px;
		}

		.proof {
			margin-top: 24px;
			padding-top: 20px;
			gap: 16px 32px;
		}
	}
</style>
