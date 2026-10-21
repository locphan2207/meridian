/**
 * Whether a listing is a company's common equity, from its name alone.
 *
 * Nasdaq's screener feed lists every exchange-traded security under one table
 * and carries no security-type field, and it computes each row's market cap as
 * that row's price times the *issuer's* common share count. So a $48
 * depositary share in Alphabet's mandatory convertible preferred arrived as a
 * $595bn company, AT&T's 5.35% notes due 2066 as a $129bn one, and Bruker's
 * convertible preferred at seven times Bruker. Read on 20 October 2026, about
 * thirty of the five hundred largest rows were like that, and they sat in the
 * screener and the rail's movers as if they were stocks.
 *
 * The one place the instrument is described is the name, and Nasdaq writes it
 * the issuer's way: "Common Stock", "Depositary Shares Each Representing a
 * 1/1000th Interest in a Share of … Preferred Stock", "Global Notes due 2066",
 * "Comcast Holdings ZONES". The test reads it in four steps, and the order is
 * the substance:
 *
 * 1. **A depositary receipt for a foreign company is equity.** "American
 *    Depositary Shares" is how TSM, SAP and Shell list here, and some say
 *    "representing … Preferred shares" (Itaú) or "the right to receive …"
 *    (América Movil) — so this is decided before either word is looked at.
 * 2. **Warrants, rights and units are not**, even when the name goes on to say
 *    what they convert into ("Warrants each … exercisable to purchase one share
 *    of Common Stock"). An MLP's "Common Units" and a partnership's "Limited
 *    Partnership Units" *are* its equity and are kept.
 * 3. **A name that states a common class is equity.** This comes before the
 *    debt and preferred words because company names contain them: Preferred
 *    Bank, Our Bond Inc., and every "Preferred and Income Fund … Common Stock".
 * 4. **What is left is excluded on the words for debt and preferred**:
 *    preferred, depositary (the domestic kind, which is always a slice of a
 *    preferred), notes, debentures, bonds, ZONES.
 *
 * A name with no designation at all — "Berkshire Hathaway Inc." — is equity:
 * there is nothing to say otherwise, and the other instruments always say so.
 */

const RECEIPT = /\b(american|global) depositary (shares?|receipts?)\b|\bAD[RS]\b/i;
const EQUITY_UNITS = /\b(common|limited partnership|partnership) units\b/i;
const DERIVATIVE = /\b(warrants?|rights|units?)\b/i;
const COMMON = /\b(common|ordinary) (stock|shares?)\b|\bshares of beneficial interest\b/i;
const NOT_EQUITY = /\b(preferred|depositary|notes?|debentures?|bonds?|zones)\b/i;

export function isCommonEquity(name: string): boolean {
	if (RECEIPT.test(name)) return true;
	if (EQUITY_UNITS.test(name)) return !/\bpreferred\b/i.test(name);
	if (DERIVATIVE.test(name)) return false;
	if (COMMON.test(name)) return true;
	return !NOT_EQUITY.test(name);
}
