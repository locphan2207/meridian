# `backend/src/http/`

The transport layer: everything about being an HTTP service that is not about
accounts.

| File | Holds |
| --- | --- |
| `router.ts` | Method + path matching. 405 with `Allow` is separate from 404. |
| `context.ts` | `Ctx` — what a handler is handed. Types only. |
| `request.ts` | JSON body parsing with a cap, the bearer token, the client address. |
| `respond.ts` | `json`, `noContent`, `HttpError` and the constructors for each status. |
| `cookies.ts` | The session cookie's attributes, in one place. |
| `cors.ts` | The origin allowlist, the preflight, and the CSRF check. |
| `rate-limit.ts` | Fixed windows over an in-process map. |

## Statuses this service uses, and what each one means to a client

| Status | Means | The client should |
| --- | --- | --- |
| `400` | The request is malformed — bad JSON, wrong content type. | Fix the caller. |
| `401` | No session, or the credentials were wrong. | Show the sign-in screen. |
| `403` | Authenticated, but this request is not allowed. In practice: an origin we do not recognise. | Nothing — this is a bug or an attack. |
| `404` | No such route, or no such row *of yours*. | Reconcile: your list and the server's have diverged. |
| `405` | Right path, wrong method. `Allow` names the ones that work. | Fix the caller. |
| `409` | Conflicts with what is stored — email taken, symbol already listed. | Show the sentence under the field. |
| `422` | Parsed fine, values are wrong. `field` names which. | Mark that input. |
| `429` | Too many attempts. `Retry-After` is in seconds. | Back off for exactly that long. |

`400` and `422` are deliberately not the same: one is a bug in the caller, the
other is something to show the person filling in the form.

## `field` and `code`

An error body may carry both. `field` is for the UI — which input to mark —
and `code` is for the client's own branching, so it never has to match on
prose. The sentence in `error` is written to be rendered verbatim.

## Two locks on the same door

A cookie is attached to a cross-site request automatically, which is what CSRF
is. Two things stop it:

1. **Every write requires `Content-Type: application/json`**, which a
   cross-site `<form>` cannot send. That forces a preflight, and the preflight
   is answered only for origins on the allowlist.
2. **Any write carrying an `Origin` must carry a known one.** `SameSite=Lax` is
   not enough on its own here, because the app and this service are same-site by
   design — different ports on one host.

The origin check runs once in `app.ts` for every non-safe method, so no route
can forget it — including signup and login, where the attack is not reading
anything but logging a victim into an account that is not theirs.

A request with **no** `Origin` header passes: no browser sent it, and the session
token is doing the authenticating. Requiring one would break every non-browser
caller and defend against nothing, since a cross-site page cannot set the header
in the first place.
