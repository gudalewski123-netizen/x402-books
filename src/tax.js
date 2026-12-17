import { rpc } from './ledger.js';
import { DUST, cents, coinChange, coinName, history, lineUp, readPool, several, sharesHeld, twoTokens, walletChanges, worthEach } from './pools.js';

const KINDS = ['AMMDeposit', 'AMMWithdraw', 'AMMCreate', 'AMMClawback'];
const NEW_RULES = '2027-04-06'; // the draft law on pools applies to transactions from this day
const KEEP_MS = 60 * 60_000;
// These two servers can list one type of transaction at a time. Others ignore the request and send everything, which is slower but still right.
const BY_TYPE = process.env.XRPL_RPC_URLS ? undefined : ['https://s2.ripple.com:51234/', 'https://s1.ripple.com:51234/'];
const ask = (method, p) => (method === 'account_tx' ? rpc(method, p, BY_TYPE) : history(method, p));

const london = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' });
export const ukDay = (iso) => london.format(new Date(iso));
export function taxYear(day) {
  const start = Number(day.slice(0, 4)) - (day.slice(5) < '04-06' ? 1 : 0);
  return `${start}/${String((start + 1) % 100).padStart(2, '0')}`;
}
const addDays = (day, n) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * What each lot of pool shares that left had cost. `moves` are { day, shares (minus for leaving), gbp }. The order is the same day, then
 * shares acquired in the next 30 days, then the average cost of the rest (TCGA 1992 s.105, s.106A and s.104). Gives null for joins.
 */
export function matchShares(moves) {
  const days = new Map();
  for (const m of moves) {
    const d = days.get(m.day) ?? { day: m.day, in: 0, paid: 0, out: 0, cost: 0 }; days.set(m.day, d);
    if (m.shares > 0) { d.in += m.shares; d.paid += m.gbp; } else d.out -= m.shares;
  }
  const list = [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
  for (const d of list) {
    d.each = d.in ? d.paid / d.in : 0; d.same = Math.min(d.in, d.out);
    d.cost = d.same * d.each; d.inLeft = d.in - d.same; d.outLeft = d.out - d.same; d.soon = 0;
  }
  for (const d of list) for (const a of list) {
    if (!d.outLeft || a.day <= d.day || a.day > addDays(d.day, 30)) continue;
    const n = Math.min(d.outLeft, a.inLeft); d.cost += n * a.each; d.outLeft -= n; a.inLeft -= n; d.soon += n;
  }
  let pool = 0, paid = 0;
  for (const d of list) {
    pool += d.inLeft; paid += d.inLeft * d.each;
    if (!d.outLeft) continue;
    const gone = pool > 0 ? paid * Math.min(1, d.outLeft / pool) : 0; d.cost += gone; paid -= gone; pool = Math.max(0, pool - d.outLeft);
  }
  return moves.map((m) => {
    if (m.shares > 0) return null;
    const d = days.get(m.day), part = -m.shares / d.out;
    return { cost: d.cost * part, sameDay: d.same * part, within30: d.soon * part, average: d.outLeft * part };
  });
}

/** Each pool whose shares a transaction changed for the wallet, with the number before and after. */
function shareMoves(meta, wallet) {
  const out = [];
  for (const n of meta.AffectedNodes) {
    const [[kind, node]] = Object.entries(n), f = node.FinalFields ?? node.NewFields;
    if (node.LedgerEntryType !== 'RippleState' || !/^03[0-9A-F]{38}$/.test(f?.Balance?.currency ?? '')) continue;
    const low = f.LowLimit.issuer, high = f.HighLimit.issuer;
    if (low !== wallet && high !== wallet) continue;
    const seen = (b) => Number(b.value) * (low === wallet ? 1 : -1), after = seen(f.Balance);
    const before = kind === 'CreatedNode' ? 0 : node.PreviousFields?.Balance ? seen(node.PreviousFields.Balance) : after;
    if (after !== before) out.push({ amm: low === wallet ? high : low, before, after });
  }
  return out;
}

/**
 * Reads every join and exit, newest first, one type of transaction at a time. What has been read is kept in `s`, so a later call
 * carries on. Pages by ledger number, so that changing server part-way can't skip one, and by marker only inside one busy ledger.
 */
async function readMoves(s, { address, call, late, maxEvents }) {
  await Promise.all(KINDS.map(async (kind) => {
    const k = s.kinds[kind] ??= { max: s.ledger };
    while (!k.done && !late() && s.moves.size <= maxEvents) {
      const r = await call('account_tx', { account: address, tx_type: kind, ledger_index_min: -1, ledger_index_max: k.max, limit: 400, api_version: 2, ...(k.marker ? { marker: k.marker } : {}) });
      if (r.error && r.error !== 'actNotFound') throw new Error(`The XRP Ledger servers did not answer (${r.error})`);
      for (const tx of r.transactions ?? []) {
        k.readTo = tx.close_time_iso.slice(0, 10);
        if (!KINDS.includes(tx.tx_json.TransactionType)) continue; // a failed try changes no shares, so it drops out below
        const lines = shareMoves(tx.meta, address);
        if (lines.length) s.moves.set(tx.hash, { hash: tx.hash, ledger: tx.ledger_index, order: tx.meta.TransactionIndex, date: tx.close_time_iso, type: tx.tx_json.TransactionType, lines, changes: walletChanges(tx, address) });
      }
      if (!r.marker) k.done = true; else if (r.marker.ledger < k.max) { k.max = r.marker.ledger; k.marker = undefined; } else k.marker = r.marker;
    }
  }));
  return KINDS.every((kind) => s.kinds[kind].done);
}

/** What one token of a two-token pool was worth in XRP, from whichever token had the deeper XRP pool at that moment. Null if neither had one. */
async function viaXrp(pool, ledger, call) {
  const found = await Promise.all(pool.coins.map(async (coin, i) => {
    const r = await call('amm_info', { asset: { currency: 'XRP' }, asset2: coin, ledger_index: ledger });
    if (!r.amm) { if (r.error !== 'actNotFound') throw new Error('unread'); return null; }
    const { coins, held } = readPool(r.amm), x = coins.findIndex((c) => c.currency === 'XRP');
    return held[1 - x] ? { i, xrp: held[x] / held[1 - x], depth: held[x] } : null;
  }));
  return found.filter(Boolean).sort((a, b) => b.depth - a.depth)[0] ?? null;
}

/** One pool's joins and exits as rows, oldest first. */
function poolRows(amm, moves, held, prices) {
  const like = moves[0].line.pool, name = like.coins.map(coinName).join(' / ');
  const rows = moves.map((m) => {
    const { pool } = m.line; lineUp(pool, like);
    const shares = m.after - m.before, each = worthEach(pool, prices, m.date, 'gbp'), day = ukDay(m.date), joined = shares > 0;
    const coins = like.coins.map((c, i) => {
      const units = coinChange(m.changes, c);
      return { name: coinName(c), issuer: c.issuer ?? null, units, gbp: each && cents(Math.abs(units) * each[i]), entitled: joined ? (shares / pool.shares) * pool.held[i] : null };
    });
    return { amm, name, kind: joined ? 'join' : 'leave', date: m.date, day, year: taxYear(day), shares, coins, gbp: each && cents(coins[0].gbp + coins[1].gbp), cost: null, gain: null, matched: null, hash: m.hash };
  });
  // Each change has to follow on from the one before, from nothing up to what the wallet holds now.
  const near = (a, b) => Math.abs(a - b) <= DUST * Math.max(Math.abs(a), Math.abs(b), 1e-6);
  const unbroken = moves.every((m, i) => near(m.before, moves[i - 1]?.after ?? 0) && m.type !== 'AMMClawback') && near(moves.at(-1).after, held);
  const status = !unbroken ? 'moved' : rows.some((r) => r.gbp === null) ? 'unpriced' : 'ok';
  if (status === 'ok') {
    const old = rows.filter((r) => r.day < NEW_RULES), later = rows.filter((r) => r.day >= NEW_RULES && r.kind === 'join');
    matchShares(old).forEach((m, i) => {
      // Shares bought back under the new rules: which rules match them to an earlier exit isn't settled, so don't guess.
      if (!m || later.some((r) => r.day <= addDays(old[i].day, 30))) return;
      const { cost, ...matched } = m; Object.assign(old[i], { cost: cents(cost), gain: cents(old[i].gbp - cents(cost)), matched });
    });
  }
  return { pool: { amm, name, status, left: held === 0 }, rows };
}

function byYear(rows) {
  const years = new Map();
  for (const r of rows) {
    const y = years.get(r.year) ?? { year: r.year, joins: 0, given: 0, exits: 0, proceeds: 0, cost: 0, gain: 0, leftOut: 0 }; years.set(r.year, y);
    if (r.kind === 'join') y.joins++; else y.exits++;
    if (r.kind === 'join' ? r.gbp === null : r.gain === null) y.leftOut++;
    else if (r.kind === 'join') y.given = cents(y.given + r.gbp);
    else { y.proceeds = cents(y.proceeds + r.gbp); y.cost = cents(y.cost + r.cost); y.gain = cents(y.gain + r.gain); }
  }
  return [...years.values()].sort((a, b) => (a.year < b.year ? 1 : -1));
}

const unfinished = new Map();
/**
 * Every time a wallet joined or left an XRPL pool, in sterling and by UK tax year, with the gain on the shares that left. When time
 * runs out it gives `complete: false` and no figures, because part of a history would give wrong ones. Asking again carries on.
 */
export async function taxReport(address, { call = ask, prices, at = new Date().toISOString(), maxMs = 25_000, maxEvents = 1000, progress = unfinished }) {
  const started = Date.now(), late = () => Date.now() - started >= maxMs;
  for (const [a, old] of progress) if (Date.now() - old.begun > KEEP_MS) progress.delete(a);
  let s = progress.get(address);
  if (!s) {
    const { ledger, found, marker } = await sharesHeld(address, call, late);
    s = { begun: Date.now(), at, ledger, held: new Map(found.map((f) => [f.amm, f.shares])), tooMany: Boolean(marker), kinds: {}, moves: new Map() };
    progress.set(address, s); if (progress.size > 50) progress.delete(progress.keys().next().value);
  }
  const base = { address, network: 'xrpl:0', ledger: s.ledger, at: s.at };
  const stop = () => {
    const open = Object.values(s.kinds).filter((k) => !k.done && k.readTo).map((k) => k.readTo).sort();
    return { ...base, years: [], rows: [], pools: [], notes: [], complete: false, readTo: open.at(-1) ?? null };
  };
  const finish = (r) => { progress.delete(address); return { ...base, ...r, complete: true }; };

  const all = await readMoves(s, { address, call, late, maxEvents });
  if (s.moves.size > maxEvents) return finish({ years: [], rows: [], pools: [], notes: [`This wallet joined or left pools more than ${maxEvents.toLocaleString('en-GB')} times, which is too many for this page.`] });
  if (!all) return stop();

  const byPool = new Map([...s.held.keys()].map((amm) => [amm, []]));
  for (const m of [...s.moves.values()].sort((a, b) => a.ledger - b.ledger || a.order - b.order)) for (const line of m.lines) byPool.set(line.amm, [...(byPool.get(line.amm) ?? []), { ...m, ...line, line }]);
  let unread = false;
  const other = new Set(); // pools holding a kind of token readPool can't read
  const read = (amm, r) => { try { return readPool(r.amm); } catch { other.add(amm); return null; } };
  // The pool as it was when each change's ledger closed. An exit that closed the pool leaves nothing to read, so use the ledger before.
  await several([...byPool.values()].flat(), 6, async (m) => {
    for (const ledger of m.after < m.before ? [m.ledger, m.ledger - 1] : [m.ledger]) {
      if (m.line.pool || other.has(m.amm) || late()) break;
      const r = await call('amm_info', { amm_account: m.amm, ledger_index: ledger });
      if (!r.amm) continue;
      const pool = read(m.amm, r);
      if (!pool) break;
      if (twoTokens(pool)) try { pool.via = await viaXrp(pool, ledger, call); } catch { break; }
      m.line.pool = pool;
    }
    if (!m.line.pool && !other.has(m.amm)) unread = true;
  });
  if (unread) return stop();

  const pools = [], rows = [];
  for (const [amm, moves] of byPool) {
    if (moves.length && !other.has(amm)) { const p = poolRows(amm, moves, s.held.get(amm) ?? 0, prices); pools.push(p.pool); rows.push(...p.rows); continue; }
    const r = await call('amm_info', { amm_account: amm, ledger_index: s.ledger }), pool = r.amm && read(amm, r);
    pools.push({ amm, name: pool ? pool.coins.map(coinName).join(' / ') : amm, status: other.has(amm) ? 'other' : 'moved', left: !s.held.has(amm) });
  }
  rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const notes = [], n = (status) => pools.filter((p) => p.status === status).length, some = (k) => (k === 1 ? '1 pool has' : `${k} pools have`);
  if (n('moved')) notes.push(`${some(n('moved'))} no gain worked out, because shares also arrived or left some other way, such as being sent, traded or bid in the pool's auction.`);
  if (n('unpriced')) notes.push(`${some(n('unpriced'))} no gain worked out, because there was no sterling price for either coin on some days.`);
  if (n('other')) notes.push(`${n('other')} ${n('other') === 1 ? 'pool holds' : 'pools hold'} a kind of token this page can't read, so joins and exits there aren't listed.`);
  if (rows.some((r) => r.day >= NEW_RULES)) notes.push('Joins and exits from 6 April 2027 are listed but not worked out, because new rules are due from that day.');
  if (rows.some((r) => r.kind === 'leave' && r.day >= addDays(ukDay(s.at), -30))) notes.push('A gain from the last 30 days changes if the wallet joins the same pool again within 30 days of leaving.');
  if (s.tooMany) notes.push('This wallet has too many tokens to read them all, so a pool it is in now may be missing.');
  return finish({ years: byYear(rows), rows, pools, notes });
}
