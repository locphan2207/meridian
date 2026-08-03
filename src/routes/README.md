# `src/routes/`

SvelteKit's file-based router. Folder names become URL segments; files starting
with `+` are route files with special meaning.

## Files here

- **`+layout.svelte`** — the outermost layout. Loads the two fonts and
  `styles/global.css`, sets the favicon and title. Everything renders inside it.
- **`+layout.ts`** — `ssr = false` and `prerender = false`. This is what makes
  Meridian a pure SPA: no server rendering, every route resolved in the browser.
  Paired with `adapter-static({ fallback: 'index.html' })` in `vite.config.ts`.
- **`+page.ts`** — redirects `/` to `/terminal`.

## The two route groups

```
(app)/     the 1660×1010 terminal frame — top bar + persistent watchlist rail
(auth)/    the standalone 1120×700 account card — no frame, no rail
```

Parentheses make a folder a **group**: it shares a layout with its children but
contributes nothing to the URL. So `(auth)/signin/+page.svelte` serves
`/signin`, not `/auth/signin`.

That's the whole reason the groups exist here. The account screen has completely
different chrome from the app — different dimensions, no navigation, no
watchlist — so it needs its own layout, but its URLs shouldn't be nested under a
prefix. Groups are exactly that tool.

## Route file cheatsheet

| File | Role |
| --- | --- |
| `+page.svelte` | The page rendered at this URL. |
| `+layout.svelte` | Wraps this folder and everything below it. Persists across child navigations. |
| `+layout.ts` / `+page.ts` | Config and data loading. Runs before the component. |
| `[[symbol]]` | Optional parameter — matches `/terminal` *and* `/terminal/NVDA`. |

A single-bracket `[symbol]` would be required; the double bracket is what lets
`/terminal` work with no symbol at all.

## Colocation

Non-`+` files in a route folder — like these READMEs — are ignored by the
router. They don't create routes and they don't need to live elsewhere.
