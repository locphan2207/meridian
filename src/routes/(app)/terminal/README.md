# `src/routes/(app)/terminal/`

Holds no route files of its own — only the `[[symbol]]/` folder below it.

This folder exists purely to contribute the `/terminal` segment to the URL. A
directory with no `+page.svelte` isn't a route; it's a path component. The page
that actually serves `/terminal` lives one level down, because the optional
parameter has to be its own segment.

```
terminal/              → contributes "/terminal", serves nothing
  [[symbol]]/          → serves /terminal AND /terminal/NVDA
    +page.svelte
```

Adding a `+page.svelte` here would conflict with the optional-parameter page,
since both would claim `/terminal`.
