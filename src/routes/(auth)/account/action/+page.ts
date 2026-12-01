import { error } from '@sveltejs/kit';
import { actionMode } from '$lib/domain/accountAction';
import type { PageLoad } from './$types';

/**
 * Where every account mail's link lands (#324), dispatched on `mode`.
 *
 * Identity Platform appends `mode`, `oobCode`, `apiKey` and `lang`; the first
 * two are read. A missing or unknown mode is a 404 — not a guess at a reset.
 */
export const load: PageLoad = ({ url }) => {
	const mode = actionMode(url.searchParams.get('mode'));
	if (!mode) error(404, 'That is not a link Meridian sends.');
	return { mode, code: url.searchParams.get('oobCode') ?? '' };
};
