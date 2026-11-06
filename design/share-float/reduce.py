"""Reduce out_TICKER.json to a float.
usage: python3 -I reduce.py TICKER OUTSTANDING CLASSRE
CLASSRE: regex a Form 4 security title must match to be the listed class.

Rules measured here (the design's section 3):
  1. A holder is a CIK. Its newest statement wins, whichever form it is on:
     a Form 3/4/5 (sum of its latest non-derivative lines in the listed class)
     or a Schedule 13D/G (the group's figure, the largest any person in it
     reports, never the sum).
  2. Excluded: every Section 16 insider (officer, director, 10% owner);
     every 13D filer; every 13G filer under Rule 13d-1(c) or (d). Kept: 13G
     under 13d-1(b), the qualified institutions (index funds, advisers).
  3. A schedule filed before the latest proxy counts only if the proxy's
     ownership section names the holder (a 2011 13G is not a holding today).
  4. A strategic holder's exit amendment (under 5%) counts its stated
     remainder for twelve months, then nothing.
  5. A Form 4 owner whose newest filing predates the latest proxy and whom the
     proxy does not name has left: not counted.
"""
import sys, json, re, os, html, time, urllib.request
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
sys.argv += [''] * 3
tk, outstanding, classre = sys.argv[1], float(sys.argv[2]), sys.argv[3]
o = json.load(open(os.path.join(HERE, '..', f'out_{tk}.json')))
UA = 'Meridian (https://meridianstock.app)'
REQ = [0]


def get(url):
    p = os.path.join(HERE, '..', 'data', re.sub(r'[^A-Za-z0-9.]+', '_', url)[-180:])
    if os.path.exists(p):
        return open(p, encoding='utf8', errors='ignore').read()
    time.sleep(0.2)
    REQ[0] += 1
    body = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=60).read().decode('utf8', 'ignore')
    open(p, 'w', encoding='utf8').write(body)
    return body


# the latest proxy's beneficial-ownership section, as text
sub = json.loads(get(f'https://data.sec.gov/submissions/CIK{o["cik"]:010d}.json'))
r = sub['filings']['recent']
proxy_date, proxy_text = '0000', ''
for i, f in enumerate(r['form']):
    if f == 'DEF 14A':
        proxy_date = r['filingDate'][i]
        t = get(f'https://www.sec.gov/Archives/edgar/data/{o["cik"]}/{r["accessionNumber"][i].replace("-", "")}/{r["primaryDocument"][i]}')
        t = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', t)))
        starts = [m.start() for m in re.finditer(r'(?i)the following table (sets forth|presents|shows)[^.]{0,300}beneficial(ly)? own', t)]
        proxy_text = ' '.join(t[s:s + 15000] for s in starts).upper()
        break


def named(name):
    words = [w for w in re.findall(r'[A-Z][A-Z]{3,}', name.upper()) if w not in {'GROUP', 'HOLDINGS', 'HOLDING', 'COMPANY', 'LIMITED', 'CAPITAL', 'MANAGEMENT', 'INVESTMENT', 'PARTNERS', 'TRUST', 'FUND', 'ASSOCIATES', 'INTERNATIONAL', 'AMERICA'}]
    return bool(words) and any(w in proxy_text for w in words[:2])


parent = {}
def find(c):
    parent.setdefault(c, c)
    while parent[c] != c:
        c = parent[c]
    return c
def link(cs):
    cs = [c.lstrip('0') for c in cs]
    for c in cs[1:]:
        parent[find(c)] = find(cs[0])
for h in o['schedules']:
    link(h['filer'].split(','))
for ln in o['lines']:
    link(ln['owners'].split(','))
# and a holder that files under several entities: the same first two words of name
# ("General Catalyst Group VI, L.P." on Form 4, "General Catalyst Group Management" on 13G/A)
def stem(n):
    w = re.findall(r'[A-Z]{3,}', n.upper())
    return ' '.join(w[:2]) if len(w) >= 2 else None
by_stem = {}
for h in o['schedules']:
    for n in h.get('names', []) + [h['name']]:
        if stem(n): by_stem.setdefault(stem(n), set()).add(h['filer'].split(',')[0].lstrip('0'))
for c, ow in o['owners'].items():
    if stem(ow['name']) and stem(ow['name']) in by_stem and not ow['isOfficer']:
        by_stem[stem(ow['name'])].add(c.lstrip('0'))
for cs in by_stem.values():
    link(sorted(cs))

INSTITUTION = {'IA', 'BD', 'BK', 'IC', 'IV', 'EP', 'SA', 'FI', 'CP'}
today = date(2026, 11, 6)
holders = {}  # cik -> dict(date, shares, source, name, why)

# schedules
for h in o['schedules']:
    if h['shares'] is None:
        continue
    strategic = h['kind'] == '13D' or '13d-1(c)' in h['rule'] or '13d-1(d)' in h['rule']
    if not h['rule'] and h['kind'] == '13G':
        types = set(re.split(r'[,/ ]+', h['type']))
        strategic = bool(h['type']) and not (types & INSTITUTION)
    if not strategic:
        why = 'passive institution (13d-1(b))'
    elif h['date'] < proxy_date and not named(h['name']):
        why = 'stale: filed before the latest proxy, which does not name it'
        strategic = False
    elif h['pct'] is not None and h['pct'] < 5 and (today - date.fromisoformat(h['date'])).days > 365:
        why = 'exit amendment over a year old'
        strategic = False
    else:
        why = (h['rule'] or h['kind']).replace('Rule ', '') + (' · exit remainder' if (h['pct'] or 99) < 5 else '')
    for c in [find(h['filer'].split(',')[0].lstrip('0'))]:
        prev = holders.get(c)
        if prev is None or h['date'] >= prev['date']:
            holders[c] = dict(date=h['date'], shares=h['shares'] if strategic else 0, counted=strategic,
                              source=f'{h["form"]} {h["date"]}', name=h['name'], why=why, group=h['filer'])

# Forms 3/4/5: sum the newest lines per owner group
groups = {}
for ln in o['lines']:
    if re.search(classre, ln['security'], re.I) and not re.search(r'(?i)restricted stock unit|\bRSU|option|warrant', ln['security']):
        groups.setdefault(ln['owners'], []).append(ln)
for g, ls in groups.items():
    ciks = [c.lstrip('0') for c in g.split(',')]
    d = max(l['date'] for l in ls)
    tot = sum(l['shares'] or 0 for l in ls)
    names = [o['owners'].get(c.zfill(10), {}).get('name', c) for c in g.split(',')]
    if d < proxy_date and not any(named(n) for n in names):
        why, counted = 'left: no filing since the proxy, not named in it', False
    else:
        why, counted = 'Section 16 insider', True
    for c in [find(ciks[0])]:
        prev = holders.get(c)
        # newest wins, but a Form 4 within 45 days of a schedule wins over it: it is class-specific
        # and counts issued shares the schedule may disclaim (Musk's 2025 award)
        if prev is None or d > prev['date'] or (not prev['source'].startswith('Form') and (date.fromisoformat(prev['date']) - date.fromisoformat(d)).days <= 45):
            holders[c] = dict(date=d, shares=tot if counted else 0, counted=counted, source=f'Form 4 {d}',
                              name=', '.join(names), why=why, group=g)

# one figure per group, never per member
seen, excluded = set(), []
for c, h in sorted(holders.items(), key=lambda kv: -kv[1]['shares']):
    if h['group'] in seen:
        continue
    seen.add(h['group'])
    excluded.append(h)
total = sum(h['shares'] for h in excluded if h['counted'])
flt = outstanding - total
print(f'{tk}: outstanding {outstanding:,.0f}   proxy {proxy_date}')
for h in excluded:
    if h['counted'] and h['shares'] > outstanding * 0.001 or (not h['counted'] and h['why'].startswith(('stale', 'left'))):
        print(f'  {"-" if h["counted"] else "·"} {h["name"][:40]:40} {h["shares"]:>15,.0f}  {h["source"]:26} {h["why"]}')
small = [h for h in excluded if h['counted'] and h['shares'] <= outstanding * 0.001]
print(f'  - {len(small)} smaller insiders {sum(h["shares"] for h in small):,.0f}')
print(f'  = float {flt:,.0f} ({flt / outstanding:.1%} of outstanding)')
pf = o.get('public_float')
print('  EntityPublicFloat', pf and (pf['val'], pf['end']), '| reads', o['requests']['net'] + o['requests']['cache'], '+ proxy', '| own', o['ownership_filings'], 'sched', o['schedule_filings'])
json.dump(dict(ticker=tk, outstanding=outstanding, float=flt, excluded=total, proxy=proxy_date,
               holders=[h for h in excluded if h['counted'] and h['shares'] > 0]),
          open(os.path.join(HERE, '..', f'float_{tk}.json'), 'w'), indent=1)
