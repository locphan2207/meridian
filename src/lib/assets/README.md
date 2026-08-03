# `src/lib/assets/`

Static files imported through the bundler rather than served raw.

- **`favicon.svg`** — imported by `src/routes/+layout.svelte` and set as the
  icon in `<svelte:head>`.

## Why here and not `static/`

Anything in `static/` is copied to the build output untouched and referenced by
absolute URL. Importing an asset instead lets Vite fingerprint the filename for
cache-busting and inline it if it's small enough. Use `static/` only for files
that need a stable, predictable URL — `robots.txt`, for instance.

The product has no other image assets by design. The logo mark is drawn in CSS
(a circle with an inset box-shadow plus a positioned bar — see
`$lib/ui/Logo.svelte`), charts are generated SVG, and icons come from
`phosphor-svelte` as components.
