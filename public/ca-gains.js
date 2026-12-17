// Gains on every coin a wallet swapped, the way Canada counts them: identical coins are one pool wherever they are held, at their average
// cost (Income Tax Act s. 47, and the CRA's guide T4037), in Canadian dollars at the Bank of Canada's rate for the day. A loss is not allowed
// when the same coin was bought in the 30 days before or after and was still held 30 days after (a superficial loss). Runs in the page, so which
// wallets are yours and what you answer are never sent anywhere.
import { SMALL, coinKey } from './gains.js';
import { KEPT_BACK, pairUp, penny, plus, settle, transactions } from './us-gains.js';

const clock = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' });
export const caDay = (iso) => clock.format(new Date(iso));
export const WINDOW = 30;
const shift = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
const nil = (v, size = 1) => Math.abs(v) <= Math.max(size, 1) * 1e-9;

const sorted = new WeakMap();
/** The rate for a day: that day's, or the last business day's before it, up to six days back. */
export function rateOn(rates, day) {
  let keys = sorted.get(rates); if (!keys) { keys = Object.keys(rates).sort(); sorted.set(rates, keys); }
  let lo = 0, hi = keys.length - 1, found = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (keys[mid] <= day) { found = mid; lo = mid + 1; } else hi = mid - 1; }
  return found >= 0 && keys[found] >= shift(day, -6) ? rates[keys[found]] : null;
}
/** The wallets' records with every value turned from US into Canadian dollars. */
export function inCad(reports, rates) {
  return reports.map((r) => ({ ...r, events: r.events.map((e) => { const rate = rateOn(rates, caDay(e.at)); return { ...e, moves: e.moves.map(([c, units, usd]) => [c, units, usd === null || rate === null ? null : usd * rate]) }; }) }));
}

/** One go through everything, with `extra` cost added to a pool after a given step: the losses not allowed so far. */
function run(wallets, answers, exchanges, skip, extra) {
  const files = exchanges.map((f) => ({ ...f, rows: f.rows.map((r) => ({ ...r })) }));
  const mine = new Set(wallets.map((r) => r.address)), { coins: all, list } = transactions(wallets, mine, caDay), names = all.map(coinKey);
  const coins = all.map((c) => ({ ...c, sold: 0, missing: 0, open: false, unsaid: false, price: false })), asked = new Map(), small = { in: 0, out: 0 }, AWAY = 'away';

  const outside = (t) => (t.kind === 'in' || t.kind === 'out') && !mine.has(t.who) && t.who !== KEPT_BACK, xrp = names.indexOf('XRP');
  pairUp(files, list, xrp, outside, skip);
  for (const t of list) if (outside(t)) for (const m of t.rest) {
    if (m.link) continue;
    const key = `${t.kind}|${t.who}|${names[m.coin]}`, q = asked.get(key) ?? { key, dir: t.kind, who: t.who, coin: m.coin, units: 0, usd: 0, times: 0, first: t.day, last: t.day, items: [] }; asked.set(key, q);
    m.item = { key: `${key}|${t.hash}`, hash: t.hash, day: t.day, units: Math.abs(m.units), usd: m.usd }; m.question = q; q.items.push(m.item);
    q.units += m.item.units; q.usd = plus(q.usd, m.usd); q.times++; q.last = t.day;
  }
  for (const q of asked.values()) {
    q.small = q.usd !== null && q.usd < SMALL;
    for (const i of q.items) i.now = q.small ? settle(q.dir, { is: q.dir === 'in' ? 'day' : 'gone' }, i, q.units) : answers[q.key]?.is === 'each' ? settle(q.dir, answers[i.key], i, i.units) : settle(q.dir, answers[q.key], i, q.units);
  }

  // The pool of each coin, how much of it is in each place, and when it grew: what the 30-day rule looks at.
  const pools = coins.map(() => ({ units: 0, cost: 0 })), here = new Map(), bought = coins.map(() => []), held = coins.map(() => []), touched = new Set(), sales = [], income = [];
  let seq = 0, day = '';
  const units = (place, coin) => here.get(`${place}|${coin}`) ?? 0, put = (place, coin, n) => here.set(`${place}|${coin}`, n);
  const hold = (place, coin, n, cost, on = day) => { const p = pools[coin]; p.units += n; p.cost = plus(p.cost, cost); if (cost === null) coins[coin].price = true; put(place, coin, units(place, coin) + n); bought[coin].push({ seq, day: on, units: n }); touched.add(coin); };
  const short = (place, coin, n) => { const has = units(place, coin); if (n > has + n * 1e-6) coins[coin].missing += n - has; put(place, coin, Math.max(0, has - n)); return Math.min(n, has); };
  const release = (place, coin, n) => { // the coins leave the pool at its average cost
    short(place, coin, n); const p = pools[coin], out = Math.min(n, p.units), cost = !(p.units > 0) ? 0 : p.cost === null ? null : p.cost * (out / p.units);
    p.units -= out; p.cost = p.cost === null || cost === null ? null : p.cost - cost; if (nil(p.units, out)) { p.units = 0; p.cost = 0; } touched.add(coin);
    return cost;
  };
  const move = (coin, n, from, to) => put(to, coin, units(to, coin) + short(from, coin, n)); // between places that are all yours: the pool doesn't change
  const sell = (place, coin, n, proceeds, more) => {
    const c = coins[coin], acb = release(place, coin, n); c.sold += n; if (proceeds === null) c.price = true;
    sales.push({ seq, day, year: day.slice(0, 4), coin, name: c.name, issuer: c.issuer, kind: c.kind, wallet: place, units: n, proceeds, acb, ...more });
  };
  const step = (on, work) => {
    seq++; day = on; work();
    for (const { coin, amount } of extra.get(seq) ?? []) { pools[coin].cost = plus(pools[coin].cost, amount); touched.add(coin); }
    for (const coin of touched) held[coin].push([day, pools[coin].units]); touched.clear();
  };

  // The exchanges' own records. Their sales are dispositions like any other, and the XRP kept as a withdrawal fee is sold for the service.
  const shortFiles = new Set(), early = files.map(() => 0), account = (k) => `file|${k}`;
  // Coins said to have been bought before they arrived join the pool on that day, at noon in Toronto, and are somewhere else of yours until then.
  const earlier = list.flatMap((t) => t.rest.filter((m) => m.item?.now?.is === 'lot' && m.item.now.at === '' && m.item.now.day < t.day).map((m) => {
    m.early = true; return { kind: 'early', at: `${m.item.now.day}T17:00:00Z`, coin: m.coin, units: Math.abs(m.units), cost: m.item.now.usd };
  }));
  const rows = [...files.flatMap((f, k) => f.rows.map((row, j) => ({ ...row, k, j }))).filter((r) => !r.link), ...earlier].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const leaving = (r, received) => {
    const from = account(r.k), name = files[r.k].name;
    if (units(from, xrp) < received + r.fee - (received + r.fee) * 1e-6) { early[r.k]++; if (r.link) shortFiles.add(`${r.k}|${r.j}`); }
    if (r.fee > 0) sell(from, xrp, r.fee, r.feeUsd, { hash: r.id, place: name, fee: name });
  };
  const fromFile = (r) => step(r.kind === 'early' ? r.at.slice(0, 10) : caDay(r.at), () => {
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
        else if (now.is === 'sold') sold(now.usd); else if (m.early) move(m.coin, n, AWAY, m.wallet); else buy(now.usd, now.day);
        if (now.earned) income.push({ day: t.day, year: t.day.slice(0, 4), coin: m.coin, name: c.name, issuer: c.issuer, units: n, usd: now.usd === null ? null : penny(now.usd), who: t.who, hash: t.hash });
      }
      for (const add of later) add(); // after the sales, so that a swap can't sell what it's buying
    });
  }
  while (next < rows.length) fromFile(rows[next++]);
  return { files, coins, asked, small, pools, here, bought, held, sales, income, early, short: shortFiles, wallets };
}

/**
 * The losses the 30-day rule doesn't allow (the definition of superficial loss in s. 54). The part not allowed is the loss times the least of
 * what was sold, what was acquired in the 61 days around the sale and what was held at the end of them, over what was sold. That amount goes
 * onto the pool's cost once the coins that replaced the ones sold are held (s. 53(1)(f)).
 */
function superficial(g, today) {
  const denied = new Map(), extra = new Map();
  g.sales.forEach((s, i) => {
    if (s.proceeds === null || s.acb === null || s.proceeds - s.acb > -0.005) return;
    const from = shift(s.day, -WINDOW), to = shift(s.day, WINDOW), got = g.bought[s.coin].filter((a) => a.day >= from && a.day <= to).sort((a, b) => a.seq - b.seq);
    const open = to >= today, at = g.held[s.coin].filter(([d]) => d <= to).at(-1), end = open ? g.pools[s.coin].units : at ? at[1] : 0;
    const part = Math.min(s.units, got.reduce((t, a) => t + a.units, 0), end);
    if (nil(part, s.units) || part < 0) { if (open) denied.set(i, { amount: 0, open }); return; }
    const amount = penny((s.acb - s.proceeds) * (part / s.units)); let sum = 0, after = s.seq;
    for (const a of got) { sum += a.units; if (sum >= part * (1 - 1e-9)) { after = Math.max(s.seq, a.seq); break; } }
    denied.set(i, { amount, open }); extra.set(after, [...extra.get(after) ?? [], { coin: s.coin, amount }]);
  });
  return { denied, extra };
}

/**
 * @param reports what `/api/swaps?money=usd` gave for each wallet
 * @param answers by question, as on the US page, with amounts typed in Canadian dollars
 * @param exchanges files read by `readUsMoves` in Canadian dollars
 * @param rates the Bank of Canada's rate by day: Canadian dollars for one US dollar
 * @returns each coin's state, each disposition (newest first) with its loss not allowed, income, and the questions that matter
 */
export function caGains(reports, answers = {}, exchanges = [], rates = {}) {
  const wallets = inCad([...new Map(reports.map((r) => [r.address, r])).values()], rates), today = caDay(reports.reduce((t, r) => (r.at > t ? r.at : t), ''));
  let skip = new Set(), extra = new Map(), g, rule = { denied: new Map() };
  for (let go = 0; go < 20; go++) {
    g = run(wallets, answers, exchanges, skip, extra);
    if (g.short.size) { skip = new Set([...skip, ...g.short]); continue; } // those coins were bought before the file begins
    const next = superficial(g, today), same = JSON.stringify([...next.denied]) === JSON.stringify([...rule.denied]); rule = next;
    if (same) break; extra = next.extra;
  }
  const { files, coins, asked, small, pools, here, sales, income, early } = g;
  coins.forEach((c, i) => {
    c.status = !c.sold && !c.unsaid ? 'kept' : !c.ties ? 'gap' : c.unsaid || c.open ? 'ask' : c.price ? 'price' : c.missing > c.sold * 1e-6 ? 'short' : 'ok';
    c.left = pools[i].units; c.leftCost = c.status === 'ok' ? penny(pools[i].cost) : null;
    c.held = c.status === 'ok' || (c.status === 'kept' && c.ties && !c.open && !c.price) ? [{ units: pools[i].units, cost: pools[i].cost, day: null }] : null; c.inWallets = wallets.reduce((t, r) => t + (here.get(`${r.address}|${i}`) ?? 0), 0);
  });
  const lines = sales.map(({ seq, ...s }, i) => {
    const proceeds = s.proceeds === null ? null : penny(s.proceeds), acb = s.acb === null ? null : penny(s.acb), d = rule.denied.get(i), ok = coins[s.coin].status === 'ok' && proceeds !== null && acb !== null;
    return { ...s, proceeds, acb: ok ? acb : null, gain: ok ? penny(proceeds - acb) : null, denied: ok && d ? d.amount : 0, open: Boolean(ok && d?.open) };
  });
  const questions = [];
  for (const { small: tiny, ...q } of asked.values()) {
    if (tiny) { small[q.dir] += q.times; continue; }
    const c = coins[q.coin]; // what a coin cost only matters once some of it has gone
    if (q.dir === 'out' || c.unsaid || c.sold) questions.push({ ...q, items: q.items.map(({ now, ...i }) => ({ ...i, answered: now !== null })), answered: q.items.every((i) => i.now !== null) });
  }
  return {
    small, income: income.reverse(), today,
    files: files.map((f, k) => { const n = (kind) => f.rows.filter((r) => r.kind === kind).length, linked = (kind) => f.rows.filter((r) => r.kind === kind && r.link).length;
      return { name: f.name, file: f.file, bought: n('buy'), sold: n('sell'), out: n('out'), traced: linked('out'), in: n('in'), back: linked('in'), early: early[k], rows: f.rows.map(({ link, ...x }) => ({ ...x, wallet: link ? link.m.wallet : null })) }; }),
    open: questions.filter((q) => !q.answered).length, questions: questions.sort((a, b) => (b.usd ?? Infinity) - (a.usd ?? Infinity)),
    coins: coins.map(({ sold, missing, open, unsaid, price, ...c }) => c), sales: lines.reverse(),
  };
}

/** One year's totals for Schedule 3, line 7 (crypto-assets). `reported` leaves out the losses not allowed, and half of a net gain is taxable. */
export function schedule3(sales, year) {
  const t = { count: 0, proceeds: 0, acb: 0, gain: 0, denied: 0, reported: 0, taxable: 0, missing: 0, open: 0 };
  for (const s of sales) {
    if (s.year !== year) continue;
    if (s.gain === null) { t.missing++; continue; }
    t.count++; if (s.open) t.open++; for (const k of ['proceeds', 'acb', 'gain', 'denied']) t[k] = penny(t[k] + s[k]);
  }
  t.reported = penny(t.gain + t.denied); t.taxable = t.reported > 0 ? penny(t.reported / 2) : 0;
  return t;
}
