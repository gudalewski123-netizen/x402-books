import { DUST, cents, coinName, history, readPool, several, twoTokens, walletChanges, worthEach } from './pools.js';
import { DOLLARS } from './constants.js';
import { ukDay, viaXrp } from './tax.js';

const PAGE = 200, READERS = 3, KEEP_MS = 60 * 60_000, SHARES = /^03[0-9A-F]{38}$/;
const XRP = { currency: 'XRP' }, isXrp = (c) => c.currency === 'XRP' && !c.issuer;
const keyOf = (c) => (isXrp(c) ? 'XRP' : `${c.currency}|${c.issuer}`);
const official = (c) => DOLLARS.get(`${c.currency}.${c.issuer}`);
const silent = (r) => new Error(`The XRP Ledger servers did not answer (${r.error})`);

/** What one transaction did to the wallet's coins, or null if it only paid a fee or moved nothing. */
function readEvent(tx, wallet) {
  const t = tx.tx_json, type = t.TransactionType, { balances, fee } = walletChanges(tx, wallet), moves = new Map();
  for (const b of balances) { const coin = b.currency === 'XRP' && !b.issuer ? XRP : { currency: b.currency, issuer: b.issuer }, m = moves.get(keyOf(coin)) ?? { coin, units: 0 }; m.units += Number(b.value); moves.set(keyOf(coin), m); }
  if (fee) { const m = moves.get('XRP') ?? { coin: XRP, units: 0 }; m.units = Math.round((m.units + fee) * 1e6) / 1e6; moves.set('XRP', m); }
  const list = [...moves.values()].filter((m) => m.units);
  if (!list.length) return null;
  const up = list.some((m) => m.units > 0), down = list.some((m) => m.units < 0), shares = list.find((m) => SHARES.test(m.coin.currency));
  const kind = shares && up && down ? (shares.units > 0 ? 'join' : 'leave') : up && down ? 'swap' : /^NFToken/.test(type) ? 'nft' : up ? 'in' : 'out';
  const other = t.Account === wallet ? t.Destination ?? t.Owner ?? t.Issuer ?? null : t.Account;
  return { hash: tx.hash, ledger: tx.ledger_index, order: tx.meta.TransactionIndex, date: tx.close_time_iso, kind, who: kind === 'in' || kind === 'out' ? other ?? type : null, moves: list };
}

/**
 * Reads the whole history into `s`, so a later call carries on. `s.parts` are stretches of ledgers still to read, { min, max }, each newest
 * first. A reader with nothing to do takes the older half of the longest stretch known to hold more than a page, or waits for one. Pages by
 * ledger number, and by marker only inside one busy ledger.
 */
async function readAll(s, { address, call, late, maxEntries }) {
  const span = (p) => p.max - p.min; let failed = false;
  await Promise.all(Array.from({ length: READERS }, async () => {
    while (s.parts.length && !failed && !late() && s.read <= maxEntries) {
      let part = s.parts.find((p) => !p.busy);
      if (!part) {
        const long = s.parts.filter((p) => p.more && span(p) > 1).sort((a, b) => span(b) - span(a))[0];
        if (!long) { await new Promise((r) => { setTimeout(r, 20); }); continue; }
        const middle = Math.floor((long.min + long.max) / 2); s.parts.push(part = { min: long.min, max: middle - 1 }); long.min = middle;
      }
      part.busy = true;
      try {
        const { max } = part, r = await call('account_tx', { account: address, ledger_index_min: part.min, ledger_index_max: max, limit: PAGE, api_version: 2, ...(part.marker ? { marker: part.marker } : {}) });
        if (r.error && r.error !== 'actNotFound') throw silent(r);
        for (const tx of r.transactions ?? []) {
          if (s.seen.has(tx.hash)) continue;
          s.seen.add(tx.hash); s.read++;
          if (tx.tx_json.Account === address) s.fees += Number(tx.tx_json.Fee) / 1e6;
          const e = readEvent(tx, address); if (e) s.events.push(e);
        }
        // The older half may have been given away while this page was on its way, so stop where it now starts.
        part.more = true;
        if (!r.marker || r.marker.ledger < part.min) s.parts.splice(s.parts.indexOf(part), 1);
        else if (r.marker.ledger < max) { part.max = r.marker.ledger; part.marker = undefined; } else part.marker = r.marker;
      } catch (e) { failed = true; throw e; } finally { part.busy = false; }
    }
  }));
}

/** Everything the wallet holds at one ledger: { ledger, first, held: key to amount, issues, sent: how many transactions it has made }. */
async function readHeld(address, call) {
  const info = await call('account_info', { account: address, ledger_index: 'validated' });
  if (info.error === 'actNotFound') return { ledger: (await call('account_lines', { account: address, ledger_index: 'validated' })).ledger_index ?? null, held: new Map(), issues: false, sent: 0 };
  if (info.error) throw silent(info);
  const ledger = info.ledger_index, held = new Map([['XRP', Number(info.account_data.Balance) / 1e6]]); let marker, issues = false;
  // A wallet numbers its transactions, starting from 1 or, since 2021, from the ledger it was made in.
  const first = (await call('account_tx', { account: address, ledger_index_min: -1, ledger_index_max: -1, forward: true, limit: 1, api_version: 2 })).transactions?.[0]?.ledger_index, n = info.account_data.Sequence;
  const sent = first ? n - (n >= first ? first : 1) : 0;
  do {
    const r = await call('account_lines', { account: address, ledger_index: ledger, limit: 400, ...(marker ? { marker } : {}) });
    if (r.error) throw silent(r);
    for (const l of r.lines) { held.set(keyOf({ currency: l.currency, issuer: l.account }), Number(l.balance)); if (Number(l.balance) < -DUST) issues = true; }
    marker = r.marker;
  } while (marker);
  return { ledger, held, issues, sent, first };
}

/** Puts a value, in pounds or dollars, on every move of one event. Throws when a server didn't answer, so that it is tried again. */
async function value(e, { prices, call, wanted, money }) {
  const known = (c) => (isXrp(c) ? 'XRP' : official(c) ?? null), valued = (asset, n) => { const v = prices[money](asset, Math.abs(n), e.date); return v && cents(Number(v)); };
  const direct = (m) => { const asset = known(m.coin); return asset ? valued(asset, m.units) : undefined; };
  const throughXrp = async (coins) => { const via = await viaXrp({ coins }, e.ledger, call), one = via && prices[money]('XRP', 1, e.date); return one ? { i: via.i, each: Number(one) * via.xrp } : null; };

  if (e.kind === 'join' || e.kind === 'leave') {
    const share = e.moves.find((m) => SHARES.test(m.coin.currency)), coins = e.moves.filter((m) => m !== share); let pool = null;
    for (const ledger of e.kind === 'leave' ? [e.ledger, e.ledger - 1] : [e.ledger]) { // an exit that closed the pool leaves nothing to read
      const r = await call('amm_info', { amm_account: share.coin.issuer, ledger_index: ledger });
      if (!r.amm) { if (!['actNotFound', 'actMalformed'].includes(r.error)) throw new Error('unread'); continue; }
      try { pool = readPool(r.amm); } catch { break; } // a kind of token that can't be read
      if (twoTokens(pool)) pool.via = await viaXrp(pool, ledger, call);
      break;
    }
    const each = pool && worthEach(pool, prices, e.date, money);
    if (pool) share.name = pool.coins.map(coinName).join(' / ');
    for (const m of coins) { const i = pool ? pool.coins.findIndex((c) => keyOf(c) === keyOf(m.coin)) : -1; m.worth = each && i >= 0 ? cents(Math.abs(m.units) * each[i]) : null; }
    share.worth = coins.some((m) => m.worth === null) ? null : cents(coins.reduce((t, m) => t + m.worth, 0));
    return;
  }
  if (e.moves.length === 2 && e.kind === 'swap') {
    // Both sides are worth the same: what the XRP was worth, or the dollars (which come first when counting in dollars), or the token with the deeper XRP pool.
    const xrp = e.moves.find((x) => isXrp(x.coin)), dollars = e.moves.find((x) => official(x.coin)), m = money === 'usd' ? dollars ?? xrp : xrp ?? dollars;
    let worth = m ? direct(m) : null;
    if (!m) { const t = await throughXrp(e.moves.map((x) => x.coin)); worth = t && cents(Math.abs(e.moves[t.i].units) * t.each); }
    for (const x of e.moves) x.worth = worth ?? null;
    return;
  }
  for (const m of e.moves) {
    m.worth = direct(m) ?? null;
    if (known(m.coin) || SHARES.test(m.coin.currency) || !wanted.has(keyOf(m.coin))) continue;
    const t = await throughXrp([m.coin]); m.worth = t && cents(Math.abs(m.units) * t.each);
  }
}

/**
 * What some of a wallet's transactions were worth, a list for each in the order of its moves. The report leaves tokens that only
 * ever arrived without a price. Someone's other wallet may have sold the same token, and then what it was worth matters.
 */
export async function worthOf(address, hashes, { call = history, prices, money = 'gbp' }) {
  const worth = {};
  await several(hashes, 4, async (hash) => {
    const tx = await call('tx', { transaction: hash, api_version: 2 });
    if (tx.error === 'txnNotFound') return;
    if (tx.error) throw silent(tx);
    const e = readEvent(tx, address); if (!e) return;
    await value(e, { prices, call, wanted: new Set(e.moves.map((m) => keyOf(m.coin))), money }); worth[hash] = e.moves.map((m) => m.worth);
  });
  return { address, worth };
}

/** What one share of a pool is worth now: its part of what the pool holds. */
async function shareNow(amm, ledger, call, prices, on) {
  const r = await call('amm_info', { amm_account: amm, ledger_index: ledger });
  if (!r.amm) { if (!['actNotFound', 'actMalformed'].includes(r.error)) throw silent(r); return null; }
  let pool; try { pool = readPool(r.amm); } catch { return null; }
  if (twoTokens(pool)) pool.via = await viaXrp(pool, ledger, call);
  const each = worthEach(pool, prices, on, 'usd');
  return each && pool.shares ? (pool.held[0] * each[0] + pool.held[1] * each[1]) / pool.shares : null;
}

/**
 * What a wallet holds now, each coin at today's price in dollars: XRP at today's close (or the latest of the two days before),
 * the official dollar tokens at $1, other tokens through their XRP pool now, and pool shares at their part of the pool. A token with no XRP pool has none.
 */
export async function heldNow(address, { call = history, prices, at = new Date().toISOString() }) {
  const { ledger, held } = await readHeld(address, call);
  const on = [0, 1, 2].map((n) => new Date(Date.parse(at) - n * 86_400_000).toISOString()).find((d) => prices.usd('XRP', 1, d)), each = on ? Number(prices.usd('XRP', 1, on)) : null, coins = [];
  for (const [k, units] of held) {
    if (units <= DUST) continue;
    const [currency, issuer = null] = k.split('|'), coin = issuer ? { currency, issuer } : XRP;
    let usd = null;
    if (isXrp(coin)) usd = each ?? null;
    else if (official(coin)) usd = 1;
    else if (SHARES.test(currency) && each) usd = await shareNow(issuer, ledger, call, prices, on);
    else if (each) { const via = await viaXrp({ coins: [coin] }, ledger, call); usd = via ? each * via.xrp : null; }
    const shares = SHARES.test(currency); coins.push({ name: shares ? 'Pool shares' : coinName(coin), issuer, kind: shares ? 'shares' : 'coins', units, usd });
  }
  return { address, at, ledger, coins };
}

const SAMPLES = 12;
/**
 * Pool lookups that skip tokens which had no XRP pool at any of a dozen points spread over the wallet's own trades in them. A bot can
 * swap two such tokens thousands of times, and asking about each one would take most of an hour to learn that they have no price.
 * A pool that lived only between those points is missed, and then the token has no price: it is shown as not worked out, never wrong.
 */
function skipping(s, call) {
  const check = async (k) => {
    const ledgers = [...new Set(s.events.filter((e) => e.moves.some((m) => keyOf(m.coin) === k)).map((e) => e.ledger))].sort((a, b) => a - b);
    if (ledgers.length <= SAMPLES) return false;
    const coin = s.events.flatMap((e) => e.moves).find((m) => keyOf(m.coin) === k).coin;
    const at = [...new Set(Array.from({ length: SAMPLES }, (_, j) => ledgers[Math.round((j * (ledgers.length - 1)) / (SAMPLES - 1))]))];
    for (const ledger of at) {
      const r = await call('amm_info', { asset: { currency: 'XRP' }, asset2: { currency: coin.currency, issuer: coin.issuer }, ledger_index: ledger });
      if (r.amm) return false;
      if (r.error !== 'actNotFound') throw new Error('unread');
    }
    return true;
  };
  return async (method, p) => {
    if (method !== 'amm_info' || !p.asset2 || p.asset?.currency !== 'XRP' || p.asset.issuer) return call(method, p);
    const k = keyOf(p.asset2);
    if (!s.poolless.has(k)) s.poolless.set(k, check(k).catch((e) => { s.poolless.delete(k); throw e; }));
    return (await s.poolless.get(k)) ? { error: 'actNotFound' } : call(method, p);
  };
}

const unfinished = new Map();
/**
 * Every swap, pool join or exit, arrival and departure of a wallet's coins, oldest first. In sterling by UK day, which `public/gains.js` turns
 * into gains, or with `money: 'usd'` in dollars and to the second, for `public/us-gains.js`. When time runs out it gives `complete: false` and no events, because part of a history would give wrong figures. Asking again
 * carries on.
 */
export async function swapReport(address, { call = history, prices, at = new Date().toISOString(), maxMs = 25_000, maxEntries = 15_000, progress = unfinished, clock = Date.now, money = 'gbp' }) {
  const started = clock(), late = () => clock() - started >= maxMs, us = money === 'usd', name = `${money}|${address}`;
  for (const [a, old] of progress) if (Date.now() - old.begun > KEEP_MS) progress.delete(a);
  let s = progress.get(name);
  if (!s) {
    const now = await readHeld(address, call);
    s = { begun: Date.now(), at, ...now, parts: [{ min: now.first ?? 1, max: now.ledger }], read: 0, fees: 0, seen: new Set(), events: [], poolless: new Map() };
    progress.set(name, s); if (progress.size > 20) progress.delete(progress.keys().next().value);
  }
  const base = { address, network: 'xrpl:0', ledger: s.ledger, at: s.at, ...(us ? { money } : {}) }, empty = { coins: [], events: [], fees: 0 };
  const stop = () => ({ ...base, ...empty, notes: [], complete: false, read: s.read });
  const finish = (r) => { progress.delete(name); return { ...base, ...empty, ...r, complete: true }; };
  if (s.issues) return finish({ notes: ['This wallet issues tokens of its own, which this page can\'t work out.'] });
  if (s.ledger === null) return finish({ notes: [] });

  if (s.sent <= maxEntries) await readAll(s, { address, call, late, maxEntries });
  if (s.read > maxEntries || s.sent > maxEntries) return finish({ notes: [`This wallet has too many transactions for this page, which reads up to ${maxEntries.toLocaleString('en-GB')}.`] });
  if (s.parts.length) return stop();

  // Tokens that only ever arrived, such as spam, don't need a price.
  const wanted = new Set(s.events.flatMap((e) => e.moves.filter((m) => m.units < 0).map((m) => keyOf(m.coin)))); let unread = false; const lookup = skipping(s, call);
  await several(s.events, 6, async (e) => {
    if (e.valued) return;
    if (late()) { unread = true; return; }
    try { await value(e, { prices, call: lookup, wanted, money }); e.valued = true; } catch { unread = true; }
  });
  if (unread) return stop();

  const events = s.events.sort((a, b) => a.ledger - b.ledger || a.order - b.order), coins = [], index = new Map(), sum = [], gross = [];
  const at_ = (m) => {
    const k = keyOf(m.coin);
    if (!index.has(k)) { index.set(k, coins.length); const shares = SHARES.test(m.coin.currency); coins.push({ name: shares ? 'Pool shares' : coinName(m.coin), issuer: m.coin.issuer ?? null, kind: shares ? 'shares' : 'coins' }); sum.push(0); gross.push(0); }
    const i = index.get(k); if (m.name) coins[i].name = m.name; sum[i] += m.units; gross[i] += Math.abs(m.units); return i;
  };
  const out = events.map((e) => ({ ...(us ? { at: e.date, n: e.order } : { day: ukDay(e.date) }), kind: e.kind, who: e.who, hash: e.hash, moves: e.moves.map((m) => [at_(m), m.units, m.worth]) }));
  // What came in less what went out has to be what the wallet holds. If it isn't, something moved that this page can't see.
  for (const [k, i] of index) { const want = s.held.get(k) ?? 0, got = sum[i] - (k === 'XRP' ? s.fees : 0); coins[i].ties = Math.abs(got - want) <= gross[i] * DUST + 1e-6 * (k === 'XRP' ? 1 : 0); }

  const notes = [], bad = coins.filter((c) => !c.ties);
  if (bad.length) notes.push(`What the record shows for ${bad.map((c) => c.name).join(', ')} doesn't add up to what the wallet holds, so ${bad.length === 1 ? 'it isn\'t' : 'they aren\'t'} worked out.`);
  if (events.some((e) => e.kind === 'nft')) notes.push('This wallet bought or sold NFTs. The coins paid and received are counted, but gains on the NFTs themselves are not.');
  return finish({ coins, events: out, fees: Math.round(s.fees * 1e6) / 1e6, notes });
}
