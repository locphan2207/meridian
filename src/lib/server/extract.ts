/**
 * Fields out of an HTML document, by CSS selector, for the daily scrape
 * (`server/scrape.ts`).
 *
 * ## Why node-html-parser
 *
 * It parses without a DOM, in plain Node, with two small dependencies
 * (`css-select` for the selectors and `entities` for decoding) and no network
 * code. cheerio would do the same job, but carries parse5, htmlparser2 and an
 * HTTP client of its own, which is a great deal of install for
 * `querySelectorAll` — and an HTTP client beside ours is one more way a
 * request could leave without the scraper's checks. The trade is a
 * forgiving parser rather than a spec-exact one; for picking text out of a
 * page that is the right side of it.
 *
 * ## What a field answers
 *
 * - The element's text, whitespace collapsed and trimmed — or, with `attr`,
 *   that attribute's value.
 * - With `all`, every match, in document order; without it, the first.
 * - **Nothing matched is `null`**, never `""` — the rule that holds
 *   everywhere: absent means absent. An element that matched but whose
 *   attribute is missing is absent too, and is dropped from an `all` list
 *   rather than standing in it as an empty string. Matches whose text is
 *   genuinely empty are kept as `""`, because they did match.
 * - A selector the parser cannot read is `BadSelector`, and the target's
 *   result is that error: the targets file wrote it, and only a change to
 *   the file can fix it.
 */

import { parse, type HTMLElement } from 'node-html-parser';
import type { FieldRule, FieldValue } from '$lib/domain/scrape';

export class BadSelector extends Error {
	constructor(
		readonly field: string,
		readonly selector: string
	) {
		super(`field "${field}": selector "${selector}" could not be parsed`);
		this.name = 'BadSelector';
	}
}

export function extractFields(html: string, fields: Record<string, FieldRule>): Record<string, FieldValue> {
	const root = parse(html, { comment: false, blockTextElements: { script: true, style: true, pre: true } });
	const out: Record<string, FieldValue> = {};
	for (const [name, rule] of Object.entries(fields)) {
		let matches: HTMLElement[];
		try {
			matches = rule.all ? root.querySelectorAll(rule.selector) : [root.querySelector(rule.selector)].filter(isElement);
		} catch {
			throw new BadSelector(name, rule.selector);
		}
		const values = matches.map((el) => valueOf(el, rule.attr)).filter((v): v is string => v !== undefined);
		out[name] = rule.all ? (values.length ? values : null) : (values[0] ?? null);
	}
	return out;
}

function valueOf(el: HTMLElement, attr: string | undefined): string | undefined {
	if (attr !== undefined) return el.getAttribute(attr) ?? undefined;
	return el.textContent.replace(/\s+/g, ' ').trim();
}

function isElement(el: HTMLElement | null): el is HTMLElement {
	return el !== null;
}
