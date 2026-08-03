# `src/lib/screener/`

The Screener — the full universe as a filterable, sortable table.

| File | Role |
| --- | --- |
| `FilterBar.svelte` | Two rows of chips: sector, then move / size / signal. |
| `ScreenerTable.svelte` | Sortable column headers and the scrolling row list. |
| `ScreenerRow.svelte` | One name across twelve columns. |
| `NoMatches.svelte` | The empty state, which names the blocking filter. |

Filter and sort state is in `$lib/state/screener.svelte.ts`; the query engine is
`$lib/domain/screenerQuery.ts`. These components are presentation.

## The header and rows share a grid template

```css
grid-template-columns: 150px 118px 84px 74px 84px 62px 68px 56px 62px 92px 86px 30px;
```

Duplicated in `ScreenerTable` and `ScreenerRow` — the one piece of deliberate
repetition here. Changing column widths means changing both.

## Rows are a snippet rendered into two wrappers

Covered names get `role="button"`, `tabindex="0"` and click plus keydown
handlers. Uncovered names get a plain `<div>` and a disabled `+` toggle.

The tempting version — `role={covered ? 'button' : undefined}` with a matching
ternary on `tabindex` — is a genuine accessibility bug: a focusable element with
no interactive role is a keyboard trap with nothing to activate. Two branches
sharing a `{#snippet}` for the twelve cells is the fix, and it's what snippets
are for.

## The empty state does real work

The design forbids a bare "no results": name the filter causing the problem and
offer to drop *that one filter*. `blockingFilter()` tries removing each active
filter in turn and returns whichever frees the most names, so the offer is
always the useful one.

`NoMatches` renders that as a headline, a count, and two actions — drop the
named filter, or reset everything.

## Sorting

Column headers toggle direction on repeat clicks. First click is descending for
numbers, ascending for strings. `aria-label` carries the current sort state,
rather than `aria-sort` — this is a CSS grid, not a `<table>`, and `aria-sort`
on a `<button>` is not a supported combination. A real `<table>` would be more
correct semantically and is the natural upgrade if this table grows.
