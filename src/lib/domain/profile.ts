/**
 * The company profile on the Overview tab — which of an upstream's statements
 * is the current one, and what a date is precise to.
 *
 * Four upstreams, each authoritative for what it publishes (`server/profile.ts`
 * reads them): the website the company gives Nasdaq; the business address it
 * files with the SEC; Wikidata for what neither publishes — inception,
 * founders, chief executive, headcount and the logo on Wikimedia Commons; and
 * the lead of the English Wikipedia article that Wikidata entity links to,
 * for the summary.
 *
 * ## Wikidata keeps history, and that is the trap
 *
 * A Wikidata property is a list of statements, not a value. Intel's chief
 * executive (P169) is nine statements: Robert Noyce 1968–1975, Gordon Moore,
 * Andy Grove … Pat Gelsinger 2021–2024, and Michelle Johnston Holthaus with no
 * dates at all — she was interim co-CEO for three months. Its current CEO,
 * Lip-Bu Tan, is not there. A reader of "the first statement", or of "the one
 * with no end date", would print Noyce or Holthaus as Intel's CEO, and both are
 * wrong in a way nobody on the page could catch.
 *
 * So a statement is only *current* when the data says so (`current` below):
 *
 * - it has not ended (no end time, or one still in the future), and
 * - it is marked preferred, or it has a start time that is not in the future;
 * - no other statement starts after it — a successor that has since ended
 *   still means this one is stale, whatever its missing end time says;
 * - among several, the latest start wins.
 *
 * For the CEO that is the whole rule, so Intel's answer is *absent*: none of
 * the nine can be established as current, and an em dash is true where a
 * name would not be. HQ and the logo also accept a statement that is the only
 * undated one left, since those properties are usually one value with no
 * dates to give; a headcount needs its point in time (P585), and the latest
 * one is the figure.
 *
 * ## Precision
 *
 * Wikidata stores every date as a full timestamp and says separately what it
 * is precise to: JPMorgan's inception is `1968-01-01T00:00:00Z` at year
 * precision, which is "1968", not the first of January. `partialDate` keeps
 * exactly the parts the precision covers.
 */

/** One Wikidata statement, as `server/sources/wikidata.ts` reduces a SPARQL row. */
export interface Statement {
  /** The property, e.g. `P169`. */
  prop: string;
  /** The value: an entity id, a literal, or a Commons file URL. */
  value: string;
  /** The value's label, when the value is an entity and it has one. */
  label?: string;
  preferred: boolean;
  /** A time value's own timestamp and precision (P571). */
  time?: string;
  precision?: number;
  /** Qualifiers: start time (P580), end time (P582), point in time (P585). ISO timestamps. */
  start?: string;
  end?: string;
  pointInTime?: string;
}

/* ---- Reading a SPARQL answer ------------------------------------------------ */

export interface Term {
  type: string;
  value: string;
  "xml:lang"?: string;
}

export interface SparqlResults {
  results?: { bindings?: Record<string, Term | undefined>[] };
}

const ENTITY = /^http:\/\/www\.wikidata\.org\/entity\/(Q\d+)$/;

/**
 * The one entity the keys name, CIK before ticker; absent when either key
 * names two.
 */
export function entityOf(
  results: SparqlResults | null | undefined,
): string | undefined {
  const rows = results?.results?.bindings ?? [];
  for (const by of ["cik", "ticker"]) {
    const ids = new Set(
      rows
        .filter((r) => r.by?.value === by)
        .map((r) => r.c?.value.match(ENTITY)?.[1])
        .filter(Boolean),
    );
    if (ids.size === 1) return [...ids][0];
    if (ids.size > 1) return undefined;
  }
  return undefined;
}

const ARTICLE = /^https:\/\/en\.wikipedia\.org\/wiki\/(.+)$/;

/**
 * The title of the English Wikipedia article the entity's sitelink names, as
 * the entity query carries it — `Apple Inc.`, from
 * `https://en.wikipedia.org/wiki/Apple_Inc.` — or absent when it has none.
 */
export function articleOf(
  results: SparqlResults | null | undefined,
  id: string,
): string | undefined {
  for (const r of results?.results?.bindings ?? []) {
    if (r.c?.value.match(ENTITY)?.[1] !== id) continue;
    const path = r.article?.value.match(ARTICLE)?.[1];
    if (!path) continue;
    try {
      return decodeURIComponent(path).replace(/_/g, " ");
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * SPARQL rows -> statements, grouped by property.
 *
 * One statement can be several rows (two start-time qualifiers, say), so rows
 * are folded by the statement node and its first value of each kept.
 */
export function statementsOf(
  results: SparqlResults | null | undefined,
): Map<string, Statement[]> {
  const byNode = new Map<string, Statement>();
  for (const r of results?.results?.bindings ?? []) {
    const node = r.st?.value;
    const prop = r.prop?.value.match(/(P\d+)$/)?.[1];
    const value = r.v?.value;
    if (!node || !prop || value === undefined) continue;
    const seen = byNode.get(node);
    if (seen) {
      seen.start ??= r.start?.value;
      seen.end ??= r.end?.value;
      seen.pointInTime ??= r.pit?.value;
      continue;
    }
    const precision = r.prec ? Number(r.prec.value) : undefined;
    byNode.set(node, {
      prop,
      value,
      ...(r.vLabel?.value ? { label: r.vLabel.value } : {}),
      preferred: /PreferredRank$/.test(r.rank?.value ?? ""),
      ...(r.t?.value ? { time: r.t.value } : {}),
      ...(precision !== undefined && Number.isFinite(precision)
        ? { precision }
        : {}),
      ...(r.start?.value ? { start: r.start.value } : {}),
      ...(r.end?.value ? { end: r.end.value } : {}),
      ...(r.pit?.value ? { pointInTime: r.pit.value } : {}),
    });
  }
  const out = new Map<string, Statement[]>();
  for (const s of byNode.values())
    out.set(s.prop, [...(out.get(s.prop) ?? []), s]);
  return out;
}

/* ---- Which statement is current ---------------------------------------------- */

const day = (iso: string | undefined): string | undefined =>
  iso?.match(/^\d{4}-\d{2}-\d{2}/)?.[0];

/**
 * The statements still in force on `today` (`YYYY-MM-DD`), most recent first.
 * See the module docblock for the rule.
 */
export function current(
  statements: readonly Statement[],
  today: string,
  { undated = false }: { undated?: boolean } = {},
): Statement | undefined {
  const live = statements.filter((s) => {
    const end = day(s.end);
    const start = day(s.start);
    return (!end || end > today) && (!start || start <= today);
  });
  const latestStart = (s: Statement) => day(s.start) ?? "";
  // A statement something else started after is stale, ended or not.
  const superseded = (s: Statement) => {
    const start = day(s.start) ?? "";
    // …by a successor that has begun: an announced one has not superseded anybody yet.
    return statements.some((o) => {
      const next = day(o.start) ?? "";
      return o !== s && next > start && next <= today;
    });
  };

  const preferred = live.filter((s) => s.preferred);
  let pool = preferred.length
    ? preferred
    : live.filter((s) => s.start && !superseded(s));
  if (!pool.length && undated) {
    const bare = live.filter((s) => !s.start && !superseded(s));
    if (bare.length === 1) pool = bare;
  }
  if (!pool.length) return undefined;

  const sorted = [...pool].sort((a, b) =>
    latestStart(b).localeCompare(latestStart(a)),
  );
  const [first, second] = sorted;
  // Two equally current statements with different values say nothing about which.
  if (
    second &&
    latestStart(second) === latestStart(first) &&
    second.value !== first.value
  )
    return undefined;
  return first;
}

/**
 * A Wikidata time at the precision it was given: 9 is a year, 10 a month, 11 a
 * day. Coarser than a year, or before the common era, is absent — "the 19th
 * century" is not a founding date the identity line can print.
 */
export function partialDate(
  time: string | undefined,
  precision: number | undefined,
): string | undefined {
  const m = time?.match(/^\+?(\d{4})-(\d{2})-(\d{2})/);
  if (!m || precision === undefined || precision < 9) return undefined;
  const [, y, mo, d] = m;
  if (precision === 9) return y;
  if (precision === 10) return `${y}-${mo}`;
  return `${y}-${mo}-${d}`;
}

/**
 * When the company was founded (P571).
 *
 * The preferred statement, else the one every statement agrees on. Walmart
 * has two — 1962, the first store, and 1969, the incorporation — and
 * JPMorgan two more, 1968 and 2000; with neither preferred, there is no
 * answer to "founded" that is not a choice someone made on the reader's
 * behalf, so it is absent.
 */
export function inceptionOf(
  statements: readonly Statement[],
): string | undefined {
  const dated = statements
    .map((s) => ({ s, date: partialDate(s.time, s.precision) }))
    .filter((d): d is { s: Statement; date: string } => d.date !== undefined);
  const preferred = dated.filter((d) => d.s.preferred);
  const pool = preferred.length ? preferred : dated;
  const dates = new Set(pool.map((d) => d.date));
  return dates.size === 1 ? [...dates][0] : undefined;
}

/** A label that is really an id or a blank node: the label service's answer for "none in this language". */
const unnamed = (label: string | undefined): boolean =>
  !label ||
  /^Q\d+$/.test(label) ||
  /^https?:\/\//.test(label) ||
  /^_:/.test(label);

/** The founders (P112) that have a name, deduplicated, in label order. */
export function foundersOf(
  statements: readonly Statement[],
): string[] | undefined {
  const names = [
    ...new Set(
      statements.map((s) => s.label).filter((l): l is string => !unnamed(l)),
    ),
  ].sort();
  return names.length ? names : undefined;
}

export interface Ceo {
  name: string;
  /** The year the term began, when the statement carries a start. */
  since?: number;
}

/** The current chief executive (P169), or absent when it cannot be established. Never a past one. */
export function ceoOf(
  statements: readonly Statement[],
  today: string,
): Ceo | undefined {
  const s = current(statements, today);
  if (!s || unnamed(s.label)) return undefined;
  const year = Number(day(s.start)?.slice(0, 4));
  return {
    name: s.label!,
    ...(Number.isFinite(year) && year > 0 ? { since: year } : {}),
  };
}

/** The headquarters city (P159) by Wikidata, for a listing the SEC has no address for. */
export function wikidataPlaceOf(
  statements: readonly Statement[],
  today: string,
): string | undefined {
  const s = current(statements, today, { undated: true });
  return s && !unnamed(s.label) ? s.label : undefined;
}

export interface Headcount {
  count: number;
  /** The year of the point in time the figure is for. */
  asOf: string;
}

/**
 * The latest headcount (P1128) by its point in time (P585). A figure with no
 * point in time is a number without a date, and is not shown.
 */
export function employeesOf(
  statements: readonly Statement[],
): Headcount | undefined {
  const dated = statements
    .map((s) => ({ s, at: day(s.pointInTime), n: Number(s.value) }))
    .filter((d) => d.at && Number.isFinite(d.n) && d.n > 0)
    .sort(
      (a, b) =>
        b.at!.localeCompare(a.at!) ||
        Number(b.s.preferred) - Number(a.s.preferred),
    );
  const top = dated[0];
  return top ? { count: top.n, asOf: top.at!.slice(0, 4) } : undefined;
}

export interface LogoFile {
  /** The Commons file name, `Intel logo 2023.svg`. */
  file: string;
  /** Its page on Commons, which carries the licence. */
  page: string;
}

const FILE_PATH =
  /^https?:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\/(.+)$/;

/** The current logo (P154), as a Commons file and its page. */
export function logoOf(
  statements: readonly Statement[],
  today: string,
): LogoFile | undefined {
  const s = current(statements, today, { undated: true });
  const m = s?.value.match(FILE_PATH);
  if (!m) return undefined;
  let file: string;
  try {
    file = decodeURIComponent(m[1]);
  } catch {
    return undefined;
  }
  if (!isImageName(file)) return undefined;
  return {
    file,
    page: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, "_"))}`,
  };
}

/* ---- The filed address ------------------------------------------------------ */

/** The business address in the SEC's submissions record, as it spells it. */
export interface FiledAddress {
  city?: string | null;
  /** A US state's two letters; null for a foreign filer. */
  stateOrCountry?: string | null;
  /** The country's name, for a foreign filer. */
  country?: string | null;
  isForeignLocation?: number | null;
}

/** `SANTA CLARA` -> `Santa Clara`, `MCLEAN` -> `McLean`, `ST. LOUIS` -> `St. Louis`. */
export function placeCase(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(
      /(^|[\s\-'.(])([a-z])/g,
      (_, sep: string, c: string) => sep + c.toUpperCase(),
    )
    .replace(/\bMc([a-z])/g, (_, c: string) => `Mc${c.toUpperCase()}`);
}

/**
 * Where the company says it is, from the address it files: `Santa Clara, CA`,
 * `Hsinchu, Taiwan`.
 *
 * Only for a filer with an industry code. A trust like SPY files too, but its
 * address is its administrator's — `11 Wall Street, c/o NYSE Euronext` — and
 * that is not where a fund is headquartered, because a fund is not anywhere.
 */
export function filedPlaceOf(
  address: FiledAddress | null | undefined,
  sic: string | null | undefined,
): string | undefined {
  if (!sic?.trim() || !address?.city?.trim()) return undefined;
  const city = placeCase(address.city);
  if (
    address.isForeignLocation ||
    !address.stateOrCountry ||
    !/^[A-Z]{2}$/.test(address.stateOrCountry)
  ) {
    return address.country?.trim()
      ? `${city}, ${address.country.trim()}`
      : city;
  }
  return `${city}, ${address.stateOrCountry}`;
}

/* ---- Wikipedia's lead ------------------------------------------------------- */

/**
 * What Wikipedia's REST `page/summary/{title}` answers, as far as it is read.
 * `type` is `standard` for an article, `disambiguation` for a list of
 * meanings, and `no-extract` or `mainpage` for things that are neither.
 */
export interface WikipediaSummary {
  type?: string;
  title?: string;
  /** The Wikidata entity the page is the article for, `Q248`. */
  wikibase_item?: string;
  /** The lead's first paragraph as plain text, pronunciation parentheticals already removed. */
  extract?: string;
  content_urls?: { desktop?: { page?: string } };
}

export interface WikipediaLead {
  /** The lead, as Wikipedia has it, with only its spacing collapsed. */
  text: string;
  /** The article's canonical title — the redirect's target, when it was one. */
  title: string;
  /** Its page, for the attribution line. */
  url: string;
}

/**
 * The summary, from the article the entity's own sitelink names — or absent.
 *
 * Absent when the page is not an article (a disambiguation page, Mercury
 * being the case: "Mercury most commonly refers to: …"), when it has no
 * extract, and when the page the title now lands on is another entity's
 * article: a sitelink that has become a redirect into a parent company's
 * page would otherwise put the parent's lead under the child's name. The
 * text is not edited — Wikipedia's summary already drops the pronunciation
 * parenthetical from the first sentence, and anything more would be
 * rewriting a licensed text — beyond collapsing its whitespace.
 */
export function leadOf(
  summary: WikipediaSummary | null | undefined,
  entity: string,
): WikipediaLead | undefined {
  if (!summary || summary.type !== "standard") return undefined;
  if (summary.wikibase_item !== entity) return undefined;
  const text = summary.extract?.replace(/\s+/g, " ").trim();
  const title = summary.title?.trim();
  const url = summary.content_urls?.desktop?.page;
  if (!text || !title || !url || !ARTICLE.test(url)) return undefined;
  return { text, title, url };
}

/* ---- The logo's bytes -------------------------------------------------------- */

export type ImageType =
  | "image/svg+xml"
  | "image/png"
  | "image/jpeg"
  | "image/gif"
  | "image/webp";

const EXTENSIONS: Record<string, ImageType> = {
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

/** Whether a Commons file name is one of the image types the logo route serves. */
export function isImageName(file: string): boolean {
  return extensionType(file) !== undefined;
}

function extensionType(file: string): ImageType | undefined {
  return EXTENSIONS[file.split(".").pop()?.toLowerCase() ?? ""];
}

/**
 * What a body actually is, read from its first bytes, when that agrees with
 * the file's name — and absent otherwise.
 *
 * Neither the name nor the upstream's header alone decides it: a page
 * served at a `.png` path would be sent back as an image the browser then
 * sniffs. The bytes have to be the type the name says.
 */
export function imageTypeOf(
  bytes: Uint8Array,
  file: string,
): ImageType | undefined {
  const named = extensionType(file);
  if (!named) return undefined;
  const at = (i: number) => bytes[i];
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...bytes.subarray(from, to));
  let sniffed: ImageType | undefined;
  if (at(0) === 0x89 && ascii(1, 4) === "PNG") sniffed = "image/png";
  else if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff)
    sniffed = "image/jpeg";
  else if (ascii(0, 4) === "GIF8") sniffed = "image/gif";
  else if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP")
    sniffed = "image/webp";
  else {
    // TextDecoder drops a byte-order mark. The root element has to be
    // `<svg>`: a page that merely contains one is a page.
    const head = new TextDecoder()
      .decode(bytes.subarray(0, 4096))
      .replace(
        /^(\s*(<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE\s+svg[^>]*>))*\s*/i,
        "",
      );
    if (/^<svg[\s>]/i.test(head)) sniffed = "image/svg+xml";
  }
  return sniffed === named ? sniffed : undefined;
}

/* ---- On screen --------------------------------------------------------------- */

/** How much of a description the block shows before "More". */
export const EXCERPT_CHARS = 260;

/**
 * The opening of a description, cut at a sentence or word boundary at most
 * `limit` characters in — or the whole of it, when it is that short. Cut by
 * characters rather than clamped by lines so "More" appears exactly when
 * there is more, at every width.
 */
export function excerptOf(
  text: string,
  limit = EXCERPT_CHARS,
): { text: string; cut: boolean } {
  if (text.length <= limit) return { text, cut: false };
  const head = text.slice(0, limit);
  const sentence = head.match(/^.*[.!?](?=\s)/)?.[0];
  if (sentence && sentence.length >= limit * 0.5)
    return { text: sentence, cut: true };
  const word = head.replace(/\s+\S*$/, "").replace(/[\s,;:–—-]+$/, "");
  return { text: `${word}…`, cut: true };
}

/** `https://www.intel.com/` -> `intel.com`. Absent for anything that is not a web address. */
export function hostOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
    return u.hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
}
