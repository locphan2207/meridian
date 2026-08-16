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

## `api/` has two halves now

`api/snapshots`, `api/company`, `api/chain` and the rest are cached reads of
public upstreams — see the root README on why they have to exist at all.

`api/auth/*` and `api/me/*` are the opposite: no cache, no upstream anyone else
can call, and a session. They are thin in the same way — read the body, call one
operation, answer — with everything interesting in
[`$lib/server/accounts/`](../lib/server/accounts/README.md).

| Route | Does |
| --- | --- |
| `POST /api/auth/signup` | Create the account, seed its watchlist from the live tape, sign in. |
| `POST /api/auth/signin` | Exchange credentials for a session cookie. |
| `POST /api/auth/signout` | Clear it; `{ everywhere: true }` revokes every session. |
| `POST /api/auth/reset` | Send the reset mail. Always 204 — it must not disclose whether the address exists. |
| `GET /api/me` | Profile, preferences and lists in one read. |
| `PATCH /api/me` | Display name, preferences, or both. |
| `DELETE /api/me` | Everything: the Firestore subtree and the Identity Platform record. |
| `PUT /api/me/lists/watchlist` | Replace a list's symbols wholesale. |

No `GET` in this app mutates anything, which is what makes `SameSite=Lax`
sufficient — Lax withholds the cookie from cross-site writes but permits a
top-level `GET` navigation.

## The two route groups

```
(app)/     the terminal frame, filling the window — top bar + watchlist rail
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
