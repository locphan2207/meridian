// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { Session } from '$lib/server/accounts/ports';
import type { PreviewGrant } from '$lib/server/billing/preview';

declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			/**
			 * The verified session, or `null`. Set by `hooks.server.ts` on every
			 * request, so a route never reads the cookie itself.
			 *
			 * `null` is an ordinary state rather than an error: the terminal is
			 * public, and only the `/api/me` routes require an account.
			 */
			session: Session | null;
			/**
			 * The request carries the X poster's `POSTER_TOKEN` on a GET or HEAD
			 * (`lib/server/billing/poster.ts`). Entitles the four market Plus
			 * features and nothing else; set by `hooks.server.ts` on every request.
			 */
			poster: boolean;
			/**
			 * The owner's preview of Plus without Stripe (`PLUS_PREVIEW`,
			 * `lib/server/billing/preview.ts`): set only for a signed-in account
			 * the switch names, with a verified address; `null` for everyone else.
			 * Kept when the state is Visitor, where `session` is `null`.
			 */
			preview: PreviewGrant | null;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
