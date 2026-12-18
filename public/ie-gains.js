// Gains on every coin a wallet swapped, the way Ireland counts them: a disposal uses the coins acquired first, wherever the person holds
// them (s. 580 TCA 1997, which reaches assets that can be dealt in without identifying individual items), in euro at the ECB's reference rate
// for the day. The four-week rule in s. 581 is written for shares and securities, so it isn't applied. Runs in the page, so which wallets are
// yours and what you answer are never sent anywhere.
import { SMALL, coinKey } from './gains.js';
import { rateOn } from './ca-gains.js';
import { KEPT_BACK, pairUp, penny, plus, settle, transactions } from './us-gains.js';

const clock = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Dublin', year: 'numeric', month: '2-digit', day: '2-digit' });
export const ieDay = (iso) => clock.format(new Date(iso));
const nil = (v, size = 1) => Math.abs(v) <= Math.max(size, 1) * 1e-9;
export const EXEMPT = 1270;
/** The rate for most gains: 33% for a disposal up to 6 October 2026, 31% from 7 October 2026 (Revenue, "How to calculate CGT"). */
export const rateFor = (day) => (day >= '2026-10-07' ? 0.31 : 0.33);

/** The wallets' records with every value turned from US dollars into euro. The ECB's rate is US dollars for one euro. */
export function inEur(reports, rates) {
  return reports.map((r) => ({ ...r, events: r.events.map((e) => { const rate = rateOn(rates, ieDay(e.at)); return { ...e, moves: e.moves.map(([c, units, usd]) => [c, units, usd === null || rate === null ? null : usd / rate]) }; }) }));
}

/** One go through everything. */
function run(wallets, answers, exchanges, skip) {
  const files = exchanges.map((f) => ({ ...f, rows: f.rows.map((r) => ({ ...r })) }));
  const mine = new Set(wallets.map((r) => r.address)), { coins: all, list } = transactions(wallets, mine, ieDay), names = all.map(coinKey);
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

  // The lots of each coin the person holds, oldest first wherever they are, and how much of each coin is in each place.
  const pools = coins.map(() => ({ units: 0, lots: [] })), here = new Map(), sales = [], income = [];
  let day = '';
  const units = (place, coin) => here.get(`${place}|${coin}`) ?? 0, put = (place, coin, n) => here.set(`${place}|${coin}`, n);
  const hold = (place, coin, n, cost, on = day) => { // a lot bought earlier than others already held goes before them
    const p = pools[coin], at = p.lots.findIndex((l) => l.day > on); p.units += n; if (cost === null) coins[coin].price = true; put(place, coin, units(place, coin) + n);
    p.lots.splice(at < 0 ? p.lots.length : at, 0, { units: n, cost, day: on });
  };
  const short = (place, coin, n) => { const has = units(place, coin); if (n > has + n * 1e-6) coins[coin].missing += n - has; put(place, coin, Math.max(0, has - n)); return Math.min(n, has); };
  const release = (place, coin, n) => { // the coins bought first go first (s. 580)
    short(place, coin, n); const p = pools[coin], days = new Set(); let need = n, cost = 0;
    while (need > 0 && p.lots.length) {
      const l = p.lots[0], take = Math.min(need, l.units), part = l.cost === null ? null : l.units > 0 ? l.cost * (take / l.units) : 0;
      cost = cost === null || part === null ? null : cost + part; days.add(l.day); need -= take; l.units -= take; if (l.cost !== null) l.cost -= part;
      if (nil(l.units, take)) p.lots.shift();
    }
    p.units = Math.max(0, p.units - (n - Math.max(need, 0))); if (nil(p.units, n)) { p.units = 0; p.lots = []; }
    return { cost, acquired: days.size > 1 ? 'VARIOUS' : [...days][0] ?? null };
  };
  const move = (coin, n, from, to) => put(to, coin, units(to, coin) + short(from, coin, n)); // between places that are all yours: the pool doesn't change
  const sell = (place, coin, n, proceeds, more) => {
    const c = coins[coin], { cost, acquired } = release(place, coin, n); c.sold += n; if (proceeds === null) c.price = true;
    sales.push({ day, year: day.slice(0, 4), coin, name: c.name, issuer: c.issuer, kind: c.kind, wallet: place, units: n, proceeds, cost, acquired, ...more });
  };
  const step = (on, work) => { day = on; work(); };

  // The exchanges' own records. Their sales are dispositions like any other, and the XRP kept as a withdrawal fee is sold for the service.
  const shortFiles = new Set(), early = files.map(() => 0), account = (k) => `file|${k}`;
  // Coins said to have been bought before they arrived are held from that day, at noon in Dublin, and are somewhere else of yours until then.
  const earlier = list.flatMap((t) => t.rest.filter((m) => m.item?.now?.is === 'lot' && m.item.now.at === '' && m.item.now.day < t.day).map((m) => {
    m.early = true; return { kind: 'early', at: `${m.item.now.day}T12:00:00Z`, coin: m.coin, units: Math.abs(m.units), cost: m.item.now.usd };
  }));
  const rows = [...files.flatMap((f, k) => f.rows.map((row, j) => ({ ...row, k, j }))).filter((r) => !r.link), ...earlier].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const leaving = (r, received) => {
    const from = account(r.k), name = files[r.k].name;
    if (units(from, xrp) < received + r.fee - (received + r.fee) * 1e-6) { early[r.k]++; if (r.link) shortFiles.add(`${r.k}|${r.j}`); }
    if (r.fee > 0) sell(from, xrp, r.fee, r.feeUsd, { hash: r.id, place: name, fee: name });
  };
  const fromFile = (r) => step(r.kind === 'early' ? r.at.slice(0, 10) : ieDay(r.at), () => {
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
  return { files, coins, asked, small, pools, here, sales, income, early, short: shortFiles, wallets };
}

/**
 * @param reports what `/api/swaps?money=usd` gave for each wallet
 * @param answers by question, as on the US page, with amounts typed in euro
 * @param exchanges files read by `readUsMoves` in euro
 * @param rates the ECB's reference rate by day: US dollars for one euro
 * @returns each coin's state, each disposal (newest first), income, and the questions that matter
 */
export function ieGains(reports, answers = {}, exchanges = [], rates = {}) {
  const wallets = inEur([...new Map(reports.map((r) => [r.address, r])).values()], rates), today = ieDay(reports.reduce((t, r) => (r.at > t ? r.at : t), ''));
  let skip = new Set(), g;
  for (let go = 0; go < 20; go++) { g = run(wallets, answers, exchanges, skip); if (!g.short.size) break; skip = new Set([...skip, ...g.short]); } // those coins were bought before the file begins
  const { files, coins, asked, small, pools, here, sales, income, early } = g;
  coins.forEach((c, i) => {
    c.status = !c.sold && !c.unsaid ? 'kept' : !c.ties ? 'gap' : c.unsaid || c.open ? 'ask' : c.price ? 'price' : c.missing > c.sold * 1e-6 ? 'short' : 'ok';
    const lots = pools[i].lots; c.left = pools[i].units; c.leftCost = c.status === 'ok' ? penny(lots.reduce((t, l) => t + l.cost, 0)) : null;
    c.held = c.status === 'ok' || (c.status === 'kept' && c.ties && !c.open && !c.price) ? lots.map(({ units, cost, day }) => ({ units, cost, day })) : null; c.inWallets = wallets.reduce((t, r) => t + (here.get(`${r.address}|${i}`) ?? 0), 0);
  });
  const lines = sales.map((s) => {
    const proceeds = s.proceeds === null ? null : penny(s.proceeds), cost = s.cost === null ? null : penny(s.cost), ok = coins[s.coin].status === 'ok' && proceeds !== null && cost !== null;
    return { ...s, proceeds, cost: ok ? cost : null, gain: ok ? penny(proceeds - cost) : null, acquired: ok ? s.acquired : null, rate: rateFor(s.day) };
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

/**
 * Tax on some gains: what is left after losses and the exemption (s. 31; Revenue's crypto manual, 1.3), at the rate of each gain's day. When
 * the gains are at two rates, which of them the losses and the exemption come off isn't settled here, so both ways are given: low takes them
 * off the gains at the higher rate first, high off the gains at the lower rate first.
 */
function taxOn(list) {
  const gains = penny(list.reduce((t, s) => t + Math.max(0, s.gain), 0)), losses = penny(list.reduce((t, s) => t + Math.max(0, -s.gain), 0)), net = penny(gains - losses);
  const exempt = Math.min(EXEMPT, Math.max(0, net)), taxable = Math.max(0, penny(net - exempt)), by = new Map();
  for (const s of list) if (s.gain > 0) by.set(rateFor(s.day), penny((by.get(rateFor(s.day)) ?? 0) + s.gain));
  const way = (order) => { let off = losses + exempt, tax = 0; for (const [rate, g] of [...by].sort(order)) { const use = Math.min(off, g); off -= use; tax += (g - use) * rate; } return penny(tax); };
  return { gains, losses, net, exempt, taxable, tax: { low: way(([a], [b]) => b - a), high: way(([a], [b]) => a - b) } };
}

/** One year's figures: the gains and losses, and the tax, also split into what is due by 15 December (to 30 November) and the rest, due by 31 January. */
export function ieTax(sales, year) {
  const done = sales.filter((s) => s.year === year && s.gain !== null), all = taxOn(done), early = taxOn(done.filter((s) => s.day < `${year}-12-01`));
  return { count: done.length, missing: sales.filter((s) => s.year === year && s.gain === null).length, proceeds: penny(done.reduce((t, s) => t + s.proceeds, 0)), cost: penny(done.reduce((t, s) => t + s.cost, 0)),
    ...all, carried: all.net < 0 ? -all.net : 0, early, late: { tax: { low: penny(all.tax.low - early.tax.low), high: penny(all.tax.high - early.tax.high) } } };
}
