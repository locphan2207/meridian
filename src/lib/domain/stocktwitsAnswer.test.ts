import { describe, expect, it } from 'vitest';
import { stocktwitsUnknown } from './stocktwitsAnswer';

const NOT_FOUND = '{"errors":[{"message":"Symbol not found"}],"response":{"status":404}}';

describe('stocktwitsUnknown', () => {
	it("is Stocktwits' own 404 document: no such symbol", () => {
		expect(stocktwitsUnknown(404, NOT_FOUND)).toBe(true);
	});

	it('is never a refusal, even one in the same words', () => {
		expect(stocktwitsUnknown(403, NOT_FOUND)).toBe(false);
		expect(stocktwitsUnknown(429, NOT_FOUND)).toBe(false);
	});

	it('is not a 404 that is not their document', () => {
		expect(stocktwitsUnknown(404, '<html><title>404 Not Found</title></html>')).toBe(false);
		expect(stocktwitsUnknown(404, '{"error":"nope"}')).toBe(false);
		expect(stocktwitsUnknown(404, '')).toBe(false);
		expect(stocktwitsUnknown(404, undefined)).toBe(false);
	});
});
