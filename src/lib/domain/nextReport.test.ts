import { describe, expect, it } from 'vitest';
import { nextReportLine } from './nextReport';

const TODAY = '2026-11-15';

describe('nextReportLine', () => {
	it('reads a report after the close with its estimate', () => {
		expect(
			nextReportLine({ date: '2026-11-17', hour: 'amc', epsEstimate: 2.49, period: 'Oct 2026' }, TODAY)
		).toBe('Reports earnings · Nov 17 after the close · est. 2.49');
	});

	it('reads a report before the open', () => {
		expect(nextReportLine({ date: '2026-11-19', hour: 'bmo', epsEstimate: 0.63 }, TODAY)).toBe(
			'Reports earnings · Nov 19 before the open · est. 0.63'
		);
	});

	it('leaves out a slot the calendar does not word, and an estimate it does not carry', () => {
		expect(nextReportLine({ date: '2026-12-02', hour: '' }, TODAY)).toBe('Reports earnings · Dec 02');
	});

	it('says a projected date is one', () => {
		expect(
			nextReportLine({ date: '2026-12-08', hour: '', epsEstimate: 0.2, estimated: true }, TODAY)
		).toBe('Reports earnings · Dec 08, projected · est. 0.20');
	});

	it('prints a negative estimate with a minus sign', () => {
		expect(nextReportLine({ date: '2026-11-20', hour: 'amc', epsEstimate: -0.12 }, TODAY)).toBe(
			'Reports earnings · Nov 20 after the close · est. −0.12'
		);
	});

	it('keeps a report due today', () => {
		expect(nextReportLine({ date: TODAY, hour: 'amc' }, TODAY)).toBe(
			'Reports earnings · Nov 15 after the close'
		);
	});

	it('is no row when nothing is scheduled or the date has passed', () => {
		expect(nextReportLine(undefined, TODAY)).toBeUndefined();
		expect(nextReportLine({ date: '2026-11-02', hour: 'amc', epsEstimate: 2 }, TODAY)).toBeUndefined();
		expect(nextReportLine({ date: 'soon', hour: '' }, TODAY)).toBeUndefined();
	});
});
