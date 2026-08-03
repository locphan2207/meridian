# `src/lib/auth/`

The account form. One component.

- **`AuthForm.svelte`** — sign-in and create-account, driven by a `mode` prop.

The surrounding 50/50 card and the editorial panel live in
`src/routes/(auth)/+layout.svelte`; form state is in
`$lib/state/auth.svelte.ts`.

## One component, two modes

`mode` is `'signin' | 'signup'`, and everything that differs between them is
derived from it: the title, the CTA label, the footer link, whether the
full-name field renders, whether the password rule hint appears, and whether
"Forgot password?" shows.

Two routes render it rather than one route with a toggle, so both modes have
real URLs and the back button works between them.

## The checkbox

A visually-hidden native `<input type="checkbox">` with a styled `<span>`
sibling, all inside a `<label>`. That keeps real keyboard and screen-reader
behaviour — space toggles it, the label is the accessible name — while allowing
the accent fill and ink tick the design specifies. The focus ring is driven off
`input:focus-visible + .box`, so it appears on keyboard focus and not on click.

## Show/hide swaps the input type

`Field` can't take `type` as a dynamic attribute alongside `bind:value` —
Svelte needs to know at compile time which binding to generate — so it branches
between fixed `text`, `email` and `password` inputs internally. `AuthForm` just
flips `auth.passwordShown`.

## There is no authentication

Submitting calls `preventDefault()` and routes to `/terminal`. No account, no
session, no network call. The design's own copy states it: *"Simulated data · no
live brokerage connection."*

Wiring a real provider means replacing `submit()` and adding a session store —
nothing else in the app assumes a signed-in user, because nothing is protected.
