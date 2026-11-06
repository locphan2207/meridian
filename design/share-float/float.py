"""Measure a share float from keyless SEC filings. Design evidence only.

usage: python3 -I float.py TICKER [since=YYYY-MM-DD]
Reads (cached under ../data): company_tickers.json, submissions, every
Schedule 13D/13G on the issuer, every Form 3/4/5 since `since`, the latest
10-K's dei:EntityPublicFloat (companyfacts).
"""
import sys, os, re, json, time, html, urllib.request

UA = 'Meridian (https://meridianstock.app)'
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
os.makedirs(DATA, exist_ok=True)
REQS = {'net': 0, 'cache': 0}


def get(url):
    key = re.sub(r'[^A-Za-z0-9.]+', '_', url)[-180:]
    p = os.path.join(DATA, key)
    if os.path.exists(p):
        REQS['cache'] += 1
        return open(p, encoding='utf8', errors='ignore').read()
    for attempt in range(3):
        try:
            time.sleep(0.2)
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept-Encoding': 'identity'})
            with urllib.request.urlopen(req, timeout=60) as r:
                body = r.read().decode('utf8', errors='ignore')
            REQS['net'] += 1
            open(p, 'w', encoding='utf8').write(body)
            return body
        except urllib.error.HTTPError as e:
            REQS['net'] += 1
            if e.code == 404:
                return ''
            time.sleep(2 ** attempt)
        except (urllib.error.URLError, ConnectionError, TimeoutError):
            time.sleep(2 ** attempt)
    raise RuntimeError(url)


def tags(t, tag):
    return [html.unescape(x).strip() for x in re.findall(r'<(?:\w+:)?' + tag + r'>\s*([^<]*?)\s*</', t, re.S)]


def num(s):
    try:
        return float(s.replace(',', ''))
    except Exception:
        return None


def main():
    tk = sys.argv[1].upper()
    since = sys.argv[2] if len(sys.argv) > 2 else '2025-05-01'
    m = json.loads(get('https://www.sec.gov/files/company_tickers.json'))
    cik = next(v['cik_str'] for v in m.values() if v['ticker'] == tk)
    sub = json.loads(get(f'https://data.sec.gov/submissions/CIK{cik:010d}.json'))
    r = sub['filings']['recent']
    rows = [dict(zip(r.keys(), vals)) for vals in zip(*r.values())]
    for f in sub['filings'].get('files', []):
        more = json.loads(get('https://data.sec.gov/submissions/' + f['name']))
        rows += [dict(zip(more.keys(), vals)) for vals in zip(*more.values())]
    out = {'ticker': tk, 'cik': cik, 'name': sub['name'], 'filings_listed': len(rows)}

    # ---- Schedules 13D / 13G: latest statement per reporting person (by filer CIK + name)
    sched = [x for x in rows if re.search(r'13[DG]', x['form'])]
    holders = {}
    for x in sorted(sched, key=lambda x: x['filingDate']):
        acc = x['accessionNumber'].replace('-', '')
        folder = f'https://www.sec.gov/Archives/edgar/data/{cik}/{acc}/'
        kind = '13D' if '13D' in x['form'] else '13G'
        persons = []
        if x['primaryDocument'].endswith('primary_doc.xml'):
            t = get(folder + 'primary_doc.xml')
            rule = ' '.join(tags(t, 'designateRulePursuantThisScheduleFiled'))
            filers = tags(t, 'cik')[:1]  # filerCredentials: the filing's filer
            for blk in re.findall(r'<coverPageHeaderReportingPersonDetails>(.*?)</coverPageHeaderReportingPersonDetails>', t, re.S) or \
                    re.findall(r'<reportingPersonInfo>(.*?)</reportingPersonInfo>', t, re.S):
                persons.append(dict(
                    name=(tags(blk, 'reportingPersonName') or ['?'])[0],
                    shares=num((tags(blk, 'reportingPersonBeneficiallyOwnedAggregateNumberOfShares') or tags(blk, 'aggregateAmountOwned') or ['nan'])[0]),
                    pct=num((tags(blk, 'classPercent') or tags(blk, 'percentOfClass') or ['nan'])[0]),
                    type=','.join(tags(blk, 'typeOfReportingPerson'))))
            parsed = 'xml'
        else:
            idx = get(folder + x['accessionNumber'] + '-index.htm')
            fb = re.findall(r'companyName">([^<]*?)\s*\(Filed by\).*?CIK=(\d+)', idx, re.S)
            filers = [c for _, c in fb]
            filer_names = [html.unescape(n).strip() for n, _ in fb]
            t = get(folder + x['primaryDocument'])
            s = re.sub(r'<[^>]+>', ' ', t)
            s = re.sub(r'\s+', ' ', html.unescape(s))
            names = re.findall(r'NAMES? OF REPORTING PERSONS?\.?(?:\s*S\.S\. OR)?(?:\s*I\.\s*R\.\s*S\..{0,90}?(?:\)|PERSONS?\s*\(?ENTITIES ONLY\)?))?\s*:?\s*(.{2,80}?)\s+\(?2\s*[.)]', s, re.I)
            amts = re.findall(r'AGGREGATE AMOUNT BENEFICIALLY OWNED BY EACH REPORTING PERSON[^0-9]{0,40}([\d,]{1,})', s, re.I)
            pcts = re.findall(r'PERCENT OF CLASS REPRESENTED BY AMOUNT IN ROW[^0-9]{0,6}\(?\d+\)?[^0-9]{0,40}?([\d.]+)\s*%', s, re.I)
            types = re.findall(r'TYPE OF REPORTING PERSON[^:]{0,30}?(?:\(SEE INSTRUCTIONS\))?\s*:?\s*\*?\s*([A-Z]{2}(?:\s*[,/]\s*[A-Z]{2})*)\b', s)
            rule = ''
            for rr in ('13d-1(b)', '13d-1(c)', '13d-1(d)'):
                if re.search(r'(?:\[\s*[xX]\s*\]|☒|þ|ý|x)\s*Rule\s*' + re.escape(rr), s):
                    rule = 'Rule ' + rr
            for i, a in enumerate(amts):
                persons.append(dict(name=(filer_names[0] if filer_names else (names[i].strip() if i < len(names) else '?')), shares=num(a),
                                    pct=num(pcts[i]) if i < len(pcts) else None, type=types[i] if i < len(types) else ''))
            parsed = 'html'
        if not persons:
            persons = [dict(name='?unparsed', shares=None, pct=None, type='')]
        # one filing, one group: the group's figure is the largest any person in it reports, never the sum
        top = max(persons, key=lambda p: p['shares'] or 0)
        key = ','.join(filers) or x['accessionNumber']
        holders[key] = dict(filer=key, name=top['name'], names=[p['name'] for p in persons], shares=top['shares'],
                            pct=top['pct'], type=','.join(sorted({p['type'] for p in persons if p['type']})),
                            rule=rule, kind=kind, date=x['filingDate'], form=x['form'], acc=x['accessionNumber'], parsed=parsed)
    out['schedules'] = list(holders.values())
    out['schedule_filings'] = len(sched)

    # ---- Forms 3/4/5 since `since`: latest post-transaction amount per owner per holding line
    own = [x for x in rows if re.fullmatch(r'[345](/A)?', x['form']) and x['filingDate'] >= since]
    lines = {}   # (ownerCIK, security, D/I, nature) -> (date, shares)
    owners = {}
    for x in sorted(own, key=lambda x: (x['filingDate'], x['accessionNumber'])):
        acc = x['accessionNumber'].replace('-', '')
        doc = x['primaryDocument'].split('/')[-1]
        t = get(f'https://www.sec.gov/Archives/edgar/data/{cik}/{acc}/{doc}')
        if '<ownershipDocument' not in t:
            continue
        period = (tags(t, 'periodOfReport') or [x['filingDate']])[0]
        ros = re.findall(r'<reportingOwner>(.*?)</reportingOwner>', t, re.S)
        ocik = [(tags(o, 'rptOwnerCik') or ['?'])[0] for o in ros]
        for o, c in zip(ros, ocik):
            rel = {k: (tags(o, k) or ['0'])[0] in ('1', 'true') for k in ('isDirector', 'isOfficer', 'isTenPercentOwner', 'isOther')}
            owners[c] = dict(name=(tags(o, 'rptOwnerName') or ['?'])[0], last=period, **rel,
                             title=(tags(o, 'officerTitle') or [''])[0])
        group = ','.join(sorted(ocik))  # a joint filing reports one set of lines for the group
        for blk in re.findall(r'<nonDerivative(?:Transaction|Holding)>(.*?)</nonDerivative(?:Transaction|Holding)>', t, re.S):
            sec = (re.findall(r'<securityTitle>\s*<value>([^<]*)', blk) or ['?'])[0].strip()
            post = re.findall(r'<sharesOwnedFollowingTransaction>\s*<value>([^<]*)', blk)
            di = (re.findall(r'<directOrIndirectOwnership>\s*<value>([^<]*)', blk) or ['D'])[0].strip()
            nat = (re.findall(r'<natureOfOwnership>\s*<value>([^<]*)', blk) or [''])[0].strip()
            if post:
                lines[(group, sec.lower(), di, nat.lower())] = (period, num(post[0]), sec, nat, x['accessionNumber'])
    out['ownership_filings'] = len(own)
    out['owners'] = owners
    out['lines'] = [dict(owners=k[0], security=v[2], di=k[2], nature=v[3], date=v[0], shares=v[1]) for k, v in lines.items()]

    # ---- dei:EntityPublicFloat from companyfacts
    facts = get(f'https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json')
    if facts:
        f = json.loads(facts)
        pf = f.get('facts', {}).get('dei', {}).get('EntityPublicFloat', {}).get('units', {}).get('USD', [])
        out['public_float'] = sorted(pf, key=lambda u: u['end'])[-1] if pf else None
        so = f.get('facts', {}).get('dei', {}).get('EntityCommonStockSharesOutstanding', {}).get('units', {}).get('shares', [])
        out['cover_shares_unbroken'] = sorted(so, key=lambda u: u['end'])[-1] if so else None
    out['requests'] = dict(REQS)
    json.dump(out, open(os.path.join(DATA, '..', f'out_{tk}.json'), 'w'), indent=1)
    print(tk, cik, 'schedules', len(sched), 'own', len(own), 'reqs', REQS)


main()
