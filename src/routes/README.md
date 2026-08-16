# `src/routes/`

SvelteKit's file-based router. Folder names become URL segments; files starting
with `+` are route files with special meaning.

## Files here

- **`+layout.svelte`** — the outermost layout. Loads the two fonts and
  `styles/global.css`, sets the favicon and title. Everything renders inside it.
- **`+layout.ts`** — `ssr = false` and `prerender = false`. Every page is
  resolved in the browser; nothing here is server-rendered.
- **`+page.ts`** — redirects `/` to `/terminal`.

## Client-rendered, but not serverless

`ssr = false` makes the *pages* a client-side SPA. It does not make the project
static, and the adapter is `adapter-node` rather than `adapter-static`, because
`api/` below has to run somewhere: every upstream the terminal reads answers
without a key but without CORS headers too, so the browser cannot call them
directly.

So the two halves of this folder are rendered very differently — the pages in
the browser, the endpoints on the server — and `prerender = false` holds for
both. A prerendered quote is a quote frozen at the moment of the build.

There is one more thing the server is now required for, and it is a different
reason: `api/auth/*` and `api/me/*` hold a session. Those routes are not a cache
in front of something public — they are the only code here that can read a
credential, and they are why `hooks.server.ts` exists. See
[`api/README.md`](api/README.md) for the split.

## The route groups

```
api/       the endpoints — eleven market reads and eight account routes; see api/README.md
(app)/     the terminal frame, filling the window — top bar + watchlist rail
(auth)/    the standalone 1120×700 account card — no frame, no rail
```

Parentheses make a folder a **group**: it shares a layout with its children but
contributes nothing to the URL. So `(auth)/signin/+page.svelte` serves
`/signin`, not `/auth/signin`. `api/` has no parentheses and is an ordinary
folder, which is why its endpoints really do live under `/api`.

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
