import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { envelopeVerdict } from './nasdaqEnvelope';

/** Recorded from `api.nasdaq.com`, 05:05 UTC on 15 November 2026. */
const VENDOR_FAULT = {
	data: null,
	message: null,
	status: {
		rCode: 200,
		bCodeMessage: [{ code: 3004, errorMessage: 'Error while calling vendor' }],
		developerMessage: null
	}
};
/** `/quote/NVDA/info?assetclass=etf` and `/quote/ZZZZQ/info?assetclass=stocks`, same minute. */
const NO_SUCH_SYMBOL = {
	data: null,
	message: null,
	status: {
		rCode: 400,
		bCodeMessage: [{ code: 1001, errorMessage: 'Symbol not exists.' }],
		developerMessage: null
	}
};
/** The rs chart's answer that night: the fault twice. */
const CHART_FAULT = {
	data: null,
	message: null,
	status: {
		rCode: 200,
		bCodeMessage: [
			{ code: 3004, errorMessage: 'Error while calling vendor' },
			{ code: 3004, errorMessage: 'Error while calling vendor' }
		],
		developerMessage: null
	}
};

describe('envelopeVerdict', () => {
	it('reads a vendor fault answered as a 200 as a fault, in Nasdaq’s words', () => {
		expect(envelopeVerdict(VENDOR_FAULT)).toEqual({
			kind: 'fault',
			message: 'Nasdaq: Error while calling vendor'
		});
		expect(envelopeVerdict(CHART_FAULT)).toEqual({
			kind: 'fault',
			message: 'Nasdaq: Error while calling vendor'
		});
	});

	it('reads "Symbol not exists." as an absence', () => {
		expect(envelopeVerdict(NO_SUCH_SYMBOL)).toEqual({ kind: 'absent' });
	});

	it('reads data as data, whatever the status says', () => {
		expect(envelopeVerdict({ data: { symbol: 'NVDA' }, status: VENDOR_FAULT.status })).toEqual({
			kind: 'data'
		});
	});

	it('keeps a bare data: null, or another message, an absence as before', () => {
		expect(envelopeVerdict({ data: null })).toEqual({ kind: 'absent' });
		expect(envelopeVerdict(null)).toEqual({ kind: 'absent' });
		expect(
			envelopeVerdict({
				data: null,
				status: { rCode: 200, bCodeMessage: [{ code: 1002, errorMessage: 'No record found.' }] }
			})
		).toEqual({ kind: 'absent' });
	});

	it('reads a 5xx rCode with no data as a fault', () => {
		expect(envelopeVerdict({ data: null, status: { rCode: 503, bCodeMessage: null } })).toEqual({
			kind: 'fault',
			message: 'Nasdaq answered rCode 503 with no data'
		});
	});

	it('reads "Something went wrong" (1000) as a fault, the chain\'s BRK.B answer', () => {
		const body = JSON.parse(
			readFileSync(new URL('./fixtures/nasdaq/option-chain-BRKB-vendor-fault.json', import.meta.url), 'utf8')
		);
		expect(envelopeVerdict(body)).toEqual({
			kind: 'fault',
			message: 'Nasdaq: Something went wrong.Please try again later.'
		});
	});
});
