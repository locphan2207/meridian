/**
 * Pure geometry and label derivations for the Liquid Glass navigation capsule
 * docks — desktop vertical `NavRail.svelte` (#515) and mobile horizontal
 * `BottomTabs.svelte` (#521).
 *
 * Kept free of Svelte and DOM imports so route matching, active sliding-lens
 * offsets, and Plus lock tooltip/accessibility copy are unit-tested directly.
 */

/** Circular destination button diameter inside the vertical desktop capsule, in CSS px. */
export const NAV_ITEM_SIZE_PX = 40;

/** Vertical gap between adjacent circular destination buttons in the desktop capsule, in CSS px. */
export const NAV_ITEM_GAP_PX = 4;

/** Circular destination touch-target diameter inside the horizontal mobile capsule, in CSS px. */
export const DOCK_ITEM_SIZE_PX = 44;

/** Horizontal gap between adjacent circular destination buttons in the mobile capsule, in CSS px. */
export const DOCK_ITEM_GAP_PX = 6;

export interface NavMatchItem {
	readonly match: string;
}

/**
 * Index (`0..items.length - 1`) of the destination matching `pathname`, or `-1`
 * on non-destination routes (`/plus`, `/account`, `/welcome`) where the active
 * sliding glass lens hides rather than falsely marking a view.
 */
export function activeNavIndex(pathname: string, items: readonly NavMatchItem[]): number {
	if (!pathname) return -1;
	for (let i = 0; i < items.length; i += 1) {
		const { match } = items[i];
		if (match && pathname.startsWith(match)) return i;
	}
	return -1;
}

/**
 * Axis offset (`translateY` in desktop `NavRail`, `translateX` in mobile
 * `BottomTabs`) in CSS pixels for the sliding active lens inside the capsule.
 * Safely clamps negative or non-finite indices (`-1` when no destination is
 * active) to `0` while CSS hides the lens via opacity.
 */
export function navLensOffsetPx(
	index: number,
	itemSize: number = NAV_ITEM_SIZE_PX,
	itemGap: number = NAV_ITEM_GAP_PX
): number {
	if (!Number.isFinite(index) || index <= 0) return 0;
	const size = Number.isFinite(itemSize) && itemSize > 0 ? itemSize : 0;
	const gap = Number.isFinite(itemGap) && itemGap > 0 ? itemGap : 0;
	return Math.floor(index) * (size + gap);
}

/** Floating hover/focus pill tooltip copy for a destination button. */
export function navTooltipText(label: string, locked: boolean): string {
	return locked ? `${label} (Plus)` : label;
}

/** Screen-reader `aria-label` copy for a destination button. */
export function navAriaLabel(label: string, locked: boolean): string {
	return locked ? `${label}, Plus` : label;
}
