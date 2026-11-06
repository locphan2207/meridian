import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isSegmentBreakdown, SEGMENT_CONCEPTS } from '$lib/domain/incomeSegments';
import { shareCountFor } from '$lib/domain/shareCount';
import { coverFacts, instanceFacts, memberLabels } from './xbrl';

/*
 * Trimmed from real documents fetched on 28 October 2026: META's September
 * 10-Q instance (every context its revenue, operating income and net income
 * facts use for the quarter and its year-ago, the units, and the start of a
 * text block as instances carry them), and the lines of AAPL's June 10-Q
 * label linkbase that label six members and one concept.
 */
const fixture = (name: string) => readFileSync(new URL(`./fixtures/xbrl/${name}`, import.meta.url), 'utf8');

describe('instanceFacts', () => {
	const meta = fixture('META-instance.xml');

	it('reads the concepts asked for, with their periods and breakdowns, and nothing else', () => {
		const facts = instanceFacts(meta, ['OperatingIncomeLoss']);
		expect(facts.every((f) => f.concept === 'OperatingIncomeLoss')).toBe(true);
		expect(facts).toContainEqual({
			concept: 'OperatingIncomeLoss',
			start: '2026-07-01',
			end: '2026-09-30',
			value: -4_129_000_000,
			dims: { StatementBusinessSegmentsAxis: 'meta:RealityLabsMember' }
		});
		expect(facts).toContainEqual({
			concept: 'OperatingIncomeLoss',
			start: '2026-07-01',
			end: '2026-09-30',
			value: 12_988_000_000,
			dims: {}
		});
	});

	it('keeps what the caller keeps: segments and products, not regions', () => {
		const facts = instanceFacts(meta, SEGMENT_CONCEPTS, isSegmentBreakdown);
		expect(facts.some((f) => Object.keys(f.dims).length === 0)).toBe(false);
		expect(facts.some((f) => 'StatementGeographicalAxis' in f.dims)).toBe(false);
		const nested = facts.find(
			(f) => f.dims.ProductOrServiceAxis === 'us-gaap:AdvertisingMember' && f.end === '2026-09-30'
		);
		expect(nested).toMatchObject({
			concept: 'RevenueFromContractWithCustomerExcludingAssessedTax',
			value: 63_061_000_000,
			dims: { StatementBusinessSegmentsAxis: 'meta:FamilyOfAppsMember', ProductOrServiceAxis: 'us-gaap:AdvertisingMember' }
		});
	});

	it('drops a figure tagged twice in one context', () => {
		const facts = instanceFacts(meta, ['NetIncomeLoss']);
		const keys = facts.map((f) => `${f.start}|${f.end}|${JSON.stringify(f.dims)}`);
		expect(new Set(keys).size).toBe(keys.length);
	});

	/** A minimal instance in the other spelling filing agents use: prefixed contexts, another gaap prefix. */
	const other = `<?xml version="1.0"?>
<xbrli:xbrl xmlns:xbrli="http://www.xbrl.org/2003/instance" xmlns:gaap="http://fasb.org/us-gaap/2025"
  xmlns:xbrldi="http://xbrl.org/2006/xbrldi" xmlns:iso4217="http://www.xbrl.org/2003/iso4217" xmlns:x="http://x.com/2025">
  <xbrli:context id="Q"><xbrli:entity><xbrli:identifier scheme="s">1</xbrli:identifier>
    <xbrli:segment><xbrldi:explicitMember dimension="gaap:StatementBusinessSegmentsAxis">x:AMember</xbrldi:explicitMember></xbrli:segment></xbrli:entity>
    <xbrli:period><xbrli:startDate>2026-01-01</xbrli:startDate><xbrli:endDate>2026-03-31</xbrli:endDate></xbrli:period></xbrli:context>
  <xbrli:context id="T"><xbrli:entity><xbrli:identifier scheme="s">1</xbrli:identifier>
    <xbrli:segment><xbrldi:typedMember dimension="x:LoanAxis"><x:id>7</x:id></xbrldi:typedMember></xbrli:segment></xbrli:entity>
    <xbrli:period><xbrli:startDate>2026-01-01</xbrli:startDate><xbrli:endDate>2026-03-31</xbrli:endDate></xbrli:period></xbrli:context>
  <xbrli:context id="I"><xbrli:entity><xbrli:identifier scheme="s">1</xbrli:identifier></xbrli:entity>
    <xbrli:period><xbrli:instant>2026-03-31</xbrli:instant></xbrli:period></xbrli:context>
  <xbrli:unit id="U"><xbrli:measure>iso4217:USD</xbrli:measure></xbrli:unit>
  <xbrli:unit id="E"><xbrli:measure>iso4217:EUR</xbrli:measure></xbrli:unit>
  <gaap:Revenues unitRef="U" decimals="-6" contextRef="Q">1500000</gaap:Revenues>
  <gaap:Revenues contextRef="Q" unitRef="E">9</gaap:Revenues>
  <gaap:Revenues contextRef="T" unitRef="U">9</gaap:Revenues>
  <gaap:Revenues contextRef="I" unitRef="U">9</gaap:Revenues>
  <gaap:Revenues contextRef="Q" unitRef="U" xsi:nil="true"/>
  <x:Revenues contextRef="Q" unitRef="U">9</x:Revenues>
</xbrli:xbrl>`;

	it('reads either spelling; skips other currencies, typed members, instants, nil facts and other namespaces', () => {
		expect(instanceFacts(other, ['Revenues'])).toEqual([
			{ concept: 'Revenues', start: '2026-01-01', end: '2026-03-31', value: 1_500_000, dims: { StatementBusinessSegmentsAxis: 'x:AMember' } }
		]);
	});

	it('an instance with no us-gaap namespace has nothing to read', () => {
		expect(instanceFacts('<xbrl xmlns:ifrs="http://xbrl.ifrs.org/taxonomy/2025"></xbrl>', ['Revenues'])).toEqual([]);
	});
});

describe('memberLabels', () => {
	const aapl = fixture('AAPL-labels.xml');

	it('the terse label where the filer gave one, the standard one less “[Member]” otherwise', () => {
		expect(
			memberLabels(aapl, ['aapl:IPhoneMember', 'aapl:WearablesHomeandAccessoriesMember', 'us-gaap:ServiceMember', 'aapl:GreaterChinaSegmentMember'])
		).toEqual({
			'aapl:IPhoneMember': 'iPhone',
			'aapl:WearablesHomeandAccessoriesMember': 'Wearables, Home and Accessories',
			'us-gaap:ServiceMember': 'Services',
			'aapl:GreaterChinaSegmentMember': 'Greater China'
		});
	});

	it('only the members asked for; one it does not label is left out for the caller to name', () => {
		expect(memberLabels(aapl, ['aapl:MacMember', 'aapl:VisionProMember'])).toEqual({ 'aapl:MacMember': 'Mac' });
		expect(memberLabels(aapl, [])).toEqual({});
	});

	it('decodes entities, and takes English where a linkbase carries more than one language', () => {
		const xml = `<link:linkbase xmlns:link="http://www.xbrl.org/2003/linkbase" xmlns:xlink="http://www.w3.org/1999/xlink"><link:labelLink>
			<link:loc xlink:type="locator" xlink:label="loc_x_RndMember" xlink:href="x.xsd#x_RndMember"/>
			<link:labelArc xlink:from="loc_x_RndMember" xlink:to="lab_x_RndMember"/>
			<link:label xlink:label="lab_x_RndMember" xlink:role="http://www.xbrl.org/2003/role/terseLabel" xml:lang="fr">R&amp;D (FR)</link:label>
			<link:label xlink:label="lab_x_RndMember" xlink:role="http://www.xbrl.org/2003/role/label" xml:lang="en-US">Research &amp; Development &#8212; Labs [Member]</link:label>
		</link:labelLink></link:linkbase>`;
		expect(memberLabels(xml, ['x:RndMember'])).toEqual({ 'x:RndMember': 'Research & Development — Labs' });
	});
});

/*
 * The cover pages of RIVN's and GOOGL's September 2026 10-Qs, trimmed from the
 * instances fetched on 6 November 2026 to their cover contexts and facts.
 */
describe('coverFacts', () => {
	it('reads an unbroken symbol and per-class counts (RIVN), and ties them up', () => {
		const facts = coverFacts(fixture('RIVN-cover.xml'));
		expect(facts).toEqual([
			{ concept: 'Security12bTitle', value: 'Class A common stock, $0.001 par value per share', date: '2026-09-30' },
			{ concept: 'TradingSymbol', value: 'RIVN', date: '2026-09-30' },
			{ concept: 'EntityCommonStockSharesOutstanding', value: '1455696138', date: '2026-10-20', class: 'us-gaap:CommonClassAMember' },
			{ concept: 'EntityCommonStockSharesOutstanding', value: '3912500', date: '2026-10-20', class: 'us-gaap:CommonClassBMember' }
		]);
		expect(shareCountFor('RIVN', facts).count?.shares).toBe(1_455_696_138);
	});

	it('reads per-class symbols and decodes their titles (GOOGL)', () => {
		const facts = coverFacts(fixture('GOOGL-cover.xml'));
		expect(facts.find((f) => f.value === 'GOOG')).toEqual({
			concept: 'TradingSymbol',
			value: 'GOOG',
			date: '2026-09-30',
			class: 'goog:CapitalClassCMember'
		});
		expect(facts[0].value).toBe('Class A Common Stock, $0.001 par value');
		expect(shareCountFor('GOOGL', facts).count?.shares).toBe(5_888_000_000);
		expect(shareCountFor('GOOG', facts).count?.shares).toBe(5_579_000_000);
	});

	it('skips a co-registrant’s facts and has nothing without the dei namespace', () => {
		const co = `<xbrl xmlns:dei="http://xbrl.sec.gov/dei/2026" xmlns:xbrldi="http://xbrl.org/2006/xbrldi">
			<context id="c"><entity><segment><xbrldi:explicitMember dimension="dei:LegalEntityAxis">x:SubMember</xbrldi:explicitMember></segment></entity><period><instant>2026-10-20</instant></period></context>
			<dei:EntityCommonStockSharesOutstanding contextRef="c" unitRef="shares">100</dei:EntityCommonStockSharesOutstanding>
		</xbrl>`;
		expect(coverFacts(co)).toEqual([]);
		expect(coverFacts('<xbrl xmlns:us-gaap="http://fasb.org/us-gaap/2026"></xbrl>')).toEqual([]);
	});
});
