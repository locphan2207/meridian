# `src/routes/(auth)/signup/`

Serves `/signup` — the group's parentheses mean `(auth)` contributes nothing to
the URL.

`+page.svelte` is three lines: a `<svelte:head>` title and
`<AuthForm mode="signup" />`. The 50/50 card and the editorial panel come from
`(auth)/+layout.svelte`.

In this mode the form adds the full-name field and the 11px password rule hint
(which turns up-coloured once the rule is met), and drops the "Forgot
password?" link.

There is no account creation — submitting routes to `/terminal`.
