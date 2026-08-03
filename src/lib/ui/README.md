# `src/lib/ui/`

Design-system primitives. **Nothing here knows anything about markets.**

A `Chip` doesn't know what a sector is; a `Field` doesn't know what an email is.
They take props and render. That's the line between this folder and the feature
folders — when a component needs product knowledge, it belongs with its feature.

## Components

| File | Notes |
| --- | --- |
| `Logo.svelte` | The mark: a circle cut by one rule, drawn in CSS. Stroke is 7.5% of the diameter. |
| `Chip.svelte` | Filter chip. Active = accent tint + accent text. |
| `SignalPill.svelte` | BULLISH / BEARISH / NEUTRAL outline pill. |
| `Field.svelte` | 42px labelled input with optional action and hint snippets. |
| `ViewHeader.svelte` | Accent eyebrow over one Newsreader sentence, on the header wash. |
| `Skeleton.svelte` | Loading placeholder — 1.4s shimmer, 1.6s pulse for bars. |
| `ErrorPanel.svelte` | Panel-scoped failure with a Try again action. |

## Two are currently unused

`Skeleton.svelte` and `ErrorPanel.svelte` are built to spec and wired to
nothing, because the mock data is synchronous and cannot fail. They exist ready
for the moment the data layer becomes async. This is deliberate, not an
oversight — see the repo README's status section.

`ErrorPanel` is a component rather than a route-level `+error.svelte` on
purpose: the design requires errors scoped to the panel that failed, with the
rest of the terminal still working. A route boundary would take down the whole
view.

## Two patterns worth copying

**Colour separated from meaning.** `Logo` takes `color` and `wordmarkColor`
separately, because the design pairs a cyan mark with an ink wordmark. Collapsing
them into one prop was a real bug caught by comparing against the reference.

**CSS owns responsive sizing.** `Field` and `ViewHeader` don't take size props
that media queries would then have to fight with `!important`. Where a value
changes across breakpoints, CSS owns it outright. Where a caller genuinely needs
to vary something that also has breakpoints, use a `data-` attribute and match
its specificity — `StatGrid` in the drawer does exactly that.
