import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The rail's read is composed from the five reads the band makes. These pin
 * how it degrades: a failed read leaves its checks absent *and says so*, a
 * symbol nobody has heard of is `null`, and an answer with every read failed
 * is an error rather than eleven outlines.
 */

const reads = {
	company: vi.fn(),
	bars: vi.fn(),
	earningsHistory: vi.fn(),
	ownership: vi.fn(),
	crowd: vi.fn()
};

vi.mock('./market', () => ({
	company: (s: string) => reads.company(s),
	bars: (s: string, r: string) => reads.bars(s, r),
	earningsHistory: (s: string) => reads.earningsHistory(s)
}));
vi.mock('./ownership', () => ({ ownership: (s: string) => reads.ownership(s) }));
vi.mock('./sources/stocktwits', () => ({ crowd: (s: string) => reads.crowd(s) }));

const { signalRead } = await import('./read');

const record = { symbol: 'NVDA', name: 'NVIDIA', partial: [], at: 0 };

beforeEach(() => {
	reads.company.mockResolvedValue(record);
	reads.bars.mockResolvedValue([]);
	reads.earningsHistory.mockResolvedValue({ symbol: 'NVDA', prints: [], quarters: 0, at: 0 });
	reads.ownership.mockResolvedValue({ symbol: 'NVDA', trades: [], holders: [], partial: [], at: 0 });
	reads.crowd.mockResolvedValue(null);
});

describe('signalRead', () => {
	it('reads the daily range the band reads', async () => {
		await signalRead('nvda');
		expect(reads.bars).toHaveBeenCalledWith('NVDA', '1Y');
	});

	it('answers eleven cells and no partial when every read answered', async () => {
		const r = await signalRead('NVDA');
		expect(r?.meter).toHaveLength(11);
		expect(r?.partial).toEqual([]);
		expect(r?.absent).toBe(11);
	});

	it("carries readFor's sentence and parts, character for character", async () => {
		const { readFor } = await import('$lib/domain/signalRead');
		const { emptyView, withCompany } = await import('$lib/data/view');
		const { joinParts } = await import('$lib/domain/theRead');
		const r = await signalRead('NVDA');
		const band = readFor(withCompany(emptyView('NVDA'), record as never), {
			daily: [],
			crowd: undefined,
			ownership: { symbol: 'NVDA', trades: [], holders: [], partial: [], at: 0 } as never,
			earnings: { symbol: 'NVDA', prints: [], quarters: 0, at: 0 } as never
		});
		expect(r?.sentence).toBe(band.sentence);
		expect(r?.parts).toEqual(band.parts);
		expect(joinParts(r?.parts ?? [])).toBe(r?.sentence);
	});

	it('names a failed read, and its checks are absent', async () => {
		reads.ownership.mockRejectedValue(new Error('Access Denied'));
		reads.bars.mockRejectedValue(new Error('timed out'));
		const r = await signalRead('NVDA');
		expect(r?.partial).toEqual(['bars', 'ownership']);
		expect(r?.meter[9]).toBe('ABSENT');
	});

	it("carries the records' own failed upstreams", async () => {
		reads.company.mockResolvedValue({ ...record, partial: ['chain'] });
		const r = await signalRead('NVDA');
		expect(r?.partial).toEqual(['company/chain']);
	});

	it('is null for a symbol the company record has never heard of', async () => {
		reads.company.mockResolvedValue(null);
		expect(await signalRead('ZZZZ')).toBeNull();
	});

	it('throws, rather than answering eleven absent cells, when every read failed', async () => {
		const down = new Error('Nasdaq refused');
		for (const fn of Object.values(reads)) fn.mockRejectedValue(down);
		await expect(signalRead('NVDA')).rejects.toBe(down);
	});
});
