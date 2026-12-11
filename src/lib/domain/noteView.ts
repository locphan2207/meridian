/**
 * What the shared note components (`lib/notes/`) decide, as pure functions:
 * the meta line's parts, the `#` suggestion, the search highlight and the tag
 * buttons' arrow keys. `domain/notes.ts` holds what a note *is* (the tags, the
 * edits, the move since); this file holds how one is *drawn*, so the
 * components stay wiring and every rule here is a Vitest case.
 * `design/notes.md`, sections 2, 5 and 6.
 */

import type { ApiNote, NoteBasis } from "$lib/data/api";
import { direction, monthDay, num, pct, readerClock } from "./format";
import {
  moveSince,
  NOTE_TAGS,
  type NoteTag,
  type TagEdit,
  type TagSpan,
} from "./notes";

/* ---- The meta line ------------------------------------------------------ */

/**
 * How each basis is worded after the price, as the header labels it. A live
 * quote takes no word: "at 352.40" is a price in the session.
 */
const BASIS_WORDS: Record<NoteBasis, string | undefined> = {
  live: undefined,
  close: "close",
  post: "after hours",
  pre: "pre-market",
  night: "overnight",
};

/**
 * One part of "at 341.00 close · since +4.28% · Meridian then: tilt bearish ·
 * about Nov 19". `label` is set in the line's grey; `value` in the value ink,
 * or for `since` in the gain or loss colour `direction` names.
 */
export type NoteMetaPart =
  | { kind: "at"; label: "at"; value: string }
  | { kind: "since"; label: "since"; value: string; direction: "up" | "down" }
  | { kind: "meridian"; label: "Meridian then:"; value: string }
  | { kind: "about"; label: "about"; value: string };

export interface NoteMetaOptions {
  /** Leave "since" out: the editor's "kept as saved" line shows the record alone. */
  since?: boolean;
  /** The reader's zone; the page passes none and the browser's is used. For tests. */
  timeZone?: string;
}

/**
 * The parts of a note's mono line, in order, with every absent part left out —
 * never a dash inside the line (absent means absent).
 *
 * - `at` needs a price; its basis word follows it when there is one.
 * - `since` needs a price and a headline (`moveSince`), signed.
 * - `Meridian then:` needs the stance word saved with the note.
 * - `about` is drawn only when the session the note is about is not the day it
 *   was written on the reader's clock — a note from the chart about a past day.
 *   The session date itself is never shifted for the reader's zone: it is New
 *   York's session, drawn as stored.
 */
export function noteMetaParts(
  note: Pick<ApiNote, "price" | "basis" | "meridian" | "about" | "writtenAt">,
  headline: number | undefined,
  options: NoteMetaOptions = {},
): NoteMetaPart[] {
  const parts: NoteMetaPart[] = [];
  if (isPrice(note.price)) {
    const word = note.basis ? BASIS_WORDS[note.basis] : undefined;
    parts.push({
      kind: "at",
      label: "at",
      value: word ? `${num(note.price)} ${word}` : num(note.price),
    });
  }
  if (options.since !== false) {
    const move = moveSince(note, headline);
    if (move)
      parts.push({
        kind: "since",
        label: "since",
        value: pct(move.pct),
        direction: direction(move.pct),
      });
  }
  const stance = note.meridian?.trim();
  if (stance)
    parts.push({ kind: "meridian", label: "Meridian then:", value: stance });
  if (
    ISO_DAY.test(note.about ?? "") &&
    note.about !== writtenDay(note.writtenAt, options.timeZone)
  ) {
    parts.push({ kind: "about", label: "about", value: monthDay(note.about) });
  }
  return parts;
}

function writtenDay(
  writtenAt: number | undefined,
  timeZone?: string,
): string | undefined {
  if (typeof writtenAt !== "number" || !Number.isFinite(writtenAt))
    return undefined;
  return readerClock(writtenAt, timeZone).date;
}

const ISO_DAY = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/;

const isPrice = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

/* ---- The `#` suggestion ------------------------------------------------- */

/** A tag being typed: the `#fragment` that ends at the caret, and the tags it could become. */
export interface TagQuery {
  /** Where the `#` is. */
  start: number;
  /** The caret: the end of the fragment. */
  end: number;
  /** What follows the `#`, as typed. */
  query: string;
  /** The tags that start with it, in the buttons' order. Never empty. */
  matches: NoteTag[];
}

/**
 * The fragment `#` begins just before the caret: a whole word's start (the
 * same look-behind a tag has, so `foo#bu` is not one), letters only after it.
 */
const FRAGMENT = /(?<![\p{L}\p{N}_])#(\p{L}*)$/u;

/**
 * Whether the caret sits at the end of a tag being typed, and which tags it
 * could become. `undefined` — the list is closed — when there is no `#` word
 * at the caret, when nothing starts with what was typed, when the next
 * character continues the word, or when a whole tag is already written: that
 * one has selected its button, and Enter should not be taken from the text.
 */
export function tagQuery(
  text: string,
  cursor: number = text.length,
): TagQuery | undefined {
  if (cursor < 0 || cursor > text.length) return undefined;
  const next = text[cursor];
  if (next !== undefined && /[\p{L}\p{N}_]/u.test(next)) return undefined;
  const m = FRAGMENT.exec(text.slice(0, cursor));
  if (!m) return undefined;
  const query = m[1];
  const lower = query.toLowerCase();
  if ((NOTE_TAGS as readonly string[]).includes(lower)) return undefined;
  const matches = NOTE_TAGS.filter((tag) => tag.startsWith(lower));
  if (!matches.length) return undefined;
  return { start: cursor - query.length - 1, end: cursor, query, matches };
}

/**
 * Completes the fragment as `tag`, with a space after it unless whitespace
 * already follows, and the caret after that space — so the reader keeps
 * typing. The new tag is the last, so it is the one that counts.
 */
export function completeTag(
  text: string,
  at: Pick<TagQuery, "start" | "end">,
  tag: NoteTag,
): TagEdit {
  const token = `#${tag}`;
  const after = text.slice(at.end);
  const gap = /^\s/.test(after) ? "" : " ";
  const head = text.slice(0, at.start) + token + gap;
  return { text: head + after, cursor: head.length + (gap ? 0 : 1) };
}

/* ---- The search highlight ----------------------------------------------- */

/** A piece of one span: marked where it matches the search, plain where not. */
export interface MarkRun {
  text: string;
  mark: boolean;
}

/**
 * The note's spans, each cut where it matches `query`, in any letter case. The
 * match is found in the whole text and its offsets applied to each span, so a
 * search that crosses a tag's edge ("out #bull") marks both halves. A blank
 * query, or one that is not there, leaves each span one plain run.
 */
export function markSpans(
  spans: readonly TagSpan[],
  query: string | undefined,
): { span: TagSpan; runs: MarkRun[] }[] {
  const q = query?.trim().toLowerCase();
  if (!q)
    return spans.map((span) => ({
      span,
      runs: [{ text: span.text, mark: false }],
    }));
  const whole = spans
    .map((s) => s.text)
    .join("")
    .toLowerCase();
  const hits: [number, number][] = [];
  for (
    let at = whole.indexOf(q);
    at !== -1;
    at = whole.indexOf(q, at + q.length)
  )
    hits.push([at, at + q.length]);
  return spans.map((span) => {
    const runs: MarkRun[] = [];
    let from = span.start;
    for (const [a, b] of hits) {
      const s = Math.max(a, span.start);
      const e = Math.min(b, span.end);
      if (s >= e) continue;
      if (s > from)
        runs.push({
          text: span.text.slice(from - span.start, s - span.start),
          mark: false,
        });
      runs.push({
        text: span.text.slice(s - span.start, e - span.start),
        mark: true,
      });
      from = e;
    }
    if (from < span.end)
      runs.push({ text: span.text.slice(from - span.start), mark: false });
    return { span, runs };
  });
}

/* ---- The tag buttons' keys ---------------------------------------------- */

/**
 * Where an arrow key moves focus in the radio group, wrapping at the ends;
 * Home and End go to the first and last. `undefined` for any other key.
 */
export function stepTag(
  index: number,
  key: string,
  count: number = NOTE_TAGS.length,
): number | undefined {
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return (index + 1) % count;
    case "ArrowLeft":
    case "ArrowUp":
      return (index - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return undefined;
  }
}
