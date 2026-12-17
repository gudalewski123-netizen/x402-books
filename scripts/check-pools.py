"""Checks a pool report a second way, using only Python's standard library.

    python3 scripts/check-pools.py rADDRESS
    python3 scripts/check-pools.py rADDRESS https://x402-books-production.up.railway.app

The app follows a chain of transactions back from the wallet's share record. This reads the wallet's whole history
instead, does its own reading of every balance, and works out fees another way. The two should agree to the cent.
It only reads public data. A very busy wallet can have too much history to check this way, and then it says so.
"""
import datetime, json, math, sys, time, urllib.parse, urllib.request

SERVERS = ['https://s1.ripple.com:51234/', 'https://s2.ripple.com:51234/']
XRP = ('XRP', None)
PAGES = 16  # up to about 250 transactions each


def fetch(url, body=None):
    headers = {'Content-Type': 'application/json', 'User-Agent': 'check-pools'}
    return json.load(urllib.request.urlopen(urllib.request.Request(url, body and json.dumps(body).encode(), headers), timeout=90))


def ledger(method, **params):
    last = 'no reply'
    for i in range(6):
        try:
            r = fetch(SERVERS[i % 2], {'method': method, 'params': [params]})['result']
            if not r.get('error'):
                return r
            last = r['error']
        except OSError as e:
            last = str(e)
        time.sleep(1 + i)
    raise SystemExit(f'The XRP Ledger servers did not answer ({last}).')


def pool_at(amm, index):
    """What the pool held at one ledger, and how many shares there were."""
    a = ledger('amm_info', amm_account=amm, ledger_index=index)['amm']
    side = lambda v: (XRP, int(v) / 1e6) if isinstance(v, str) else ((v['currency'], v['issuer']), float(v['value']))
    return dict([side(a['amount']), side(a['amount2'])]), float(a['lp_token']['value'])


def records(tx):
    """Every ledger record a transaction touched: how it was touched, its type, and its values after and before."""
    for node in tx['meta']['AffectedNodes']:
        for how, n in node.items():
            yield how, n['LedgerEntryType'], n.get('FinalFields') or n.get('NewFields') or {}, n.get('PreviousFields', {})


def line(how, after, before):
    now = float(after['Balance']['value'])
    return now, 0 if how == 'CreatedNode' else float(before['Balance']['value']) if 'Balance' in before else now


def coin_change(tx, wallet, coin):
    total = int(tx['tx_json']['Fee']) / 1e6 if coin == XRP and tx['tx_json']['Account'] == wallet else 0  # the network fee isn't pool money
    for how, kind, after, before in records(tx):
        if coin == XRP and kind == 'AccountRoot' and after.get('Account') == wallet and 'Balance' in before:
            total += (int(after['Balance']) - int(before['Balance'])) / 1e6
        if coin != XRP and kind == 'RippleState' and after['Balance']['currency'] == coin[0]:
            low, high = after['LowLimit']['issuer'], after['HighLimit']['issuer']
            if wallet in (low, high) and (coin[1] == wallet or coin[1] in (low, high)):
                now, was = line(how, after, before)
                total += (now - was) * (1 if low == wallet else -1)
    return total


def share_changes(wallet, amms, newest):
    """Each change in the wallet's share of each pool, oldest first, back to when it last held none. Also the pools it couldn't finish."""
    left, found, seen = set(amms), {a: [] for a in amms}, set()
    for _ in range(PAGES):
        page = ledger('account_tx', account=wallet, ledger_index_min=-1, ledger_index_max=newest, limit=400, api_version=2)
        for tx in page['transactions']:
            if tx['hash'] in seen:
                continue
            seen.add(tx['hash'])
            for how, kind, after, before in records(tx):
                if kind != 'RippleState':
                    continue
                for amm in [a for a in left if {after['LowLimit']['issuer'], after['HighLimit']['issuer']} == {wallet, a}]:
                    now, was = map(abs, line(how, after, before))
                    if now != was:
                        found[amm].insert(0, (tx, was, now))
                    if was <= 1e-9 * now:
                        left.discard(amm)
        if not left or not page.get('marker'):
            break
        newest = page['transactions'][-1]['ledger_index']
    return found, left


def rework(report, pool, changes):
    """The pool's value now, its result against holding, and its fees, in today's dollars."""
    held, shares = pool_at(pool['amm'], report['ledger'])
    other = next(c for c in held if c != XRP)
    price = {XRP: report['xrpUsd'], other: report['xrpUsd'] * held[XRP] / held[other]}
    depth = lambda coins, all_shares: math.sqrt(coins[XRP] * coins[other]) / all_shares
    net, fees, cost = 0, 0, 0
    for tx, was, now in changes:
        each = depth(*pool_at(pool['amm'], tx['ledger_index']))
        dollars = sum(coin_change(tx, report['address'], c) * price[c] for c in held)
        net += dollars
        if now > was:
            cost += (now - was) * each
        else:
            average = cost / was
            fees += dollars * (each - average) / each
            cost -= average * (was - now)
    mine, each = changes[-1][2], depth(held, shares)
    value = 2 * mine / shares * held[XRP] * price[XRP]
    return value, value + net, fees + value * (each - cost / mine) / each


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    site = (sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:4020').rstrip('/')
    try:
        report = fetch(f'{site}/api/pools?' + urllib.parse.urlencode({'address': sys.argv[1]}))
    except urllib.error.HTTPError as e:
        raise SystemExit(json.load(e).get('error', str(e)))
    except OSError as e:
        raise SystemExit(f'Could not reach {site}. Is the app running? ({e})')
    pools = {p['amm']: p for p in report['pools'] if p['status'] == 'ok' and any(c['name'] == 'XRP' for c in p['coins'])}
    print(f"{len(pools)} of {len(report['pools'])} pools can be checked, at {report['at']}")
    changes, unfinished = share_changes(report['address'], pools, report['ledger'])
    wrong = checked = 0
    for amm, p in pools.items():
        if amm in unfinished:
            print(f"  --     {p['name']}: too much history to check this way")
            continue
        mine, theirs = rework(report, p, changes[amm]), (p['usd']['now'], p['usd']['difference'], p['usd']['fees'])
        # Both sides round to a cent, so allow one, plus a millionth for the ledger's own rounding.
        good = len(changes[amm]) == p['changes'] and all(abs(a - b) <= 0.011 + 1e-6 * abs(mine[0]) for a, b in zip(mine, theirs))
        checked += 1
        wrong += not good
        print(f"  {'agree ' if good else 'DIFFER'} {p['name']}: now, against holding, fees = " + ', '.join(f'{v:,.2f}' for v in mine) + ('' if good else f" here, but {theirs} in the report ({len(changes[amm])} changes here, {p['changes']} there)"))
    print(f'{checked - wrong} of {checked} agree' if checked else 'Nothing could be checked this way')
    sys.exit(1 if wrong else 0)


if __name__ == '__main__':
    main()
