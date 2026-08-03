# `src/`

Everything that ships. Meridian is a client-only SvelteKit SPA — there is no
server, no SEO surface, and all market data is simulated in the browser.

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

## Root files

- `app.html` — the HTML shell. Sets `lang`, the viewport, and
  `color-scheme: dark` so the browser paints chrome correctly before CSS loads.
- `app.d.ts` — SvelteKit's ambient types.

## Conventions

- **Tokens, not literals.** No component hard-codes a hex value, a font size or
  a duration; they all come from `styles/tokens.css`.
- **`$derived`, not `$effect`.** There is exactly one `$effect` in the whole
  codebase — syncing the URL into selection state on the terminal route. If a
  value can be computed from other state, it is.
- **Scoped styles.** Every component owns its CSS in a `<style>` block. Svelte
  scopes it automatically; `:global()` is rare and always deliberate.
- **Simulated data is disclosed.** The `SIMULATED DATA` chip in the top bar
  stays until a real feed replaces `lib/data/mock/`.

The design source of truth is `design_handoff_meridian_terminal/` at the repo
root. Where a screenshot and `DESIGN.md` disagree, the prototype HTML wins.
