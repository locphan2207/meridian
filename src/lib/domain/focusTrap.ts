/**
 * Where Tab goes inside a modal panel (#248).
 *
 * The search panel is `aria-modal`, so Tab and Shift+Tab cycle through its own
 * controls and never reach the page under the scrim. `at` is the index of the
 * focused control among the panel's `count` focusable ones, or -1 when focus
 * is somewhere else (the scrim, the body): forward then lands on the first,
 * back on the last. Answers `undefined` when the panel has nothing to focus,
 * so the caller leaves the key alone rather than inventing a target.
 */
export function trapStep(at: number, count: number, back: boolean): number | undefined {
	if (count <= 0) return undefined;
	if (at < 0 || at >= count) return back ? count - 1 : 0;
	return (at + (back ? -1 : 1) + count) % count;
}
