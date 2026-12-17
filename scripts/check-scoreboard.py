"""Checks the pool scoreboard a second way.

  python3 scripts/check-scoreboard.py https://SITE [how many results to check, 60 if left out]

It picks results at random, then works each one out again from scratch:
- the pool's coins come from its account and its trust line, and its shares from its own ledger entry, not from amm_info
- they are read from a different group of servers, at a ledger found by searching for the moment each Monday began
- the result comes from walking $1,000 through the pool, not from the formulas in docs/scoreboard-design.md
- the dollar price of XRP comes from Coinbase, not Kraken, so dollar figures only have to be within 2%
"""
import datetime as dt, json, random, sys, time, urllib.request
from decimal import Decimal as D

SITE, MANY = sys.argv[1].rstrip('/'), int(sys.argv[2]) if len(sys.argv) > 2 else 60
NODE, EPOCH = 'https://xrplcluster.com/', 946684800


def get(url, body=None):
    for k in range(9):
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(url, json.dumps(body).encode() if body else None, {'Content-Type': 'application/json', 'User-Agent': 'scoreboard-check'}), timeout=40))
        except Exception as e:
            why = e; time.sleep(1 + k)
    raise SystemExit(f'No answer from {url.split("/")[2]}: {why}')


def ask(method, **p):
    for k in range(9):
        r = get(NODE, {'method': method, 'params': [p]})['result']
        if r.get('error') not in ('slowDown', 'tooBusy', 'noNetwork', 'noCurrent', 'lgrNotFound'): return r
        time.sleep(2 + k)
    raise SystemExit(f'The ledger servers are too busy ({r["error"]}). Try again later.')


closed = {}
def closed_at(n):
    if n not in closed: closed[n] = ask('ledger', ledger_index=n)['ledger']['close_time'] + EPOCH
    return closed[n]


def ledger_at(moment):
    """The last ledger to close at or before a moment, found by halving."""
    high = ask('ledger', ledger_index='validated')['ledger_index']; low = high - int((closed_at(high) - moment) / 2.5) - 1000
    while high - low > 1:
        mid = (low + high) // 2
        if closed_at(mid) <= moment: low = mid
        else: high = mid
    return low


def pool(address, coin, n):
    a = ask('account_info', account=address, ledger_index=n)
    if 'account_data' not in a: return None
    a = a['account_data']
    lines = ask('account_lines', account=address, peer=coin['issuer'], ledger_index=n, limit=400)['lines']
    tokens = sum(D(x['balance']) for x in lines if x['currency'] == coin['currency'])
    shares = D(ask('ledger_entry', index=a['AMMID'], ledger_index=n)['node']['LPTokenBalance']['value'])
    return (D(a['Balance']) / 1000000, tokens, shares) if shares else None


def dollars(day):
    d = dt.date.fromisoformat(day)
    c = get(f'https://api.exchange.coinbase.com/products/XRP-USD/candles?granularity=86400&start={d}T00:00:00Z&end={d}T00:00:00Z')
    return D(str(next(x[4] for x in c if dt.datetime.fromtimestamp(x[0], dt.timezone.utc).date() == d)))


def main():
    board = get(SITE + '/api/board'); end = dt.datetime.fromisoformat(board['at'].replace('Z', '+00:00')); last = ledger_at(end.timestamp())
    rows = [(p['from'], r) for p in board['periods'] for r in p['rows']]; picked = random.Random(len(rows)).sample(rows, min(MANY, len(rows)))
    coins, starts, price = {}, {}, {}
    now = dollars(str((end - dt.timedelta(days=1 if board['at'].endswith('T00:00:00Z') else 0)).date())); bad = done = 0; widest = D(0)
    for start, r in sorted(picked, key=lambda x: x[0]):
        if start not in starts: starts[start] = ledger_at(dt.datetime.fromisoformat(start + 'T00:00:00+00:00').timestamp()); price[start] = dollars(str(dt.date.fromisoformat(start) - dt.timedelta(days=1)))
        a = ask('account_info', account=r['amm'], ledger_index=starts[start])['account_data']; e = ask('ledger_entry', index=a['AMMID'], ledger_index=starts[start])['node']
        coin = next(c for c in (e['Asset'], e['Asset2']) if c.get('issuer'))
        x0, t0, s0 = pool(r['amm'], coin, starts[start]); later = pool(r['amm'], coin, last); done += 1
        if not later or not all(later):
            if not r['closed']: bad += 1; print('DIFFERENT', start, r['name'], 'has closed, but the site says it is open')
            continue
        x1, t1, s1 = later
        # Put in $500 of each coin at the pool's rate, hold that slice of the shares, and take the same slice out at the end.
        xrp = D(500) / price[start]; tokens = xrp * t0 / x0; slice_ = xrp / x0 * s0 / s1; one = x1 / t1
        mine = {'pool': (slice_ * x1 + slice_ * t1 * one) * now, 'held': (xrp + tokens * one) * now, 'xrp': 2 * xrp * now}; versus = mine['pool'] / mine['held'] - 1
        off = abs(versus - D(str(r['versus']))); widest = max(widest, off); wrong = [k for k, v in mine.items() if abs(v - D(str(r[k]))) > max(D('0.02'), abs(v) * D('0.02'))]
        if off > max(D('0.0002'), abs(versus) * D('0.0002')) or wrong: bad += 1; print('DIFFERENT', start, r['name'], r['amm'], 'against holding', round(versus, 5), 'site', r['versus'], {k: (round(mine[k], 2), r[k]) for k in mine})
        if done % 20 == 0: print(done, 'checked,', bad, 'different', flush=True)
    print(f'{done} results checked, {bad} different. Widest gap in "against holding": {widest * 100:.4f} percentage points.')
    sys.exit(1 if bad else 0)


main()
