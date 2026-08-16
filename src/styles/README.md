# `src/styles/`

The two stylesheets loaded once, at the root layout, before anything renders.

## Files

- **`tokens.css`** — every colour, type size, radius, spacing and duration in
  the product, as CSS custom properties on `:root`. Originally transcribed from
  the design bundle; it is now the source of truth in its own right, and
  `npm run design:snapshot` reports back what these resolve to at runtime.
- **`global.css`** — `@import`s the tokens, then a minimal reset: box-sizing,
  body defaults, button/input normalisation, the focus ring, and the shared
  `.section-label` utility.

Both are imported by `src/routes/+layout.svelte`, alongside the two self-hosted
Google fonts.

## Why tokens are a stylesheet, not a TS module

Components read them with `var(--accent)` straight from their scoped `<style>`
blocks — no import, no runtime, and they cascade into the media queries that
handle the responsive breakpoints. A TS constants file would have to be threaded
through every component as inline styles.

## Reading the ink scale

Ink is one colour at varying alpha. Raw channels are exposed so a component can
mix an arbitrary step:

```css
color: rgb(var(--ink) / 0.37);
```

…but the named steps cover everything the design actually uses, and you should
prefer them — `--ink-body`, `--ink-secondary`, `--ink-tertiary`, `--ink-label`,
`--ink-caption`, then the border and rule steps. Same pattern for the accent:
`--accent-rgb` for arbitrary mixes, `--accent-hover` / `--accent-selected` /
`--accent-chip` / `--accent-segment` for the tints the design specifies.

## Two rules worth knowing

- **Never use the accent for price direction.** `--up` and `--down` are
  semantic and reserved; cyan is chrome. The design is explicit about this.
- **`font-variant-numeric: tabular-nums` is set globally** on `body`, not
  per-component. Prices must not jitter as digits change, and opting in at 200
  call sites would eventually miss one.
