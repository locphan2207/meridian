import { describe, expect, it } from "vitest";

import { treemap, type Rect } from "./treemap";

const FRAME: Rect = { x: 0, y: 0, w: 800, h: 500 };

const area = (r: Rect) => r.w * r.h;
const ratio = (r: Rect) => Math.max(r.w / r.h, r.h / r.w);

/** Do two rectangles share any interior? Rounding at a shared edge is not an overlap. */
function overlaps(a: Rect, b: Rect): boolean {
  const eps = 1e-6;
  return (
    a.x + a.w > b.x + eps &&
    b.x + b.w > a.x + eps &&
    a.y + a.h > b.y + eps &&
    b.y + b.h > a.y + eps
  );
}

describe("treemap", () => {
  const weights = [500, 250, 120, 60, 30, 20, 12, 8];
  const items = weights.map((value, i) => ({ id: `n${i}`, value }));
  const placed = treemap(items, (i) => i.value, FRAME);

  it("places every item exactly once", () => {
    expect(placed).toHaveLength(items.length);
    expect(new Set(placed.map((p) => p.item.id)).size).toBe(items.length);
  });

  it("gives each item area in proportion to its weight", () => {
    const total = weights.reduce((a, b) => a + b, 0);
    for (const { item, rect } of placed) {
      const expected = (item.value / total) * area(FRAME);
      expect(area(rect)).toBeCloseTo(expected, 4);
    }
  });

  it("covers the frame exactly — no gaps, no overlaps, nothing outside", () => {
    expect(placed.reduce((sum, p) => sum + area(p.rect), 0)).toBeCloseTo(
      area(FRAME),
      4,
    );

    for (const { rect } of placed) {
      expect(rect.x).toBeGreaterThanOrEqual(FRAME.x - 1e-6);
      expect(rect.y).toBeGreaterThanOrEqual(FRAME.y - 1e-6);
      expect(rect.x + rect.w).toBeLessThanOrEqual(FRAME.x + FRAME.w + 1e-6);
      expect(rect.y + rect.h).toBeLessThanOrEqual(FRAME.y + FRAME.h + 1e-6);
    }

    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        expect(overlaps(placed[i].rect, placed[j].rect)).toBe(false);
      }
    }
  });

  it("keeps tiles close to square — the point of squarifying", () => {
    // Slice-and-dice on this input gives the smallest item an aspect ratio of
    // about 60. Every tile here stays inside 4.
    for (const { rect } of placed) expect(ratio(rect)).toBeLessThan(4);
  });

  it("orders by weight: the largest item takes the largest rectangle", () => {
    const largest = placed.reduce((a, b) =>
      area(a.rect) > area(b.rect) ? a : b,
    );
    expect(largest.item.id).toBe("n0");
  });

  it("honours the frame origin", () => {
    const offset = treemap(items, (i) => i.value, {
      x: 40,
      y: 90,
      w: 200,
      h: 100,
    });
    for (const { rect } of offset) {
      expect(rect.x).toBeGreaterThanOrEqual(40 - 1e-6);
      expect(rect.y).toBeGreaterThanOrEqual(90 - 1e-6);
    }
  });

  it("drops weights it cannot draw rather than emitting empty rectangles", () => {
    const mixed = [
      { value: 10 },
      { value: 0 },
      { value: -4 },
      { value: NaN },
      { value: 6 },
    ];
    const out = treemap(mixed, (i) => i.value, FRAME);
    expect(out).toHaveLength(2);
    expect(out.every((p) => p.rect.w > 0 && p.rect.h > 0)).toBe(true);
  });

  it("answers nothing for an empty list or a frame with no area", () => {
    expect(treemap([], () => 1, FRAME)).toEqual([]);
    expect(
      treemap(items, (i) => i.value, { x: 0, y: 0, w: 0, h: 500 }),
    ).toEqual([]);
    expect(
      treemap(items, (i) => i.value, { x: 0, y: 0, w: 800, h: -1 }),
    ).toEqual([]);
  });

  it("handles a single item by handing it the whole frame", () => {
    const [only] = treemap([{ value: 7 }], (i) => i.value, FRAME);
    expect(only.rect).toEqual(FRAME);
  });

  it("stays exact on a long, lopsided tail", () => {
    // 500 names spanning four orders of magnitude, which is the real shape of
    // a market-cap ranking and where a naive layout accumulates a visible seam.
    const tail = Array.from({ length: 500 }, (_, i) => ({
      value: 4_000_000 / (i + 1) ** 1.4,
    }));
    const out = treemap(tail, (t) => t.value, FRAME);
    expect(out).toHaveLength(500);
    expect(out.reduce((sum, p) => sum + area(p.rect), 0)).toBeCloseTo(
      area(FRAME),
      3,
    );
  });
});
