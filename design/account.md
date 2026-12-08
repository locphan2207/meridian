# The account page

Status: **designed and confirmed**. The mockups were made 29–30 November
2026; the owner answered "everything makes sense" to the first round on 29
November and confirmed decisions 6–11 as proposed on 1 December 2026. No
product code yet.
The mockups, in the app's own tokens, are the private Artifact page
[Meridian Account Journeys](https://claude.ai/artifact/7VZCYNM3JRn1ZNfXX9Crxy),
sections 1, 2, 7 and 8 (the owner opens it and shares it from its Share menu).
Notes and the watchlist decisions of the same round are `design/notes.md`.

## Why

The account layer can do more than the screen lets anyone ask for. Changing
the name (`PATCH /api/me`), signing out everywhere (`POST /api/auth/signout`
with `{ "everywhere": true }`) and deleting the account (`DELETE /api/me`) all
work on the server, and none has a control. The avatar menu holds the
signed-in address and Sign out. So today a person cannot leave Meridian, cannot
change a password without pretending to forget it, and cannot fix a mistyped
address at all.

A privacy-minded product, one that refuses to say whether an address has an
account, should also let someone stop having one.

## Decisions

Agreed:

1. ~~**One tier.** Nothing here is for sale or hints at a plan (CLAUDE.md,
   Billing).~~ **Reversed by the owner, 4–8 December 2026:** Meridian has two
   tiers, Free and Plus ($2 a month or $20 a year). The account page gains
   *Plan & billing* (#365); the design is `design/plus.md`.
2. **No Google, Apple or SSO sign-in.** Each needs a registered client with a
   third party (October 2026).
3. **An unconfirmed email never expires the account.** Unconfirmed accounts
   work fully; only the reset and change-email paths mention it (owner, 29
   November 2026).
4. **No "your devices" list.** Identity Platform cannot enumerate session
   cookies, so the list would be invented. "Sign out everywhere" is the
   truthful control.
5. **Not doing:** an avatar upload (storage and moderation for initials that
   work), ~~a plan or billing tab,~~ public profiles, an onboarding tour, a
   "since you last looked" view, email digests. (The plan and billing tab is
   now built, by the owner's reversal of 4–8 December 2026: Account › Plan &
   billing, #365, `design/plus.md`.)

Confirmed by the owner on 1 December 2026, as proposed:

6. **"Name" becomes optional at sign-up**, asked as "What should we call you?".
   It only fills the avatar's initials; without it they are the address's first
   letter. This changes `normaliseName`, which requires a name today.
7. **Re-authentication.** Changing the password or the email asks for the
   current password when the session's sign-in (`Session.authAt`) is more than
   ten minutes old.
8. **A new password signs out every other session**, keeping this one.
9. **Delete is confirmed by typing the account's email**, and offers the
   download first.
10. **The download is one JSON file** (profile, preferences, lists, notes),
    plus a plain CSV of symbols for each list.
11. **⌘ ,** opens the page, the way settings open in most desktop software.

## 1. Where it is reached

- **The avatar menu** gains "Account settings" (⌘ ,) and "Download your data"
  above Sign out. Sign out stays last and stays the only way to end a session
  from the menu, so Enter on the avatar and Enter again still cannot sign out
  everywhere: the reason that action was kept off the menu (AccountMenu's
  docblock) is unchanged.
- **Phone:** the avatar in the top bar opens the same menu. The page is not a
  sixth destination in the dock.
- `/account` is a route in the `(app)` group with the shell around it. Signed
  out, it goes to `/signin` and returns after.

## 2. The page

Islands, like the terminal: from 1024px a navigation island on the left
(Profile, Security, Preferences, Lists and notes, Your data) and a content
island beside it; the selected item takes the rail's selected style
(`--accent-selected`, 2px inner edge). Below 1024 the sections are one column,
each with its eyebrow, and the navigation is a row of links that scrolls. Each
setting is a row: a label, a quiet line under it saying the current value, and
one control at the right.

The section is the URL hash (`/account#security`), so a link can open one.

## 3. Profile

| Row | Value line | Control |
| --- | --- | --- |
| Name | "Ada Lovelace", or "Not set" | Edit, inline: a field, Enter saves, Esc cancels (`PATCH /api/me`) |
| Email | the address, with "unconfirmed" when it is | Change (§4) |
| Member since | `createdAt`, as "Nov 3, 2026" | — |

## 4. Security

**Password.** Value line "Changed Oct 31, 2026" (Identity Platform's
`passwordUpdatedAt`; "Never changed" if it equals the creation time). Change
opens an inline form: current password (only if re-auth is due, §7 of
Decisions), new password with the same hint and the same rule as sign-up
("At least 10 characters, one of them not a letter", `domain/account.ts`), Save.
Done: "Password changed. Every other session has been signed out."

**Email.** Change opens a two-step inline flow:

1. New email and current password. "Send confirmation".
2. "If that address can receive it, a link is on its way. Your email stays
   ada@desk.com until the link is followed, within 24 hours." The old address
   is told of the change, with a link to undo it.

The answer is the same whether the new address is free or taken, so this form
cannot test who has an account. If it was taken, applying the link fails with
"That link can't be used. Your email is unchanged."

**Confirm your email.** While unconfirmed, a quiet banner at the top of
Security only: "Confirm your email. We sent a link to ada@desk.com on Nov 27.
Without it, a reset mail may not reach you." with Send again (at most once a
minute). Nowhere else in the app.

**This session.** "Signed in Nov 28, 9:14 PM PST · ends Dec 3" (from
`Session.authAt` and the five-day cookie). Sign out.

**Every session.** "Ends sessions on every device, this one included." Sign
out everywhere, which asks in place: "Sign out on every device? This one too.
You will need your password to come back." Keep (focused) / Sign out
everywhere.

## 5. Preferences

The preferences already saved silently (`ApiPrefs`), made visible:

| Row | Control |
| --- | --- |
| Opens on | Terminal · Map · Screener (segmented) |
| Chart range | 1D … 5Y (segmented); "Also changes when you pick one on the chart" |
| 20-day mean | toggle |
| 200-day mean | toggle |

"Reset to Meridian's defaults" under them. A change saves as the toolbar's do;
a failed save is allowed to be quiet, as preferences are today.

## 6. Lists and notes

- **Watchlists · 2 of 2** on Free, **n of 10** on Plus (owner, 4 December
  2026; fifty names each on both): each list, its count, "opens first" on the
  active one, and the rail's rename (`PencilSimple`) and delete (`Trash`)
  icons, with no delete on the last list (`design/notes.md`, "Decided in the
  same round").
- **After Plus ends, nothing is deleted** (owner, 7 December 2026): lists 3–10
  are kept and listed behind the lock with their names and counts, never their
  symbols (`ApiLockedList`); they can be deleted, not edited, and renewing opens
  them as they were. The open two are the first two in stored order. Notes are
  kept the same way: listed with counts and dates, their text withheld, new
  notes and edits refused, deletes allowed (#357, #362).
- **Notes**: every name with notes, its latest note's first line with its tag,
  the date and the count; a row opens the name on its Notes tab
  (`design/notes.md` §7).

## 7. Your data

**Download your data** gives `meridian-account-YYYY-MM-DD.json`: the profile,
the preferences, every list and every note, in the wire's own shapes, plus one
CSV per list (a header and a symbol a line). **Locked data included, always**
(owner, 7 December 2026): after Plus ends the download still holds lists 3–10
with their symbols and every note's text — the export reads the store, never
`/api/me`'s trimmed view (`exportAccount`, pinned by a test). Done: "meridian-account-2026-11-29.json
· your profile, preferences, 2 lists and 7 notes."

**Delete account** asks in place, not in a dialog over the page:

- What is erased: "2 watchlists, 14 names · 7 notes · your preferences and sign-in".
- "Market data is not yours to delete and stays as it is."
- "Download your data first" as a link.
- A field: "Type your email to confirm". Delete stays disabled until it matches.
- Keep my account (focused) / Delete account.

Done, on the signed-out terminal: "Your account is deleted. Everything in
Meridian is still open to you without one." If billing is ever on, the
existing order holds: billing is cancelled first and may fail the delete
(`DELETE /api/me`).

## 8. Sign-up

"Full name" becomes "Name · optional" with the
placeholder "What should we call you?". The aside under the form stays true as
is. The new-account seed from this browser's list is `design/notes.md`.

## 9. Mail and the action link

Identity Platform sends every account mail (reset, confirm, change email,
undo) and links each to **one** action URL per project, which is `/reset`
today. That page reads `oobCode` and ignores `mode`, so it would try to use a
confirmation code as a reset code. The action page therefore dispatches on
`mode`:

| `mode` | Shows |
| --- | --- |
| `resetPassword` | the existing new-password form |
| `verifyEmail` | "Email confirmed." and a link back |
| `verifyAndChangeEmail` | "Your email is now ada@analytical.engine." (or the failure line in §4) |
| `recoverEmail` | "Your email change was undone. Your email is ada@desk.com again." and a nudge to change the password |

Recommended: a new route `/account/action` becomes the action URL, and `/reset`
keeps working by redirecting to it with its query, so mails already sent still
land. Mail text and the action URL are set in the Identity Platform console,
which `SETUP.md` should list.

## 10. States

| State | What shows |
| --- | --- |
| Loading | The page's rows as skeletons; the navigation works at once |
| A read failed | Scoped to the section: "Your account did not load." · Retry |
| A save failed | The row keeps what was typed: "Not saved. Try again." |
| Wrong current password | "That password is incorrect", on the field; never says more |
| Too many attempts | The throttle's own words, as sign-in shows them |
| Signed out | Redirect to `/signin`, back after |

Nothing animates in; a section change is a scroll, not a transition.

## 11. Server and wire

New operations in `lib/server/accounts/index.ts`, each behind a write's
`checkRevoked`:

- `POST /api/me/password` `{ current?, next }`: re-auth if due (sign in with
  `current` to get an ID token), check `next` against the form's rule, then
  Identity Platform `accounts:update`, then `revokeSessions` and a fresh cookie
  for this session. Wrong password: 401 with the sign-in failure's wording.
- `POST /api/me/email` `{ current?, email }`: re-auth if due, then
  `accounts:sendOobCode` with `VERIFY_AND_CHANGE_EMAIL`. Always 204.
- `POST /api/me/email/verify`: `sendOobCode` with `VERIFY_EMAIL`, throttled
  to once a minute. Always 204. Without a password at hand, the ID token comes
  from a custom token minted by the Admin SDK and exchanged server-side;
  measure that before building on it.
- `POST /api/auth/action` `{ mode, oobCode }`: applies a confirm, change or
  undo code (`accounts:update` with `oobCode`) and returns what the page shows.
- `GET /api/me/export`: the JSON download, `private, no-store`.
- `ApiUser` gains `passwordUpdatedAt?` and `authAt`; `ApiPrefs` is unchanged.

`Identity` gains `changePassword`, `requestEmailChange`, `sendVerification`
and `applyActionCode`; the `memory` driver implements each (codes held in
memory, mail logged to the console in dev), as it does `sendPasswordReset`.
Every failure keeps to the rule that no answer may tell an address with an
account from one without.

## 12. Phasing

1. The page shell, Profile, Preferences, Sign out everywhere and Delete, which
   need no new server operation.
2. Download your data (`/api/me/export`).
3. The action page and its `mode` dispatch, with `/reset` redirecting.
4. Change password.
5. Confirm email and change email.
6. Lists and notes (after the two-watchlists and notes work).
7. Optional name at sign-up.
