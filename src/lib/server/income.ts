/**
 * The filed income statement behind the Earnings tab's Flow view, and the
 * segments its revenue came from.
 *
 * The statement is two reads, chained rather than settled, because the second
 * needs the first: the ticker map says which filer to ask for, and
 * `companyfacts` is that filer's figures. Either one failing is the whole
 * answer failing, and it is thrown with its status — a 403 from the SEC stays
 * a 403 and its words reach the panel. What is *not* a failure is the SEC
 * having nothing: no filer under the ticker, or a filer with no XBRL
 * statements, is a stated absence, and is cached like any other answer.
 *
 * The segments are a third read — the filing's index and its XBRL instance,
 * with the label linkbase when there is a column to name — and it is
 * **settled, not chained**: it failing leaves the statement standing, drawn
 * from revenue, with `segmentsAbsent` saying the segments could not be read.
 * Banks and statements the flow refuses are not read for segments at all;
 * their flows have no column for them, and a bank's instance is 13 MB.
 *
 * The reduction is what is cached, for six hours, like the fundamentals: a
 * quarter's filed lines are the same figures until the next 10-Q, and the raw
 * document they come from can parse to 25 MB. **A failed segment read is held
 * for five minutes, not six hours** (`ttlOf`), because a failed read is never
 * cached as an absent one — and so is a column drawn under the members' own
 * names because the labels did not arrive. The route's edge header reads the
 * same function, so it is never the longer of the two.
 *
 * Its own route rather than fields on `/api/earnings`: a different upstream,
 * which fails on its own — the SEC being down must not take the reported
 * quarters with it — and an answer that lags the print by however long the
 * 10-Q takes, which the panel has to say rather than hide inside one record.
 */

import type { ApiIncome, ApiIncomeSegments, ApiIncomeStatement, ApiSegmentsAbsence } from '$lib/data/api';
import { buildGraph } from '$lib/domain/incomeFlow';
import { membersOf, segmentsOf, withLabels } from '$lib/domain/incomeSegments';
import { filingsOf, incomeStatementOf } from '$lib/domain/incomeStatement';
import { cached } from './cache';
import { UpstreamError } from './http';
import { companyFacts, filerOf, filingFacts, filingLabels } from './sources/sec';

const TTL_MS = 6 * 60 * 60_000;
const SWR_MS = 6 * 60 * 60_000;
/** A segment read that failed, or a column named without the filer's labels. */
const RETRY_MS = 5 * 60_000;

/** Answers that are short of what a later read would give, because a read failed. */
const shortOf = new WeakSet<ApiIncome>();

/** How long an answer is fresh — here and, in seconds, at the edge. */
export function ttlOf(income: ApiIncome): number {
	return shortOf.has(income) || income.segmentsAbsent?.reason === 'failed' ? RETRY_MS : TTL_MS;
}

export async function incomeStatement(symbol: string): Promise<ApiIncome> {
	const sym = symbol.toUpperCase();
	return cached(`sec:income:${sym}`, { ttl: ttlOf, staleWhileRevalidate: SWR_MS }, async () => {
		const filer = await filerOf(sym);
		if (!filer) return { symbol: sym, absent: 'no-filer', at: Date.now() };
		const { income, filings } = await statementOf(sym, filer.cik);
		const named = income.filer ? income : { ...income, filer: filer.title };
		if (!income.statement || !filings) return named;

		const read = await settled(filer.cik, income.statement, filings);
		const answer: ApiIncome = {
			...named,
			...(read.segments ? { segments: read.segments } : {}),
			...(read.absent ? { segmentsAbsent: read.absent } : {})
		};
		if (read.short) shortOf.add(answer);
		return answer;
	});
}

/**
 * The statement, and the filings its segments are in when the flow will draw
 * them. A function of its own so the parsed `companyfacts` — up to 25 MB — is
 * out of scope before the segment read starts.
 */
async function statementOf(symbol: string, cik: number): Promise<{ income: ApiIncome; filings?: string[] }> {
	const facts = await companyFacts(cik);
	const income = incomeStatementOf(symbol, facts);
	if (!facts || !income.statement) return { income };
	const flow = buildGraph(income.statement);
	if (!flow.graph || flow.graph.shape === 'bank') return { income };
	return { income, filings: filingsOf(facts, income.statement) };
}

interface Settled {
	segments?: ApiIncomeSegments;
	absent?: ApiSegmentsAbsence;
	/** True when a read failed and a later one would answer more. */
	short?: boolean;
}

/** The segment read, which never throws: its failure is an absence with the SEC's words. */
async function settled(cik: number, statement: ApiIncomeStatement, filings: string[]): Promise<Settled> {
	try {
		const reads = await Promise.all(filings.map((a) => filingFacts(cik, a)));
		const big = reads.find((r) => r.tooLarge);
		if (big?.tooLarge) return { absent: { reason: 'too-large', ...big.tooLarge } };
		const read = segmentsOf(statement, reads.flatMap((r) => r.facts ?? []));
		if (!read.segments) return { absent: read.absent };
		try {
			const labels = await filingLabels(cik, statement.accession, membersOf(read.segments));
			return { segments: withLabels(read.segments, labels) };
		} catch (e) {
			console.warn(`[income] labels for ${statement.accession}: ${e instanceof Error ? e.message : e}`);
			return { segments: read.segments, short: true };
		}
	} catch (e) {
		const message = e instanceof UpstreamError ? e.message : e instanceof Error ? e.message : 'the read failed';
		console.warn(`[income] segments for ${statement.accession}: ${message}`);
		return { absent: { reason: 'failed', message }, short: true };
	}
}
