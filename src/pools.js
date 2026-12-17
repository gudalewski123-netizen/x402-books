import { getBalanceChanges } from 'xrpl';
import { rpc } from './ledger.js';
import { codeName } from './classify.js';
import { DOLLARS } from './constants.js';

const MAX_PAGES = 25, MAX_POOLS = 60, MAX_STEPS = 60, AT_ONCE = 6;
/** Runs `fn` over a list, `n` at a time, and keeps the order. */
export async function several(list, n, fn) {
  const todo = [...list.entries()], done = [];
  await Promise.all(Array.from({ length: n }, async () => { for (let t; (t = todo.shift());) done[t[0]] = await fn(t[1]); }));
  return done;
}

/**
 * Keeps answers that can never change: settled transactions, and a pool as it was at a past ledger. A report that ran
 * out of time then carries on from there when it is asked for again. Holds the newest `max` answers.
 */
export function remember(call, max = 3000) {
  const kept = new Map();
  return async (method, p) => {
    const key = method === 'tx' ? p.transaction : method === 'amm_info' && Number.isInteger(p.ledger_index) ? `${p.amm_account ?? [p.asset, p.asset2].map(coinKey)}@${p.ledger_index}` : null;
    if (key && kept.has(key)) return kept.get(key);
    const r = await call(method, p);
    if (key && (method === 'tx' ? r.validated && r.meta : r.amm)) { kept.set(key, r); if (kept.size > max) kept.delete(kept.keys().next().value); }
    return r;
  };
}
export const history = remember(rpc);

const JOIN_OR_LEAVE = new Set(['AMMCreate', 'AMMDeposit', 'AMMWithdraw']);
export const DUST = 1e-9; // a share this small next to the one after it is a rounding leftover, so it counts as zero

export const cents = (v) => Math.round(v * 100) / 100 + 0; // + 0 turns -0 into 0
const isXrp = (c) => c.currency === 'XRP' && !c.issuer;
/** Whether a pool holds nothing with a price of its own: no XRP and no official dollar token. */
export const twoTokens = (pool) => !pool.coins.some((c) => isXrp(c) || dollarName(c));
const dollarName = (c) => DOLLARS.get(`${c.currency}.${c.issuer}`);
export function coinName(c) {
  if (isXrp(c)) return 'XRP';
  const name = codeName(c.currency ?? '');
  return dollarName(c) ?? (['RLUSD', 'USDC', 'XRP'].includes(name) ? `${name} (not official)` : name);
}

export function readPool(amm) {
  const side = (a) => {
    if (typeof a === 'string') return { coin: { currency: 'XRP' }, held: Number(a) / 1e6 };
    if (!a?.currency) throw new Error('This pool holds a kind of token the report can\'t read');
    return { coin: { currency: a.currency, issuer: a.issuer }, held: Number(a.value) };
  };
  const sides = [side(amm.amount), side(amm.amount2)];
  return { coins: sides.map((s) => s.coin), held: sides.map((s) => s.held), shares: Number(amm.lp_token.value) };
}
/** What one share is worth in the pool's own terms. Trades can't change it, except through the fees they pay. */
const growth = (pool) => Math.sqrt(pool.held[0] * pool.held[1]) / pool.shares;

/** What one of each coin was worth, in dollars or pounds (`money`): XRP at the day's close and the other coin at the pool's rate, or from an official dollar token. `pool.via` can say what one of two ordinary tokens was worth in XRP. */
export function worthEach(pool, prices, date, money = 'usd') {
  const anchor = pool.via?.i ?? pool.coins.findIndex(isXrp), known = anchor >= 0 ? anchor : pool.coins.findIndex(dollarName);
  const one = known >= 0 ? prices[money](anchor >= 0 ? 'XRP' : 'RLUSD', 1, date) : null;
  if (!one) return null;
  const each = [0, 0]; each[known] = Number(one) * (pool.via?.xrp ?? 1); each[1 - known] = each[known] * pool.held[known] / pool.held[1 - known];
  return each;
}

/** How one transaction changed the wallet's share of a pool, and which transaction changed it before that. */
function shareChange(meta, wallet, amm) {
  for (const n of meta.AffectedNodes) {
    const [[kind, node]] = Object.entries(n), f = node.FinalFields ?? node.NewFields;
    if (node.LedgerEntryType !== 'RippleState' || !f) continue;
    const low = f.LowLimit.issuer, high = f.HighLimit.issuer;
    if (!((low === wallet && high === amm) || (low === amm && high === wallet))) continue;
    const seen = (b) => Number(b?.value ?? 0) * (low === wallet ? 1 : -1), after = seen(f.Balance);
    return { after, before: kind === 'CreatedNode' ? 0 : node.PreviousFields?.Balance ? seen(node.PreviousFields.Balance) : after, earlier: node.PreviousTxnID };
  }
  return null;
}

/** Every balance one transaction changed for a wallet, and the network fee it paid. */
export const walletChanges = (tx, wallet) => ({ wallet, fee: tx.tx_json.Account === wallet ? Number(tx.tx_json.Fee) / 1e6 : 0, balances: getBalanceChanges(tx.meta).find((c) => c.account === wallet)?.balances ?? [] });

/** The wallet's own change in one coin, before the network fee. A token's issuer holds none of it, so its change shows up as what it owes others. */
export function coinChange({ wallet, fee, balances }, coin) {
  if (isXrp(coin)) return Number(balances.find((b) => b.currency === 'XRP' && !b.issuer)?.value ?? 0) + fee;
  return balances.filter((b) => b.currency === coin.currency && (coin.issuer === wallet ? b.issuer : b.issuer === coin.issuer)).reduce((t, b) => t + Number(b.value), 0);
}

/** Follows the wallet's share record back to when it was last zero. Returns the changes, oldest first, or why it couldn't. */
async function follow({ address, amm, currency, coins, ledger, call, late }) {
  const r = await call('ledger_entry', { ripple_state: { accounts: [address, amm], currency }, ledger_index: ledger });
  let hash = r.node?.PreviousTxnID;
  const changes = [];
  for (let i = 0; i < MAX_STEPS; i++) {
    if (!hash || late()) return { status: 'unread' };
    const tx = await call('tx', { transaction: hash, api_version: 2 }), step = tx.meta && shareChange(tx.meta, address, amm);
    if (!step) return { status: 'unread' };
    const shares = step.after - step.before;
    if (shares !== 0) {
      if (!JOIN_OR_LEAVE.has(tx.tx_json.TransactionType)) return { status: 'moved' };
      changes.unshift({ shares, ledger: tx.ledger_index, date: tx.close_time_iso, hash, coins: coins.map((c) => coinChange(walletChanges(tx, address), c)) });
    }
    if (Math.abs(step.before) <= DUST * Math.abs(step.after)) return { status: 'ok', changes };
    hash = step.earlier;
  }
  return { status: 'long' };
}

/** Splits what a wallet got out of a pool, or still has in it, into fees and everything else. Average cost, like a stock ledger. */
function work(changes, nowHeld, poolNow) {
  const put = [0, 0], out = [0, 0], fees = [0, 0];
  let shares = 0, basis = 0;
  const take = (units, pool) => { const part = shares > 0 ? Math.max(0, 1 - basis / shares / growth(pool)) : 0; units.forEach((u, i) => { fees[i] += u * part; }); };
  for (const c of changes) {
    if (c.shares > 0) { c.coins.forEach((u, i) => { put[i] -= u; }); basis += c.shares * growth(c.pool); } else { take(c.coins, c.pool); c.coins.forEach((u, i) => { out[i] += u; }); basis *= 1 + c.shares / shares; }
    shares += c.shares;
  }
  take(nowHeld, poolNow);
  return { put, out, fees };
}

/** Servers may list a pool's two coins in either order, so put them in the order of another reading of it. */
export function lineUp(pool, like) { if (coinKey(pool.coins[0]) !== coinKey(like.coins[0])) { pool.coins.reverse(); pool.held.reverse(); if (pool.via) pool.via.i = 1 - pool.via.i; } }

async function poolRow({ address, line, pool, ledger, at, prices, call, late }) {
  const nowHeld = pool.held.map((h) => (h * line.shares) / pool.shares), each = worthEach(pool, prices, at);
  const worth = (units, rate = each) => units.reduce((t, u, i) => t + u * rate[i], 0);
  const row = { amm: line.amm, name: pool.coins.map(coinName).join(' / '), shareOfPool: line.shares / pool.shares, since: null, status: 'unread', changes: null,
    coins: pool.coins.map((c, i) => ({ name: coinName(c), issuer: c.issuer ?? null, put: null, out: null, now: nowHeld[i] })),
    usd: { now: each && cents(worth(nowHeld)), out: null, held: null, difference: null, fees: null, moves: null, putThen: null, outThen: null } };
  const { status, changes } = await follow({ address, amm: line.amm, currency: line.currency, coins: pool.coins, ledger, call, late });
  row.status = status;
  if (status !== 'ok') return row;
  await several(changes, 3, async (c) => {
    const r = late() ? {} : await call('amm_info', { amm_account: line.amm, ledger_index: c.ledger });
    if (!r.amm) { row.status = 'unread'; return; }
    c.pool = readPool(r.amm);
    lineUp(c.pool, pool);
  });
  if (row.status !== 'ok') return row;
  const { put, out, fees } = work(changes, nowHeld, pool);
  row.since = changes[0].date; row.changes = changes.length;
  row.coins.forEach((c, i) => { c.put = put[i]; c.out = out[i]; });
  if (!each) { row.status = 'unpriced'; return row; }
  const then = (pick) => {
    let total = 0;
    for (const c of changes.filter(pick)) { const rate = worthEach(c.pool, prices, c.date); if (!rate) return null; total += Math.abs(worth(c.coins, rate)); }
    return cents(total);
  };
  // Round once, then get the rest by adding up, so that every row foots.
  const u = row.usd;
  u.out = cents(worth(out)); u.difference = cents(worth(nowHeld) + worth(out) - worth(put)); u.fees = cents(worth(fees));
  u.moves = cents(u.difference - u.fees); u.held = cents(u.now + u.out - u.difference);
  u.putThen = then((c) => c.shares > 0); u.outThen = then((c) => c.shares < 0);
  return row;
}
export const coinKey = (c) => `${c.currency}.${c.issuer ?? ''}`;

const WHY = {
  moved: 'shares arrived or left some other way than joining or leaving the pool',
  long: `there were more than ${MAX_STEPS} changes to follow`,
  unread: 'reading the history from the ledger took too long or failed. Check again and it carries on from there',
  unpriced: 'there was no dollar price for either coin',
};

/** Every pool share a wallet holds, and the ledger that was read. `marker` is left over when there were too many tokens to read. */
export async function sharesHeld(address, call, late) {
  const found = [];
  let ledger = 'validated', marker, pages = 0;
  do {
    const r = await call('account_lines', { account: address, ledger_index: ledger, limit: 400, ...(marker ? { marker } : {}) });
    if (r.error === 'actNotFound') break;
    if (r.error) throw new Error(`The XRP Ledger servers did not answer (${r.error})`);
    ledger = r.ledger_index ?? ledger; marker = r.marker;
    for (const l of r.lines) if (/^03[0-9A-F]{38}$/.test(l.currency) && Number(l.balance) > 0) found.push({ amm: l.account, currency: l.currency, shares: Number(l.balance) });
  } while (marker && ++pages < MAX_PAGES && !late());
  return { ledger, found, marker };
}

/** For every pool a wallet is in now: fees earned, what price moves cost, and the difference against holding the same coins. */
export async function poolReport(address, { call = history, prices, at = new Date().toISOString(), maxMs = 25_000 }) {
  const started = Date.now(), late = () => Date.now() - started >= maxMs;
  const { ledger, found, marker } = await sharesHeld(address, call, late);

  let failed = 0;
  const open = (await several(found.slice(0, MAX_POOLS), AT_ONCE, async (line) => {
    const r = await call('amm_info', { amm_account: line.amm, ledger_index: ledger });
    if (!r.amm) { if (r.error && !['actMalformed', 'actNotFound'].includes(r.error)) failed++; return null; }
    try { return { line, pool: readPool(r.amm) }; } catch { failed++; return null; }
  })).filter(Boolean);
  // Biggest first, so that if time runs out it is the small ones that are missing.
  const size = ({ line, pool }) => { const e = worthEach(pool, prices, at); return e ? (pool.held[0] * e[0] * line.shares) / pool.shares : 0; };
  open.sort((a, b) => size(b) - size(a));
  const pools = await several(open, AT_ONCE, (o) => poolRow({ address, ...o, ledger, at, prices, call, late }));

  const ok = pools.filter((p) => p.status === 'ok'), sum = (k) => (ok.some((p) => p.usd[k] === null) ? null : cents(ok.reduce((t, p) => t + p.usd[k], 0)));
  const totals = { counted: ok.length, ...Object.fromEntries(['now', 'out', 'held', 'difference', 'fees', 'moves', 'putThen', 'outThen'].map((k) => [k, sum(k)])) };
  const notes = [];
  if (marker) notes.push('This address has too many tokens to read them all, so some pools may be missing.');
  for (const [status, why] of Object.entries(WHY)) {
    const n = pools.filter((p) => p.status === status).length;
    if (n) notes.push(`${n === 1 ? '1 pool is' : `${n} pools are`} left out of the totals because ${why}.`);
  }
  if (failed) notes.push(`${failed === 1 ? '1 pool' : `${failed} pools`} could not be read at all, so ${failed === 1 ? 'it is' : 'they are'} missing from this report.`);
  if (found.length > MAX_POOLS) notes.push(`This wallet is in about ${found.length} pools. Only ${MAX_POOLS} were looked at.`);
  const xrp = prices.usd('XRP', 1, at);
  return { address, network: 'xrpl:0', ledger, at, xrpUsd: xrp && Number(xrp), pools, totals, notes, complete: !failed && !pools.some((p) => p.status === 'unread') };
}
