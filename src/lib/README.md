# `src/lib/`

Everything that isn't routing. Importable from anywhere as `$lib/…`, which
SvelteKit aliases to this folder — no relative-path climbing.

## The layers

Ordered by dependency. Nothing imports from a row above it.

| Folder | What it is | Imports Svelte? |
| --- | --- | --- |
| `domain/` | Pure logic: the seven checks, option maths, indicators, formatting. | **No** |
| `data/` | The wire contract, the view shape, and the provider that reads our own API. | No |
| `state/` | Shared runes state, one module per concern. | Runes only |
| `ui/` | Design-system primitives — no product knowledge. | Yes |
| `shell/` | The persistent chrome: frame, top bar, watchlist rail. | Yes |
| `terminal/` `map/` `screener/` `auth/` | Feature components, one folder per view. | Yes |
| `assets/` | Static imports. | — |

`server/` sits outside this ordering entirely — see below.

## `server/` is the one folder the browser never sees

Everything above ships to the page. `server/` — the upstream adapters, the
shared cache, and the composition that turns eight reads into one company
record — runs only on the server, and SvelteKit enforces that: importing from
`$lib/server/` into client-reachable code is a build error.

It is not a row in the table because nothing in that table imports it. Traffic
goes the other way: `server/` reads `domain/` for the statistics and indicators
it derives — the same `rsi` the Signals tab uses, over the same closes, which is
why the screener's RSI column and the drawer's RSI check can no longer disagree.

The two sides meet at the wire contract in `data/api.ts`, and only there. See
`server/README.md`.

## Why `domain/` has no Svelte import

It's the rule that shapes the whole codebase. The genuinely interesting logic —
what makes a check bullish, how a vertical spread is priced, which filter is
blocking a screener query — is plain TypeScript. That means it can be unit
tested by calling a function, and read by someone who doesn't know Svelte.

Components stay thin as a consequence: most are markup, scoped CSS, and a
handful of `$derived` lines pulling from `domain/`.

## Feature folders vs `ui/`

`ui/` holds things with no product knowledge — a `Chip` doesn't know what a
sector is. Feature folders hold components that do. When a component starts
being useful to a second view, it graduates: `ViewHeader` began in the screener
and now serves the market map too.
