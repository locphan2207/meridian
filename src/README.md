# `src/`

Everything that ships. Meridian is a client-only SvelteKit SPA — there is no
SEO surface — but it does have an API, because the upstreams it reads send no
CORS headers and cannot be called from a browser.

## Layout

| Folder | Holds |
| --- | --- |
| `routes/` | URL structure and page composition. Thin — pages assemble, they don't implement. |
| `lib/` | Everything else: components, state, data and domain logic. |
| `styles/` | The design tokens and the global reset. |

## The dependency rule

Imports flow one way. Nothing lower in this list imports anything above it:

```
routes/          pages, layouts, routing
  └── lib/*/     feature components
        └── lib/ui/       design-system primitives
        └── lib/state/    shared runes state
              └── lib/data/     the data layer
                    └── lib/domain/   pure logic, no Svelte
```

`lib/domain/` is the floor: pure TypeScript with no Svelte import anywhere in
it, which is what makes the interesting logic — the seven checks, the option
maths, the screener query — testable without a component harness.

## The other half: the server

Everything above runs in the browser. The API runs on the server, and the two
never import across:

```
routes/api/            the eleven endpoints — parse, compose, cache
  └── lib/server/      composition: market · chain · screen · tape
        └── lib/server/sources/   cboe · nasdaq · cnn · stocktwits
              └── lib/server/     http · cache
                    └── lib/domain/   the same pure logic, shared
```

`lib/server/` is server-only and SvelteKit enforces it — importing from there
into client-reachable code is a build error. `lib/domain/` is the floor of this
stack too, which is deliberate: an indicator computed for a screener column and
the same indicator checked in the drawer are the same function over the same
closes.

The only thing both halves share besides `domain/` is the wire contract in
`lib/data/api.ts`. See `lib/server/README.md` and `routes/api/README.md`.

## Root files

- `app.html` — the HTML shell. Sets `lang`, the viewport, and
  `color-scheme: dark` so the browser paints chrome correctly before CSS loads.
- `app.d.ts` — SvelteKit's ambient types, including `Locals.session`.
- `hooks.server.ts` — resolves the session cookie once per request into
  `event.locals.session`. No gate and no redirect: the terminal is public, and
  with `ssr = false` a server-side gate could not be enforced anyway.

## Conventions

- **Tokens, not literals.** No component hard-codes a hex value, a font size or
  a duration; they all come from `styles/tokens.css`.
- **`$derived`, not `$effect`.** There is exactly one `$effect` in the whole
  codebase — syncing the URL into selection state on the terminal route. If a
  value can be computed from other state, it is.
- **Scoped styles.** Every component owns its CSS in a `<style>` block. Svelte
  scopes it automatically; `:global()` is rare and always deliberate.
- **Absent means absent.** A figure no upstream answered for renders as an em
  dash, never as a zero or a plausible substitute. "Still loading" is a skeleton
  and is a different state from "there is none".
- **Provenance is disclosed.** The top bar's chip reports how current the data is
  (`DELAYED PX`, `LIVE PX`, `FEED ERROR`) rather than whether it is real. Nothing
  on screen is simulated.

The design *intent* behind these conventions is in `design/README.md`. The design
*values* are in `styles/tokens.css`, and the current look is generated from this
app by `npm run design:snapshot` — no committed screenshot is authoritative.
