import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache } from './cache';
import { UpstreamError } from './http';

/**
 * The statement and its segments are settled apart: these pin that a segment
 * read failing leaves the statement standing and is held for minutes, that a
 * bank is never read for segments, and that a column whose labels did not
 * arrive is drawn under the members' names and asked for again soon.
 */

const json = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const companyfacts = (s: string) => json(`../domain/fixtures/companyfacts/${s}.json`);
const segments = (s: string) => json(`../domain/fixtures/segments/${s}.json`);

const sec = {
	filerOf: vi.fn(),
	companyFacts: vi.fn(),
	filingFacts: vi.fn(),
	filingLabels: vi.fn()
};
vi.mock('./sources/sec', () => ({
	filerOf: (s: string) => sec.filerOf(s),
	companyFacts: (c: number) => sec.companyFacts(c),
	filingFacts: (c: number, a: string) => sec.filingFacts(c, a),
	filingLabels: (c: number, a: string, m: string[]) => sec.filingLabels(c, a, m)
}));

const { incomeStatement, ttlOf } = await import('./income');

const SIX_HOURS = 6 * 60 * 60_000;
const FIVE_MINUTES = 5 * 60_000;

beforeEach(() => {
	clearCache();
	for (const f of Object.values(sec)) f.mockReset();
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	sec.filerOf.mockImplementation(async (s: string) => ({ cik: 1, title: s }));
	sec.companyFacts.mockImplementation(async () => companyfacts('META'));
	sec.filingFacts.mockImplementation(async () => ({ facts: segments('META').facts }));
	sec.filingLabels.mockImplementation(async () => ({ 'us-gaap:ServiceOtherMember': 'Other revenue' }));
});

describe('incomeStatement — segments, settled', () => {
	it('META: the statement, its segments under the filer’s labels, held six hours', async () => {
		const r = await incomeStatement('META');
		expect(r.statement?.period).toBe('2026-09-30');
		expect(r.segments?.revenue.map((s) => s.label)).toEqual(['Family of Apps', 'Reality Labs']);
		expect(r.segments?.revenue[0].parts?.[1].label).toBe('Other revenue');
		expect(r.segmentsAbsent).toBeUndefined();
		expect(sec.filingFacts).toHaveBeenCalledWith(1, r.statement?.accession);
		expect(ttlOf(r)).toBe(SIX_HOURS);
	});

	it('a failed segment read leaves the statement standing, says so in the SEC’s words, and is held five minutes', async () => {
		sec.filingFacts.mockRejectedValue(new UpstreamError('sec', 503, 'sec 503'));
		const r = await incomeStatement('META');
		expect(r.statement?.lines.revenue).toBe(64_601_000_000);
		expect(r.segments).toBeUndefined();
		expect(r.segmentsAbsent).toEqual({ reason: 'failed', message: 'sec 503' });
		expect(ttlOf(r)).toBe(FIVE_MINUTES);
	});

	it('labels that did not arrive: the column under the members’ names, held five minutes', async () => {
		sec.filingLabels.mockRejectedValue(new UpstreamError('sec', 504, 'sec timed out'));
		const r = await incomeStatement('META');
		expect(r.segments?.revenue[0].parts?.[1].label).toBe('Service Other');
		expect(ttlOf(r)).toBe(FIVE_MINUTES);
	});

	it('an instance over the cap is an answer, not a failure', async () => {
		sec.filingFacts.mockResolvedValue({ tooLarge: { bytes: 31_000_000, limit: 20_000_000 } });
		const r = await incomeStatement('META');
		expect(r.segmentsAbsent).toEqual({ reason: 'too-large', bytes: 31_000_000, limit: 20_000_000 });
		expect(ttlOf(r)).toBe(SIX_HOURS);
	});

	it('a bank is not read for segments at all', async () => {
		sec.companyFacts.mockResolvedValue(companyfacts('JPM'));
		const r = await incomeStatement('JPM');
		expect(r.statement).toBeDefined();
		expect(sec.filingFacts).not.toHaveBeenCalled();
		expect(r.segments).toBeUndefined();
		expect(r.segmentsAbsent).toBeUndefined();
	});

	it('a failed statement read is still the whole answer failing', async () => {
		sec.companyFacts.mockRejectedValue(new UpstreamError('sec', 403, 'sec 403: refused'));
		await expect(incomeStatement('META')).rejects.toMatchObject({ status: 403 });
		expect(sec.filingFacts).not.toHaveBeenCalled();
	});
});
