import { ME, RLUSD } from './helpers.js';
export const CAT = { currency: 'CAT', issuer: 'rhWTXC2m2gGGA9WozUaoMm6kLAVPb1tcS3' }, DOG = { currency: 'DOG', issuer: 'rM8kmmnz5qPMg7V3r7SHYXgDGvm8PhzLvM' };
export const AMM = 'rnHPUT273c6tRJ4va782thQ6AJLc2LBHX5', SHARES = { currency: '03B245BE580EC4F4386A751C084489EC4B514A2F', issuer: AMM };
const key = (c) => `${c.currency}|${c.issuer ?? ''}`, XRP = { currency: 'XRP' };

/**
 * A stand-in ledger for one wallet that keeps its balances. Each event: { type, date, by, to, xrp, fee, tokens: [[coin, change]], result, ledger }.
 * `pools`: { [key of a coin]: { from, to, xrp, held } } is what one coin was worth, between the ledgers `from` and `to` if given. `lp` is the state of the pool AMM.
 */
export function walletLedger({ events, pools = {}, lp = null, page = 100, broken = [], extraLines = [], off = {}, sequence = 1 }) {
  const held = new Map(); let drops = 0;
  const txs = events.map((e, i) => {
    const mine = (e.by ?? ME) === ME, fee = mine ? Math.round((e.fee ?? 0.000012) * 1e6) : 0, nodes = [], was = drops; drops += Math.round((e.xrp ?? 0) * 1e6) - fee;
    if (drops !== was) nodes.push(i === 0 && !mine ? { CreatedNode: { LedgerEntryType: 'AccountRoot', LedgerIndex: 'A', NewFields: { Account: ME, Balance: String(drops) } } }
      : { ModifiedNode: { LedgerEntryType: 'AccountRoot', LedgerIndex: 'A', FinalFields: { Account: ME, Balance: String(drops) }, PreviousFields: { Balance: String(was) } } });
    for (const [c, change] of e.tokens ?? []) {
      const before = held.get(key(c)) ?? 0, after = Math.round((before + change) * 1e9) / 1e9, low = ME < c.issuer, v = (x) => ({ currency: c.currency, issuer: 'rrrrrrrrrrrrrrrrrrrrBZbvji', value: String(low ? x : -x) }); held.set(key(c), after);
      const side = (a) => ({ currency: c.currency, issuer: a, value: '0' });
      nodes.push({ ModifiedNode: { LedgerEntryType: 'RippleState', LedgerIndex: key(c), FinalFields: { Balance: v(after), LowLimit: side(low ? ME : c.issuer), HighLimit: side(low ? c.issuer : ME) }, PreviousFields: { Balance: v(before) } } });
    }
    return { validated: true, hash: `T${i}`, ledger_index: e.ledger ?? 100 + i, close_time_iso: e.date.length > 10 ? e.date : `${e.date}T10:00:00Z`,
      tx_json: { TransactionType: e.type, Account: e.by ?? ME, ...(e.to ? { Destination: e.to } : {}), Fee: String(Math.round((e.fee ?? 0.000012) * 1e6)) }, meta: { TransactionResult: e.result ?? 'tesSUCCESS', TransactionIndex: i, AffectedNodes: nodes } };
  });
  const calls = [];
  const call = async (method, p) => {
    calls.push([method, p]); if (broken.includes(method)) return { error: 'noNetwork' };
    if (method === 'account_info') return events.length ? { ledger_index: 900, account_data: { Balance: String(drops + Math.round((off.xrp ?? 0) * 1e6)), Sequence: sequence } } : { error: 'actNotFound' };
    if (method === 'account_lines') return { ledger_index: 900, lines: [...[...held].map(([k, v]) => { const [currency, account] = k.split('|'); return { account, currency, balance: String(v + (off[k] ?? 0)) }; }), ...extraLines] };
    if (method === 'account_tx') {
      if (p.forward) return { transactions: txs.slice(0, p.limit) };
      const all = txs.filter((t) => t.ledger_index <= p.ledger_index_max && t.ledger_index >= p.ledger_index_min).reverse(), from = p.marker?.seq ?? 0, more = from + page < all.length;
      return { transactions: all.slice(from, from + page), ...(more ? { marker: { ledger: all[from + page].ledger_index, seq: from + page } } : {}) };
    }
    if (method === 'amm_info' && p.amm_account) return p.amm_account === AMM && lp ? { amm: { account: AMM, amount: String(lp[0] * 1e6), amount2: { ...lp[3], value: String(lp[1]) }, lp_token: { ...SHARES, value: String(lp[2]) } } } : { error: 'actNotFound' };
    if (method === 'amm_info') { const found = pools[key(p.asset2)]; return found && (found.from ?? 0) <= p.ledger_index && p.ledger_index <= (found.to ?? Infinity) ? { amm: { account: 'rX', amount: String(found.xrp * 1e6), amount2: { ...p.asset2, value: String(found.held) }, lp_token: { currency: '03', issuer: 'rX', value: '1' } } } : { error: 'actNotFound' }; }
    if (method === 'tx') return txs.find((t) => t.hash === p.transaction) ?? { error: 'txnNotFound' };
    throw new Error(method);
  };
  return Object.assign(call, { calls, key });
}
export { key, XRP, RLUSD };
