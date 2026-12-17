"""Checks "Do past fees say anything?" a second way.

  python3 scripts/check-past-fees.py https://SITE

It shares no code or formulas with the site. It puts 1,000 XRP of value into each pool, works out the coins that share of the pool later
held, and compares their worth with keeping the first coins. Fees are what is left once a pool with no fees is taken away.
"""
import json, pathlib, sys, urllib.request
from statistics import median

SITE = sys.argv[1].rstrip('/')
saved = json.loads((pathlib.Path(__file__).parent.parent / 'src' / 'pool-history.json').read_text())
told = json.load(urllib.request.urlopen(SITE + '/api/board', timeout=30))['past']
if told['tests'] != len(saved['dates']) - 26:
    sys.exit('The site has read newer Mondays than the saved history. Run scripts/pool-history.mjs first.')

def walk(start, end):
    """(fees, result against holding) for a share bought at `start` and taken out at `end`."""
    (x0, y0, s0), (x1, y1, s1) = start, end
    mine = 1000 / (2 * x0) * s0                          # shares that 1,000 XRP of value buys
    xrp0, tok0 = mine / s0 * x0, mine / s0 * y0          # the coins put in
    xrp1, tok1 = mine / s1 * x1, mine / s1 * y1          # the coins taken out
    price = x1 / y1
    out, kept = xrp1 + tok1 * price, xrp0 + tok0 * price
    k = xrp0 * tok0                                      # with no fees, the product of the two coins never changes
    none = 2 * (k * price) ** 0.5
    return out / none - 1, out / kept - 1

groups, won, tests = [[] for _ in range(4)], 0, 0
for day in range(13, len(saved['dates']) - 13):
    then = [(walk(p['points'][day - 13], p['points'][day])[0], p) for p in saved['pools'] if p['points'][day - 13] and p['points'][day] and p['points'][day][0] >= 10000]
    if len(then) < 20: continue
    then.sort(key=lambda t: t[0]); tests += 1; rates = []
    for g in range(4):
        part = [t for i, t in enumerate(then) if i * 4 // len(then) == g]
        seen = [(fee, *walk(p['points'][day], p['points'][day + 13])) for fee, p in part if p['points'][day + 13]]
        groups[g] += seen; rates.append(sum(round(v, 4) > 0 for _, _, v in seen) / len(seen))
    won += rates[3] > rates[0]

bad = 0
def same(what, mine, site, room=0):
    global bad
    ok = abs(mine - site) <= room; bad += not ok
    print('ok   ' if ok else 'WRONG', what, mine, '' if ok else f'but the site says {site}')
same('Mondays', tests, told['tests']); same('Mondays the highest group did better', won, told['won'])
for name, mine, site in zip(('lowest', 'low', 'high', 'highest'), groups, told['quarters']):
    same(f'{name}: results', len(mine), site['count']); same(f'{name}: beat holding', sum(round(v, 4) > 0 for _, _, v in mine), site['ahead'], 2)
    same(f'{name}: over 10% behind', sum(v < -0.1 for _, _, v in mine), site['behind'], 1)
    for k, i in (('before', 0), ('after', 1), ('middle', 2)): same(f'{name}: middle {k}', round(median(r[i] for r in mine), 4), site[k], 0.00011)
print('\nAll of it matches.' if not bad else f'\n{bad} don\'t match.'); sys.exit(bool(bad))
