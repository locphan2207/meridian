/**
 * Whether a component is being drawn for a Plus screenshot (`/dev/plus-shots`,
 * from `data/samples.ts`). A component that would ask the network for
 * something of its own — a member's portrait — asks this first, so a capture
 * makes no request and a made-up member has initials only.
 */
import { getContext, setContext } from 'svelte';

const KEY = Symbol('plus-sample');

/** Called by the capture route, once, above the feature it draws. */
export function markSample(): void {
	setContext(KEY, true);
}

export function inSample(): boolean {
	return getContext<boolean | undefined>(KEY) === true;
}
