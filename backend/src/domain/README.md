# `backend/src/domain/`

The rules, as functions. No database, no request, no response — arguments in,
a value out or a throw.

| File | Answers |
| --- | --- |
| `password.ts` | How a password is hashed, checked, and upgraded. |
| `credentials.ts` | What counts as a name, an email and a password. |
| `settings.ts` | Which preferences exist, their defaults, and what a patch does. |
| `symbols.ts` | What the watchlist accepts as a ticker. |

Tests sit beside the source (`*.test.ts`) because these are the parts worth
testing by calling rather than through a request.

## The rules keep the app's own rules

Three of these files restate something the app declares:

- the ticker pattern, from `state/watchlist.svelte.ts`
- the bar ranges, from `data/api.ts`
- the drawer tabs, from `state/terminal.svelte.ts`
- the eight starting symbols, from `state/watchlist.svelte.ts`

They are copies rather than imports because the two halves are separate builds.
`parity.test.ts` is what makes that trade safe: it reads the app's source and
fails when the copies drift. A `chartRange` this service accepts and the
terminal cannot render is a preference that breaks a screen three navigations
away from the request that stored it.

The suite skips itself when the app's sources are not on disk, so the backend
still tests clean if it is ever vendored or deployed on its own.

## The password rule is the design's rule

"At least 10 characters, one of them not a letter" is what the signup form
renders under the field, so it is exactly what the server enforces. No forced
character classes, no expiry, no similarity check. A server that quietly wanted
more would reject a password the form had just marked as acceptable, and the
person typing it would have no way to find out why.

`[^\p{L}]` and not `[^a-zA-Z]`: the second calls every character in a
non-Latin password a non-letter and waves ten letters through.
