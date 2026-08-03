# `src/routes/(auth)/`

The signed-out account screen: `/signin` and `/signup`. A group, so `(auth)`
never appears in the URL.

## Why this is a separate group

The account screen shares nothing with the app but the design tokens. It's a
1120×700 card, centred on the desk background, with no app frame, no top bar,
no watchlist and no navigation. Putting it in its own route group gives it a
completely different `+layout.svelte` while keeping its URLs at the top level.

## `+layout.svelte`

The 50/50 card:

- **Left — editorial panel.** Logo lockup, the 40px Newsreader headline
  ("A terminal that tells you what it thinks."), the support paragraph, and
  three proof stats. Carries the diagonal accent wash. Hidden below 768, where
  it's decoration rather than content.
- **Right — form column.** Renders `{@render children()}`, which is the page.

The panel's `<h1>` is the page's only h1; the form's title is an `<h2>` beneath
it.

## The two pages

`signin/+page.svelte` and `signup/+page.svelte` are three lines each. Both
render `$lib/auth/AuthForm.svelte` with a `mode` prop, which handles every
difference between them: the title, the CTA, the footer link, whether the
full-name field appears, and whether the password hint shows.

Two routes rather than one route with a toggle, because the modes deserve real
URLs — you can link someone to `/signup`, and the browser back button works
between them.

## No real authentication

Submitting either form routes to `/terminal`. There is no account, no session
and no network call; the design's own copy says *"Simulated data · no live
brokerage connection."* Form state lives in `$lib/state/auth.svelte.ts`.
