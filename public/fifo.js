// First in, first out for every coin a person holds, wherever it is, in euro at the ECB's reference rate for the day, or in rupees. Shared by
// the Irish, Spanish and Indian pages, which differ in whose days these are and in what they do with the disposals. Runs in the page, so which wallets are yours and
// what you answer are never sent anywhere.
import { SMALL, coinKey } from './gains.js';
import { rateOn } from './ca-gains.js';
import { KEPT_BACK, pairUp, penny, plus, settle, transactions } from './us-gains.js';

const nil = (v, size = 1) => Math.abs(v) <= Math.max(size, 1) * 1e-9;
/** A function giving the day in a time zone, as 2026-12-17. */
export const dayIn = (timeZone) => { const clock = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }); return (iso) => clock.format(new Date(iso)); };

/** The wallets' records with every value turned from US dollars into euro, or rupees. The rate is US dollars for one euro, or for one rupee. */
export function inEur(reports, rates, dayOf) {
  return reports.map((r) => ({ ...r, events: r.events.map((e) => { const rate = rateOn(rates, dayOf(e.at)); return { ...e, moves: e.moves.map(([c, units, usd]) => [c, units, usd === null || rate === null ? null : usd / rate]) }; }) }));
}

/** One go through everything. */
function run(wallets, answers, exchanges, skip, dayOf, extra, onSale, small, byWallet) {
  const files = exchanges.map((f) => ({ ...f, rows: f.rows.map((r) => ({ ...r })) }));
  const mine = new Set(wallets.map((r) => r.address)), { coins: all, list } = transactions(wallets, mine, dayOf), names = all.map(coinKey);
  const coins = all.map((c) => ({ ...c, sold: 0, missing: 0, open: false, unsaid: false, price: false })), asked = new Map(), few = { in: 0, out: 0 }, AWAY = 'away';

  const outside = (t) => (t.kind === 'in' || t.kind === 'out') && !mine.has(t.who) && t.who !== KEPT_BACK, xrp = names.indexOf('XRP');
  pairUp(files, list, xrp, outside, skip);
  for (const t of list) if (outside(t)) for (const m of t.rest) {
    if (m.link) continue;
    const key = `${t.kind}|${t.who}|${names[m.coin]}`, q = asked.get(key) ?? { key, dir: t.kind, who: t.who, coin: m.coin, units: 0, usd: 0, times: 0, first: t.day, last: t.day, items: [] }; asked.set(key, q);
    m.item = { key: `${key}|${t.hash}`, hash: t.hash, day: t.day, units: Math.abs(m.units), usd: m.usd }; m.question = q; q.items.push(m.item);
    q.units += m.item.units; q.usd = plus(q.usd, m.usd); q.times++; q.last = t.day;
  }
  for (const q of asked.values()) {
    q.small = q.usd !== null && q.usd < small;
    for (const i of q.items) i.now = q.small ? settle(q.dir, { is: q.dir === 'in' ? 'day' : 'gone' }, i, q.units) : answers[q.key]?.is === 'each' ? settle(q.dir, answers[i.key], i, i.units) : settle(q.dir, answers[q.key], i, q.units);
  }

  // The lots of each coin the person holds, oldest first wherever they are, or wallet by wallet, and how much of each coin is in each place.
  // Every acquisition and disposal has its place in one sequence, so that a later rule can say which came after which. `extra` adds to the
  // cost of an acquisition, by its place in the sequence.
  const pools = new Map(), here = new Map(), sales = [], income = [], buys = [];
  let day = '', seq = 0;
  const pool = (place, coin) => { const k = byWallet ? `${place}|${coin}` : coin; if (!pools.has(k)) pools.set(k, { coin, units: 0, lots: [] }); return pools.get(k); };
  const units = (place, coin) => here.get(`${place}|${coin}`) ?? 0, put = (place, coin, n) => here.set(`${place}|${coin}`, n);
  const lay = (p, lot) => { const at = p.lots.findIndex((l) => l.day > lot.day); p.lots.splice(at < 0 ? p.lots.length : at, 0, lot); }; // a lot bought earlier than others already held goes before them
  const hold = (place, coin, n, cost, on = day) => {
    const id = ++seq, added = cost === null ? null : cost + (extra.get(id) ?? 0), p = pool(place, coin); p.units += n; if (cost === null) coins[coin].price = true; put(place, coin, units(place, coin) + n);
    lay(p, { units: n, cost: added, day: on }); buys.push({ id, coin, day: on, units: n, cost: added });
  };
  const short = (place, coin, n) => { const has = units(place, coin); if (n > has + n * 1e-6) coins[coin].missing += n - has; put(place, coin, Math.max(0, has - n)); return Math.min(n, has); };
  const take = (p, n) => { // the coins bought first go first (s. 580): the parts of the lots they come from, oldest first
    const parts = []; let need = n;
    while (need > 0 && p.lots.length) {
      const l = p.lots[0], took = Math.min(need, l.units), part = l.cost === null ? null : l.units > 0 ? l.cost * (took / l.units) : 0;
      parts.push({ day: l.day, units: took, cost: part }); need -= took; l.units -= took; if (l.cost !== null) l.cost -= part;
      if (nil(l.units, took)) p.lots.shift();
    }
    p.units = Math.max(0, p.units - (n - Math.max(need, 0))); if (nil(p.units, n)) { p.units = 0; p.lots = []; }
    return parts;
  };
  const release = (place, coin, n) => {
    short(place, coin, n); const parts = take(pool(place, coin), n), days = new Set(parts.map((x) => x.day));
    const cost = parts.reduce((t, x) => (t === null || x.cost === null ? null : t + x.cost), 0);
    return { cost, parts, acquired: days.size > 1 ? 'VARIOUS' : [...days][0] ?? null, first: [...days][0] ?? null };
  };
  const move = (coin, n, from, to) => { // between places that are all yours: across the whole of a person's coins nothing changes, but wallet by wallet the lots go too
    put(to, coin, units(to, coin) + short(from, coin, n)); if (!byWallet) return;
    const there = pool(to, coin); for (const x of take(pool(from, coin), n)) { there.units += x.units; lay(there, x); }
  };
  const sell = (place, coin, n, proceeds, more) => {
    const c = coins[coin], { cost, acquired, first, parts } = release(place, coin, n); c.sold += n; if (proceeds === null) c.price = true;
    sales.push({ n: ++seq, day, year: day.slice(0, 4), coin, name: c.name, issuer: c.issuer, kind: c.kind, wallet: place, units: n, proceeds, cost, acquired, first, ...(byWallet ? { parts } : {}), ...more }); onSale?.(sales.at(-1));
  };
  const step = (on, work) => { day = on; work(); };

  // The exchanges' own records. Their sales are dispositions like any other, and the XRP kept as a withdrawal fee is sold for the service.
  const shortFiles = new Set(), early = files.map(() => 0), account = (k) => `file|${k}`;
  // Coins said to have been bought before they arrived are held from that day, at noon UTC, and are somewhere else of yours until then.
  const earlier = list.flatMap((t) => t.rest.filter((m) => m.item?.now?.is === 'lot' && m.item.now.at === '' && m.item.now.day < t.day).map((m) => {
    m.early = true; return { kind: 'early', at: `${m.item.now.day}T12:00:00Z`, coin: m.coin, units: Math.abs(m.units), cost: m.item.now.usd };
  }));
  const rows = [...files.flatMap((f, k) => f.rows.map((row, j) => ({ ...row, k, j }))).filter((r) => !r.link), ...earlier].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const leaving = (r, received) => {
    const from = account(r.k), name = files[r.k].name;
    if (units(from, xrp) < received + r.fee - (received + r.fee) * 1e-6) { early[r.k]++; if (r.link) shortFiles.add(`${r.k}|${r.j}`); }
    if (r.fee > 0) sell(from, xrp, r.fee, r.feeUsd, { hash: r.id, place: name, fee: name });
  };
  const fromFile = (r) => step(r.kind === 'early' ? r.at.slice(0, 10) : dayOf(r.at), () => {
    if (r.kind === 'early') return hold(AWAY, r.coin, r.units, r.cost);
    const from = account(r.k), name = files[r.k].name;
    if (r.kind === 'buy') hold(from, xrp, r.units, r.usd);
    else if (r.kind === 'sell') sell(from, xrp, r.units, r.usd, { hash: r.id, place: name });
    else if (r.kind === 'out') { leaving(r, r.units); move(xrp, r.units, from, AWAY); } // to an account the page doesn't know, which may be yours
    else move(xrp, r.units, AWAY, from);
  });
  let next = 0;
  for (const t of list) {
    while (next < rows.length && rows[next].at <= t.at) fromFile(rows[next++]);
    step(t.day, () => {
      const later = [];
      for (const o of t.own) move(o.coin, o.units, o.from, o.to);
      for (const m of t.rest) {
        const c = coins[m.coin], n = Math.abs(m.units), buy = (value, on = t.day) => later.push(() => hold(m.wallet, m.coin, n, value, on)), sold = (value, more = {}) => sell(m.wallet, m.coin, n, value, { hash: t.hash, ...more });
        if (m.link) {
          const { row, k, j } = m.link;
          if (row.kind === 'out') { leaving({ ...row, k, j }, n); move(m.coin, n, account(k), m.wallet); } else move(m.coin, n, m.wallet, account(k));
          continue;
        }
        if (!m.item) {
          if ((t.kind === 'in' || t.kind === 'out') && mine.has(t.who)) move(m.coin, n, ...(m.units > 0 ? [AWAY, m.wallet] : [m.wallet, AWAY]));
          else if (m.units > 0) buy(m.usd); else sold(m.usd);
          continue;
        }
        const now = m.item.now;
        if (!now) { if (t.kind === 'out') { c.unsaid = true; release(m.wallet, m.coin, n); } else { c.open = true; buy(0); } continue; }
        if (now.is === 'back') move(m.coin, n, AWAY, m.wallet); else if (now.is === 'mine') move(m.coin, n, m.wallet, AWAY);
        else if (now.is === 'gift') sold(m.item.usd, { gift: true }); // a gift is sold at what it was worth
        else if (now.is === 'sold') sold(now.usd, { answered: true }); else if (m.early) move(m.coin, n, AWAY, m.wallet); else buy(now.usd, now.day);
        if (now.earned) income.push({ day: t.day, year: t.day.slice(0, 4), coin: m.coin, name: c.name, issuer: c.issuer, units: n, usd: now.usd === null ? null : penny(now.usd), who: t.who, hash: t.hash });
      }
      for (const add of later) add(); // after the sales, so that a swap can't sell what it's buying
    });
  }
  while (next < rows.length) fromFile(rows[next++]);
  const lotsOf = (coin) => { const lots = [...pools.values()].filter((p) => p.coin === coin).flatMap((p) => p.lots); return byWallet ? lots.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)) : lots; };
  const unitsOf = (coin) => [...pools.values()].reduce((t, p) => (p.coin === coin ? t + p.units : t), 0);
  return { files, coins, asked, small: few, lotsOf, unitsOf, here, sales, income, early, short: shortFiles, wallets, buys };
}

/**
 * @param reports what `/api/swaps?money=usd` gave for each wallet
 * @param answers by question, as on the US page, with amounts typed in euro
 * @param exchanges files read by `readUsMoves` in euro
 * @param rates the ECB's reference rate by day: US dollars for one euro
 * @param dayOf whose days: the day of a time, as 2026-12-17
 * @param start called before each run through the record, giving `extra`, euro added to the cost of acquisitions by their place in the
 *   sequence, and `onSale`, told of each disposal as it happens with its cost so far, so that it can add to `extra` for acquisitions to come
 * @param small in the same money: less than this from or to one account, in one coin, isn't asked about
 * @param byWallet keep each wallet's coins apart, each in the order it got them, with coins sent between the person's wallets taking their lots
 *   with them, and give each disposal the parts of the lots it took, oldest first, each with its day, units and cost
 * @returns each coin's state, each disposal (newest first, without the country's own fields), income, the questions that matter, and every acquisition
 */
export function fifo(reports, answers, exchanges, rates, dayOf, start = () => ({ extra: new Map() }), small = SMALL, { byWallet = false } = {}) {
  const wallets = inEur([...new Map(reports.map((r) => [r.address, r])).values()], rates, dayOf), today = dayOf(reports.reduce((t, r) => (r.at > t ? r.at : t), ''));
  let skip = new Set(), g;
  for (let go = 0; go < 20; go++) { const { extra, onSale } = start(); g = run(wallets, answers, exchanges, skip, dayOf, extra, onSale, small, byWallet); if (!g.short.size) break; skip = new Set([...skip, ...g.short]); } // those coins were bought before the file begins
  const { files, coins, asked, small: few, lotsOf, unitsOf, here, sales, income, early, buys } = g;
  coins.forEach((c, i) => {
    c.status = !c.sold && !c.unsaid ? 'kept' : !c.ties ? 'gap' : c.unsaid || c.open ? 'ask' : c.price ? 'price' : c.missing > c.sold * 1e-6 ? 'short' : 'ok';
    const lots = lotsOf(i); c.left = unitsOf(i); c.leftCost = c.status === 'ok' ? penny(lots.reduce((t, l) => t + l.cost, 0)) : null;
    c.held = c.status === 'ok' || (c.status === 'kept' && c.ties && !c.open && !c.price) ? lots.map(({ units, cost, day }) => ({ units, cost, day })) : null; c.inWallets = wallets.reduce((t, r) => t + (here.get(`${r.address}|${i}`) ?? 0), 0);
  });
  const lines = sales.map((s) => {
    const proceeds = s.proceeds === null ? null : penny(s.proceeds), cost = s.cost === null ? null : penny(s.cost), ok = coins[s.coin].status === 'ok' && proceeds !== null && cost !== null;
    return { ...s, proceeds, cost: ok ? cost : null, gain: ok ? penny(proceeds - cost) : null, acquired: ok ? s.acquired : null, first: ok ? s.first : null };
  });
  const questions = [];
  for (const { small: tiny, ...q } of asked.values()) {
    if (tiny) { few[q.dir] += q.times; continue; }
    const c = coins[q.coin]; // what a coin cost only matters once some of it has gone
    if (q.dir === 'out' || c.unsaid || c.sold) questions.push({ ...q, items: q.items.map(({ now, ...i }) => ({ ...i, answered: now !== null })), answered: q.items.every((i) => i.now !== null) });
  }
  return {
    small: few, income: income.reverse(), today,
    files: files.map((f, k) => { const n = (kind) => f.rows.filter((r) => r.kind === kind).length, linked = (kind) => f.rows.filter((r) => r.kind === kind && r.link).length;
      return { name: f.name, file: f.file, bought: n('buy'), sold: n('sell'), out: n('out'), traced: linked('out'), in: n('in'), back: linked('in'), early: early[k], rows: f.rows.map(({ link, ...x }) => ({ ...x, wallet: link ? link.m.wallet : null })) }; }),
    open: questions.filter((q) => !q.answered).length, questions: questions.sort((a, b) => (b.usd ?? Infinity) - (a.usd ?? Infinity)),
    coins: coins.map(({ sold, missing, open, unsaid, price, ...c }) => c), sales: lines.reverse(), buys,
  };
}

