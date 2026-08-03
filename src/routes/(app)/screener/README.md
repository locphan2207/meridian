# `src/routes/(app)/screener/`

The Screener view at `/screener` — the full 60-name universe as a filterable,
sortable table.

## What the page does

Almost nothing, which is the point. All filter and sort state lives in
`$lib/state/screener.svelte.ts`, and the rows are `$derived` from it there. This
page only:

- derives the headline sentence from `screener.count`
- renders `ViewHeader` + `FilterBar`
- swaps `ScreenerTable` for `NoMatches` when the result set is empty
- handles the cross-view rule on row click

## The no-matches branch

```svelte
{#if screener.count === 0}
  <NoMatches />
{:else}
  <ScreenerTable {onopen} />
{/if}
```

Worth a note: the design forbids a bare "no results". The empty state has to
name the filter causing the problem and offer to drop that one filter, which
means it needs its own component rather than a message inside the table. The
diagnosis itself (`blockingFilter`) is pure logic in
`$lib/domain/screenerQuery.ts`.

## Cross-view selection

Clicking a covered row sets the symbol and navigates to `/terminal/{symbol}`.
Uncovered names aren't clickable and their `+` watchlist toggle is disabled —
the watchlist can't render a name it has no price for.

Components live in `$lib/screener/`; the query engine in
`$lib/domain/screenerQuery.ts`.
