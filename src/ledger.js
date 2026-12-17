const SERVERS = (process.env.XRPL_RPC_URLS ?? 'https://xrplcluster.com/,https://s2.ripple.com:51234/,https://s1.ripple.com:51234/').split(',');
const PAGE = 200;

export async function rpc(method, params, servers = SERVERS) {
  let last = 'no reply';
  for (let i = 0; i < 5; i++) {
    try {
      const res = await fetch(servers[i % servers.length], {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ method, params: [params] }), signal: AbortSignal.timeout(8_000),
      });
      const result = res.ok ? (await res.json()).result : { error: `HTTP ${res.status}` };
      if (result && (!result.error || ['actNotFound', 'txnNotFound'].includes(result.error))) return result;
      last = result?.error ?? last;
      if (result?.error === 'actMalformed') break;
    } catch (e) { last = e.name; }
    await new Promise((r) => setTimeout(r, 400 * (i + 1)));
  }
  return { error: last };
}

const history = (account, extra) => ({ account, ledger_index_min: -1, ledger_index_max: -1, api_version: 2, ...extra });

/**
 * Reads an account's history, newest first, back to `from`, or until it has read `maxEntries` or run for `maxMs`.
 * Pages by ledger number, not by the servers' own page markers: servers disagree on whether a marker's entry has
 * already been sent, so changing server part-way would skip a payment or count it twice.
 */
export async function scan(address, { from, maxEntries = 6000, maxMs = 20_000, rpc: call = rpc }) {
  const started = Date.now();
  const entries = [], seen = new Set();
  let newestLedger = -1, scannedTo = null;
  for (;;) {
    const r = await call('account_tx', history(address, { limit: PAGE, ledger_index_max: newestLedger }));
    if (r.error === 'actNotFound') break;
    if (r.error) throw new Error(`The XRP Ledger servers did not answer (${r.error})`);
    const fresh = r.transactions.filter((e) => !seen.has(e.hash));
    for (const e of fresh) {
      seen.add(e.hash); scannedTo = e.close_time_iso;
      if (e.close_time_iso < from) return { entries, complete: true, scannedTo: null };
      entries.push(e);
    }
    if (!r.marker) break;
    // No new entries means one ledger holds more than a page, so there is no way past it by number.
    if (!fresh.length || seen.size >= maxEntries || Date.now() - started >= maxMs) return { entries, complete: false, scannedTo };
    newestLedger = r.transactions.at(-1).ledger_index;
  }
  return { entries, complete: true, scannedTo: null };
}

const funderCache = new Map();
/** The wallet whose payment created this one, or null. It never changes, so it is remembered. */
export async function firstFunder(address, call = rpc) {
  if (call === rpc && funderCache.has(address)) return funderCache.get(address);
  const r = await call('account_tx', history(address, { limit: 1, forward: true }));
  if (r.error) throw new Error(r.error);
  const tx = r.transactions[0]?.tx_json;
  const funder = tx?.TransactionType === 'Payment' && tx.Destination === address ? tx.Account : null;
  if (call === rpc) funderCache.set(address, funder);
  return funder;
}
