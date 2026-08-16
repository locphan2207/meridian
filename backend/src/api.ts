/**
 * The wire contract between this service and whatever holds an account open.
 *
 * It is the counterpart to `src/lib/data/api.ts` one directory up, and it is
 * deliberately a *copy of a shape rather than a shared import*: the two halves
 * are separate processes with separate builds, and a type reaching across that
 * boundary would tie the app's build graph to this one. The one thing that must
 * not drift is the failure shape, so `ApiError` is byte-identical to the app's
 * — its `isApiError` guard reads a response from here without a second branch.
 *
 * ## Rules the shapes here follow
 *
 * 1. **Never echo a secret.** No shape in this file carries a password, a
 *    password hash, or a session token. The token exists in exactly two places:
 *    the `Set-Cookie` header that issues it, and the row that stores its hash.
 *
 * 2. **Timestamps are ISO 8601 strings.** They are stored as epoch
 *    milliseconds, because that is what arithmetic on an expiry wants, and
 *    rendered as `2026-08-16T09:41:22.000Z`, because that is the only
 *    unambiguous way to put an instant in JSON.
 *
 * 3. **Absent means absent.** Same rule as the market API: an optional field
 *    that is missing means there is none — `defaultSymbol` is absent for an
 *    account that has not pinned one, never the empty string.
 */

/* ---- Failure ------------------------------------------------------------ */

/**
 * What every route returns instead of data.
 *
 * `error` is a sentence, because it is rendered — under a form field or in the
 * status line. `field` names the input to mark when the sentence is about one,
 * which is the difference between "Email is already registered" appearing under
 * the email box and appearing as a banner over a form that looks fine. `code`
 * is the machine-readable half, so a client can branch without matching prose.
 */
export interface ApiError {
	error: string;
	status?: number;
	/** Machine-readable reason, e.g. `email_taken`, `bad_credentials`. */
	code?: string;
	/** The offending input, when there is one: `email`, `password`, `symbol`. */
	field?: string;
}

/* ---- Identity ----------------------------------------------------------- */

/** An account as its owner sees it. Never carries credentials. */
export interface ApiUser {
	id: string;
	/** As typed at signup — `Ada@Desk.com`. Matching is done on a lowercased copy. */
	email: string;
	fullName: string;
	/** Uppercase initials, one or two letters. The rail's avatar reads this. */
	initials: string;
	createdAt: string;
	/** Last time the password was changed. Shown on the security panel. */
	passwordChangedAt: string;
}

/**
 * One signed-in device, for the "where you're signed in" list.
 *
 * `userAgent` is stored verbatim rather than parsed into "Chrome on macOS": the
 * parse is a guess, and a wrong guess on a security screen is worse than a long
 * string. `current` marks the session making the request, which is the one row
 * that must not be revoked by accident.
 */
export interface ApiSession {
	id: string;
	createdAt: string;
	lastSeenAt: string;
	expiresAt: string;
	userAgent?: string;
	ip?: string;
	current: boolean;
}

/* ---- Settings ----------------------------------------------------------- */

/** Where signing in lands, and which tab the workspace switcher shows. */
export type ApiView = 'terminal' | 'map' | 'screener';

/** Mirrors `BAR_RANGES` in the app's own contract. */
export type ApiRange = '1D' | '5D' | '1M' | '3M' | '6M' | '1Y' | '5Y';

/** Mirrors `TABS` in `state/terminal.svelte.ts`. */
export type ApiDrawerTab = 'overview' | 'signals' | 'sentiment' | 'chain' | 'news';

/**
 * The preferences an account carries between browsers.
 *
 * Every field here corresponds to something the terminal already lets you
 * choose and then forgets on reload. Nothing was invented to fill the screen: a
 * setting the UI cannot act on is a promise the product does not keep.
 */
export interface ApiSettings {
	/** Which workspace a fresh sign-in opens. */
	defaultView: ApiView;
	/** Symbol the terminal opens on. Absent means "the first on the watchlist". */
	defaultSymbol?: string;
	/** The chart's range chip. */
	chartRange: ApiRange;
	/** Which drawer tab is open when a symbol is opened. */
	drawerTab: ApiDrawerTab;
	/** The option chain's greek columns. */
	showGreeks: boolean;
	/**
	 * Whether to hold a websocket when a streaming key is present. Off means the
	 * poll, which is a slower feed and not a lesser one — see the app's README.
	 */
	streamWhenAvailable: boolean;
	/** Seconds between polls when not streaming. The app's own default is 20. */
	refreshSeconds: number;
	updatedAt: string;
}

/**
 * A settings write. Every field optional — a `PATCH` carrying one key changes
 * one preference and leaves the rest alone.
 *
 * `defaultSymbol: null` is how a client *clears* the pinned symbol, and is the
 * one place in this contract where null is meaningful rather than sloppy:
 * omitting the key means "don't touch it", and there would otherwise be no way
 * to say "there is none" in a patch.
 */
export interface ApiSettingsPatch {
	defaultView?: ApiView;
	defaultSymbol?: string | null;
	chartRange?: ApiRange;
	drawerTab?: ApiDrawerTab;
	showGreeks?: boolean;
	streamWhenAvailable?: boolean;
	refreshSeconds?: number;
}

/* ---- Watchlist ---------------------------------------------------------- */

/**
 * The rail, in order.
 *
 * Order is the whole point of the shape being an array rather than a set: the
 * rail renders top to bottom in the order the owner arranged, and a client that
 * sorted it would be overruling them.
 */
export interface ApiWatchlist {
	symbols: string[];
	/** ISO instant of the most recent add or reorder. Absent when the list is empty. */
	updatedAt?: string;
}

/* ---- Composite ---------------------------------------------------------- */

/**
 * Everything a client needs to render a signed-in shell, in one read.
 *
 * Signup, login and `GET /api/me` all answer with this, so the client has one
 * hydration path rather than three chained requests before the first paint.
 */
export interface ApiAccount {
	user: ApiUser;
	settings: ApiSettings;
	watchlist: ApiWatchlist;
}

/* ---- Requests ----------------------------------------------------------- */

export interface ApiSignup {
	fullName: string;
	email: string;
	password: string;
	/** "Keep me signed in". Absent is treated as false — the safer reading. */
	remember?: boolean;
}

export interface ApiLogin {
	email: string;
	password: string;
	remember?: boolean;
}

export interface ApiProfilePatch {
	fullName?: string;
	email?: string;
	/** Required when `email` is present. Changing the login is a credential change. */
	currentPassword?: string;
}

export interface ApiPasswordChange {
	currentPassword: string;
	newPassword: string;
	/**
	 * Keep other devices signed in. Defaults to false: the usual reason to change
	 * a password is that someone else might know the old one.
	 */
	keepOtherSessions?: boolean;
}

export interface ApiAccountDelete {
	password: string;
}
