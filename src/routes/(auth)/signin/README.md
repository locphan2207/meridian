# `src/routes/(auth)/signin/`

Serves `/signin` — the group's parentheses mean `(auth)` contributes nothing to
the URL.

`+page.svelte` is three lines: a `<svelte:head>` title and
`<AuthForm mode="signin" />`. The 50/50 card and the editorial panel come from
`(auth)/+layout.svelte`; every difference between sign-in and sign-up is
handled by the `mode` prop.

In this mode the form shows the "Forgot password?" link and hides the full-name
field and the password rule hint.

There is no authentication — submitting routes to `/terminal`.
