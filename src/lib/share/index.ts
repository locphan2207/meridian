/**
 * Share cards (#268): a page's figures as a 1600 × 900 image for X, and its
 * link. Three cards are planned — the company from the terminal (#269), the
 * Earnings tab's income flow (#270) and the map (#271) — and every one goes
 * through the pieces here, so each card is only its own drawing.
 *
 * `lib/share/` sits below `routes/` and above `lib/ui/`, beside the feature
 * folders. A feature component does not import it: the route composes a card
 * and hands it to the feature's slot (the terminal's Signal Read takes an
 * `action` snippet), so `lib/terminal/` and `lib/share/` stay unaware of each
 * other.
 *
 * ## Using it
 *
 * ```svelte
 * <ShareButton title="Share AAPL" link={terminalUrl('AAPL')} ready={!pending} bind:open>
 *   {#snippet card()}<CompanyCard … />{/snippet}
 * </ShareButton>
 * ```
 *
 * - `ShareButton` — the "Share" button and, while open, the panel under it.
 *   `title` names the dialog; `link` is what Copy link copies; `ready` holds
 *   Copy image until the card's reads are in; `open` is bindable, for a page
 *   that must load something only the card draws (the terminal loads `5Y`
 *   for the card's 200-day line). The card snippet is mounted only while the
 *   panel is open.
 * - `SharePanel` — the preview, Copy image, Copy link and the size line. The
 *   same for every card; `ShareButton` renders it.
 * - `cardPng(svg)` (`raster.ts`) — any card element to a 1600 × 900 PNG.
 * - `copyImage(png)`, `copyText(text)`, `canCopyImages()` (`clipboard.ts`).
 * - `faces`, `loadFaces()`, `textWidth()`, `token()` (`text.svelte.ts`) —
 *   for a card that must measure its words before placing them.
 * - `MapCard` — the map's card (#271), composed by the map's route.
 * - `SignalsCard` — the Signals tab's card (#294), composed by the terminal
 *   page into the drawer's slot beside the tab's caption.
 *
 * ## The shared pieces (#290, #291)
 *
 * Drawn inside a card's own `<svg>`, in its 1600 × 900 units, each at or
 * over the 28px floor (`CARD_TYPE_MIN` in `domain/shareCard.ts`, with the
 * ramp `CARD_TYPE` and the frame `CARD_FRAME`):
 *
 * - `CardFooter` — `{ url, stamp?, source? }`: the mark, MERIDIAN and the
 *   link on the left; the stamp and source on the right. Every card's foot.
 * - `CardHeader` — `{ symbol, logo?, line, price, move, tone }`: the logo's
 *   plate, the ticker at 74px and a 32px line; the price at 78px and its
 *   move. `identityLine` and `moveLine` make the two lines.
 * - `StanceScale` — `{ step, stance, x, y }`: the terminal's seven-step
 *   line at card size, nothing without a step. `stanceLine(read)` is the
 *   "Signals *lean bullish*" line above it.
 * - `CardMeter` — `{ meter, x, y, width, scale? }`: the conviction meter at
 *   the `SHARE` scale (`meterCell.ts`) or a card's own (`SHARE_SIGNALS`,
 *   `SHARE_COMPANY`), no check names under it.
 *
 * ## What a card must be
 *
 * One `<svg data-share-card viewBox="0 0 1600 900" role="img" aria-label=…>`
 * at the root of the snippet, with no width or height of its own (the panel
 * sizes it; `cardPng` gives the copy 1600 × 900).
 *
 * - **Paint with the app's tokens**, by class or `style` — `fill:
 *   var(--up)`, the global `.mean-line` — never a hex. `cardPng` resolves
 *   every element's computed fill, stroke, opacity and type onto the copy,
 *   so the PNG is the theme as the page resolved it at the moment of copying.
 *   Only those properties are carried (`PROPS` in `raster.ts`); position and
 *   size go in attributes.
 * - **No text under 28px** (`CARD_TYPE_MIN`): X shows the card a quarter
 *   size in a phone's feed. `check:ui`'s `shareCards` suite measures it;
 *   a new card is one entry in its `SHARE_CARDS`.
 * - **Text is SVG `<text>`** in `--font-display`, `--font-ui` or
 *   `--font-num`; the Latin subsets of those three faces are embedded
 *   (`fonts.ts`). SVG text does not wrap: measure with `textWidth` once
 *   `faces.ready`, and set lines with `wrapRuns` (`domain/shareCard.ts`).
 *   Measure to break lines and to leave room, never to put one run of text
 *   after another: text that follows text is a `<tspan>` in the same
 *   `<text>`, so the renderer spaces it. The image's renderer need not set a
 *   face at the page's measured widths (iOS Safari did not), and a run placed
 *   at a measured x then lands on the one before it.
 * - **Images** (`<image href>`) are fetched and embedded when copied; wrap a
 *   plate in an element with `data-image-frame` and it is left out with an
 *   image that will not load.
 * - **No `<foreignObject>`** — Safari taints the canvas — and no motion.
 * - Every figure is one the app already shows, from the function that shows
 *   it; absent is an em dash. Carry the date, the source and the link.
 */
export { default as ShareButton } from './ShareButton.svelte';
export { default as SharePanel } from './SharePanel.svelte';
export { default as MapCard } from './MapCard.svelte';
export { default as SignalsCard } from './SignalsCard.svelte';
export { default as CardFooter } from './CardFooter.svelte';
export { default as CardHeader } from './CardHeader.svelte';
export { default as CardMeter } from './CardMeter.svelte';
export { default as StanceScale } from './StanceScale.svelte';
export { CARD_HEIGHT, CARD_WIDTH, cardPng } from './raster';
export { canCopyImages, copyImage, copyText, type CopyOutcome } from './clipboard';
export { faces, loadFaces, textWidth, token, type TextFont } from './text.svelte';
