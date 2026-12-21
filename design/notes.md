# Notes

Status: **designed**, decisions by the owner from 29 November to 1 December
2026, given in conversation and in comments on the mockups. No product code yet.
The mockups, in the app's own tokens and Phosphor icons, are the private
Artifact page [Meridian Account Journeys](https://claude.ai/artifact/7VZCYNM3JRn1ZNfXX9Crxy),
section 5 (the owner opens it and shares it from its Share menu). The options
weighed and turned down are
[Meridian Notes Alternatives](https://claude.ai/artifact/9vzwDAfP5jP2vSZWryenP8).
Where this file and a mockup disagree, this file is the later word.

## Why

Signal Read states Meridian's view of a name. Notes are where a reader writes
theirs. A plain notepad would be one more text box; what makes a note worth
having in a terminal is what it remembers about the moment it was written —
the price, and what Meridian said then — so that weeks later it can answer the
two questions people keep journals for: *was I right*, and *did I agree with
the signals at the time*.

A name's notes are a **timeline**, newest first, not one note overwritten: a
view changes, and the history is the point.

Notes are the first free text a person writes into Meridian. They are private
data, and they live in the accounts store and nowhere else.

## Decisions

1. **Two ways in, each a way to write and a way to read.** The Notes tab in
   the drawer (write in the box, read the timeline) and the chart (click a
   price point to write, click a pin to read). Both kinds of note appear in
   both places. No ribbon of notes under the chart: a short label cannot show
   a note.
2. **Signal Read gets a note button, an icon only**, beside Share in the
   band's corner. It opens the Notes tab. Nothing about the latest note is
   written on the band, and nothing is drawn on Meridian's stance scale: the
   scale is Meridian's alone.
3. **Sentiment is a tag in the text.** `#bullish`, `#neutral`, `#bearish`.
   Buttons under the box are the tags themselves, drawn exactly as they look
   in the text; clicking one writes it, typing one selects it.
4. **No colour by sentiment except the tags in the text.** Timeline dots and
   chart pins are one ink for every note. A dot on an icon reads as a
   notification, and a colour that repeats the tag beside it is noise.
5. **Edit and delete happen in place**, in the timeline and on a pin's card.
   No dialog covers the terminal.
6. **What the note records cannot be edited**: the date written, the day and
   price it is about, Meridian's stance then. The text, and so the sentiment,
   can.
7. **The tab's side card counts tags and nothing else**: `#bullish`,
   `#neutral`, `#bearish`, three tiles. A "since first note" return, a "you and
   Meridian" comparison and a "calls that played out" score were each built
   and removed: the first measures from a date that means nothing (a first
   note is not a purchase), the second repeats the band above and the
   timeline beside it.
8. **Signed in only.** Signed out there are no local notes; local notes would
   bring back the merge the owner ruled out for watchlists.

## 1. What a note is

| Field | Set when | Editable |
| --- | --- | --- |
| `id` | saved | — |
| `text` | written; plain text, at most 2,000 characters | yes |
| `writtenAt` | saved, epoch ms | no |
| `about` | the session date the note is about, `YYYY-MM-DD` — today from the tab, the clicked day from the chart | no |
| `price` | the price it is about | no |
| `basis` | what that price is: `live`, `close` or `post`/`pre`, as the header labels it | no |
| `meridian` | Meridian's stance word when written (`lean bullish`, `evenly split`, …), absent if the read had not answered | no |
| `editedAt` | the latest edit, epoch ms; absent if never edited | — |

**Sentiment is not a field.** It is read from `text` by one pure function
(`domain/notes.ts` `sentimentOf`): the last of the three tags, in any letter
case, or none. Storing it apart from the text would let the two disagree.

**The price is the page's.** From the tab it is the headline the header shows
at that moment, with the header's basis, so a note written on a Saturday says
"at 341.00 close", not a bare figure. From the chart it is that day's close as
the chart draws it (or the minute's price on `1D`). Absent means absent: if
the header has no price yet, the note is saved without one and its move-since
is a dash.

**A note about a past day** shows both dates: "About Nov 19 · written Nov 30".
Its `meridian` is Meridian's stance *when written*: Meridian does not keep its
past reads and will not reconstruct one.

**Move since** is computed on the client from `price` and the current
headline, never stored. Absent when either is absent.

## 2. The Notes tab

A seventh drawer tab, after Option chain, labelled with the Phosphor `Note`
icon, "Notes" and the count. Its subtitle reads "Private to you · AAPL".

- **The box.** A raised card: the textarea, the three tag buttons under it,
  the context it will save with ("Saves with 355.58 · Nov 28 close / Meridian
  now: lean bullish") and Save (cyan, `⌘↵`). Placeholder: "What do you think
  about AAPL, and what would change your mind?", with "Or click a price on the
  chart to write about that day." under it while the timeline is empty.
- **The timeline.** Newest first by `writtenAt`. Each entry: the date written
  (reader's clock), "· edited Nov 30" if edited, a `···` button, the text with
  its tag drawn as a token, and a mono line: "at 341.00 close · since +4.28% ·
  Meridian then: tilt bearish". A note from the chart adds "about Nov 19".
  A grey dot on a spine, the same for every note.
- **The side card**, "Your sentiment · on AAPL · 3 notes": three tiles, one a
  tag, the count under it in Geist Mono, a zero dimmed. Untagged notes are not
  counted. Under it: "Only you can see your notes. They are in Download your
  data, and deleted with your account."
- Below 1024 the side card moves under the timeline. At 390 the box and the
  tags stack; the tag buttons wrap.

## 3. Notes on the chart

**Pins.** A note is a pin on the line at its `about` date and `price`: a 7px
ring on the line, an 8px stem, and above it a 22px rounded square holding the
`Note` icon, in ink, on `--panel` with an `--ink-border` ring. The earnings
"E" stays on the top edge, so a pin and a badge never share a place. Pins are
drawn on every range that includes their day, `1D` included (at the minute
written), and the toolbar gets a **Notes chip** beside the mean chips that
hides and shows them. They come from `domain/chartOverlays.ts` beside the
earnings marks, on the same x-scale; they are buttons, like the "E".

A pin's tooltip names it: "Note · #bullish · Nov 12".

**Writing.** Hovering the line, the crosshair turns cyan over a price point and
the readout adds "+ Click to add a note". A click opens a glass composer
anchored to the point: "New note · about Nov 19 · at 352.40 close", the
textarea, the tag buttons, Cancel and Save. Enter saves; Esc cancels and keeps
a draft. On touch, where a tap already moves the crosshair, the readout carries
an "Add note" button, and the composer is the glass bottom sheet.

Today a click on the chart does nothing on desktop, and `pointerdown` moves the
crosshair on touch (`PriceChart.svelte`), so neither gesture is taken from
anything.

**Reading.** Clicking a pin opens a glass card anchored to it: "Note 2 of 3",
‹ › to step through the notes in view oldest to newest, ✕; the date written;
the text; the mono context line; then Edit, Delete and "Open in Notes →". The
open pin takes the cyan selected ring. On touch the card is the bottom sheet.

**Out of range.** When notes fall before the range's first bar (always, on
`1D`, for anything older than today), a chip on the chart's left edge counts
them: "‹ 3 earlier notes". It opens the Notes tab.

**Two notes on one day** stack into one pin with a count. Clicking lists them
in a glass menu, first line each; choosing one opens its card.

## 4. The Signal Read note button

A 24px icon button, Phosphor `Note`, in the band's top-right corner beside
Share. A small cyan dot on it when the name has notes; tooltip and accessible
name "Notes on AAPL · 3". It opens the drawer on the Notes tab and scrolls the
drawer into view. Signed out, and with no notes, it is the icon alone.

The dot here is the one place a dot means "there is something": that is what
the owner objected to on the pins, so it is worth confirming when built.

## 5. Sentiment tags

- Clicking a tag button writes it at the end of the text, after a space,
  leaving the cursor where it was.
- Clicking another replaces the tag in place. One sentiment a note.
- Clicking the selected one again removes its tag.
- Typing `#` suggests the three tags in a glass list; choosing one completes
  it. Typing a whole tag selects its button.
- If a note holds two tags, the last one counts and the earlier one is drawn
  as plain text, so what is coloured is always what is counted.
- The buttons: the tag tokens themselves (`--verdict-bull-pill` /
  `--ink-hover` / `--verdict-bear-pill` fills, their text tones; cobalt and
  terracotta since 21 December 2026, violet and amber before), dimmed until hovered, the selected
  one with a 1.5px cyan ring. A radio group: arrows move, Space picks.

Tags are drawn as tokens wherever a note's text is shown: the box, the
timeline, the pin card, search results and the account page's index. That is
the only colour sentiment gets (decision 4).

## 6. Edit and delete

The same two actions in the timeline (via `···`, a glass menu, `E` to edit the
focused note) and on a pin's card.

- **Edit** turns the note into its own editor in place: textarea, tag buttons,
  Cancel and Save. The record fields stay visible, dimmed, labelled "kept as
  saved". Saved, the note keeps its place and gains "· edited Nov 30". Past
  versions are not kept.
- **Delete** asks in place: the note dims and its footer reads "Delete this
  note? This can't be undone." with Keep (focused) and Delete. Esc keeps. On
  Delete the entry and its pin go; on a pin's card, the card closes.
- **Failures** keep what was there: "Not saved. Your text is still here." with
  Retry; "Not deleted. Try again." A draft stays in this browser until a save
  succeeds.

## 7. Elsewhere

- **Rail.** A row whose name has notes shows the `Note` icon after the symbol,
  in `--ink-mark`.
- **Search.** ⌘K gains a "Your notes" group, after symbols, matching note text;
  choosing one opens the name on its Notes tab with that note highlighted.
- **Account page** (`/account`, Lists and notes): an index of every name with
  notes, its latest note's first line and tag, the date and the count.
- **Download your data** includes every note. **Delete account** erases them.

## 8. States

| State | What shows |
| --- | --- |
| Loading | A skeleton in the timeline's shape; the box works at once; pins appear when the notes arrive, without an entrance |
| Empty | The box's placeholder is the prompt; the band's button has no dot |
| Save failed | The text stays; "Not saved. Your text is still here." · Retry |
| Notes failed to load | Scoped to the tab: "Your notes did not load." · Retry. The chart draws no pins and the band's button no dot, rather than claiming there are none |
| Signed out | The tab: "Sign in to keep notes on a name." · Create account · Sign in. The chart's readout: "Sign in to add a note" |

Nothing animates: the composer, card, menu and sheet appear without an
entrance, as the ⌘K panel does since its animation was removed.

## 9. Storage and the wire

**Store.** `users/{uid}/notes/{SYMBOL}`, one document per account per symbol,
`{ notes: Note[], updatedAt }`, at most 100 notes. Saving, editing or deleting
a note is one transaction on that document. A Firestore document holds 1 MiB;
100 notes of 2,000 characters is about 200 KB. `deleteAll`'s
`recursiveDelete` already removes the subcollection with the account. Only
`lib/server/accounts/` reads it: the private-data sentence stays true. The
`memory` driver implements the same port; it refuses production as the rest
of the accounts layer does.

**Port.** `AccountStore` gains `readNotes(uid, symbol)`,
`listNoteSymbols(uid)` (for the rail, search and the account index: symbol,
count, latest), `putNote(uid, symbol, note)` and `deleteNote(uid, symbol, id)`.

**Routes.** Under `/api/me`, so a write pays `checkRevoked` like every other
private write:

- `GET /api/me/notes` — the index.
- `GET /api/me/notes/{SYMBOL}` — one name's notes. A malformed symbol is a 404.
- `POST /api/me/notes/{SYMBOL}` — `{ text, about, price?, basis?, meridian? }`.
  The server sets `id` and `writtenAt` and validates the rest: text length,
  `about` a real session date not in the future, `basis` one of the four.
- `PATCH /api/me/notes/{SYMBOL}/{id}` — `{ text }` only; any other field is a
  422.
- `DELETE /api/me/notes/{SYMBOL}/{id}`.

All `private`, no edge cache. Signed out, 401.

**Domain.** `domain/notes.ts`, pure: `sentimentOf(text)`, `tagCounts(notes)`,
`insertTag(text, tag)` / `removeTag` for the buttons, `moveSince(note,
headline)`, and the validation the routes call, tested with Vitest.

## 10. Phasing

1. The store, port, routes and `domain/notes.ts`, with tests.
2. The Notes tab: box, timeline, tags, edit and delete, the side card, every
   state.
3. The Signal Read note button and the rail icon.
4. Chart pins: draw, read, write, edit and delete, the Notes chip, the edge
   chip, stacking, touch.
5. Search's "Your notes" group, and the account page's index with export and
   delete once `/account` exists.

## Decided in the same round, not notes

Recorded here because they were settled alongside and have no file of their
own yet:

- **Watchlists, two** for now, behind a constant a paid tier could raise to
  ten. The rail header's name gets a caret that opens a glass switcher; rename
  (`PencilSimple`) and delete (`Trash`) are icons beside the +, in place, never
  a dialog. No delete icon on the last list.
- **No merge.** A brand-new account starts from this browser's list instead of
  the eight largest names; signing in to an existing account shows that
  account's lists and leaves the browser's untouched.
- **The signed-out nudge** is one line under the list after the first add of a
  visit: "Sign in to save to your watchlist." with ✕. Search opened from the
  rail's + says the same in its footer; the screener's + shows it as a glass
  tip.
- **Unconfirmed email** never expires an account; only the reset and
  change-email paths mention it.
- **Not doing:** "since you last looked", a stance mark on Meridian's scale, a
  ribbon of notes under the chart, toasts.
