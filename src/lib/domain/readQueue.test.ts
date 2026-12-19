import { describe, expect, it } from 'vitest';
import { droppedReads, nextRead, nextTurn } from './readQueue';

describe('nextRead', () => {
	it('is -1 for an empty queue', () => {
		expect(nextRead([], 'AAPL')).toBe(-1);
	});

	it('takes the head when nothing is open or the open name is not queued', () => {
		expect(nextRead(['NVDA', 'AAPL'], '')).toBe(0);
		expect(nextRead(['NVDA', 'AAPL'], 'MSFT')).toBe(0);
	});

	it('takes the open name ahead of the rest', () => {
		expect(nextRead(['NVDA', 'AAPL', 'KO'], 'AAPL')).toBe(1);
		expect(nextRead(['NVDA', 'AAPL', 'KO'], 'ko')).toBe(2);
	});
});

describe('droppedReads', () => {
	it('drops nothing while every queued row is still listed', () => {
		expect(droppedReads(['NVDA', 'AAPL'], ['AAPL', 'NVDA', 'KO'])).toEqual([]);
	});

	it("drops the browser's rows once the account's list replaces them", () => {
		const browser = ['AAPL', 'MSFT', 'TSLA', 'AMD', 'JPM', 'XOM', 'SPY'];
		const account = ['NVDA', 'AAPL', 'MSFT', 'GOOGL', 'GOOG', 'AMZN', 'SPCX', 'ANT'];
		expect(droppedReads(browser, account)).toEqual(['TSLA', 'AMD', 'JPM', 'XOM', 'SPY']);
	});

	it('drops every queued row for an empty list, in queue order', () => {
		expect(droppedReads(['KO', 'NVDA'], [])).toEqual(['KO', 'NVDA']);
	});

	it('compares without case', () => {
		expect(droppedReads(['BRK.B', 'KO'], ['brk.b'])).toEqual(['KO']);
	});

	it('is empty for an empty queue', () => {
		expect(droppedReads([], ['NVDA'])).toEqual([]);
	});
});

describe('nextTurn', () => {
	/*
	 * The rail's queue timer is armed while rows wait, and `want` can withdraw
	 * every one of them before it fires: the account's list answering empty, or
	 * a switch to a new list, while the open name's band holds the queue. The
	 * timer then fires on an empty queue, which read `waiting[-1].key` and threw
	 * on the signed-in top bar (check:ui, 19 December 2026).
	 */
	it('starts nothing on an empty queue, band loading or not', () => {
		expect(nextTurn([], 'KO', true)).toEqual({ kind: 'none' });
		expect(nextTurn([], 'KO', false)).toEqual({ kind: 'none' });
		expect(nextTurn([], '', false)).toEqual({ kind: 'none' });
	});

	it('holds the queue while the band loads and the open name is not queued', () => {
		expect(nextTurn(['NVDA', 'AAPL'], 'KO', true)).toEqual({ kind: 'hold' });
	});

	it("starts the open name's row through the hold", () => {
		expect(nextTurn(['NVDA', 'KO'], 'ko', true)).toEqual({ kind: 'start', at: 1 });
	});

	it('starts the head once the band is in', () => {
		expect(nextTurn(['NVDA', 'AAPL'], 'KO', false)).toEqual({ kind: 'start', at: 0 });
	});
});
