/**
 * The filed income statement behind the Earnings tab's Flow view.
 *
 * Two reads, chained rather than settled, because the second needs the first:
 * the ticker map says which filer to ask for, and `companyfacts` is that
 * filer's figures. Either one failing is the whole answer failing, and it is
 * thrown with its status — a 403 from the SEC stays a 403 and its words reach
 * the panel. What is *not* a failure is the SEC having nothing: no filer under
 * the ticker, or a filer with no XBRL statements, is a stated absence, and is
 * cached like any other answer.
 *
 * The reduction is what is cached, for six hours, like the fundamentals: a
 * quarter's filed lines are the same figures until the next 10-Q, and the raw
 * document they come from can parse to 25 MB.
 *
 * Its own route rather than fields on `/api/earnings`: a different upstream,
 * which fails on its own — the SEC being down must not take the reported
 * quarters with it — and an answer that lags the print by however long the
 * 10-Q takes, which the panel has to say rather than hide inside one record.
 */

import type { ApiIncome } from '$lib/data/api';
import { incomeStatementOf } from '$lib/domain/incomeStatement';
import { cached } from './cache';
import { companyFacts, filerOf } from './sources/sec';

const TTL_MS = 6 * 60 * 60_000;
const SWR_MS = 6 * 60 * 60_000;

export async function incomeStatement(symbol: string): Promise<ApiIncome> {
	const sym = symbol.toUpperCase();
	return cached(`sec:income:${sym}`, { ttl: TTL_MS, staleWhileRevalidate: SWR_MS }, async () => {
		const filer = await filerOf(sym);
		if (!filer) return { symbol: sym, absent: 'no-filer', at: Date.now() };
		const facts = await companyFacts(filer.cik);
		const income = incomeStatementOf(sym, facts);
		return income.filer ? income : { ...income, filer: filer.title };
	});
}
