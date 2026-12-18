// Income from every coin a wallet swapped, the way Japan taxes it: selling a crypto-asset, spending it or swapping it for another is miscellaneous
// income (zatsu shotoku), the value received less what the coins cost (the National Tax Agency's FAQ on crypto-assets, questions 1-1 to 1-3 and
// 2-2). Their cost is the average for each kind of coin, wherever it is held: by the total average method, the average of what was held at the
// start of the year and bought in it, unless the person chose the moving average method, an average again after each purchase (Income Tax Act
// s. 48-2, Order s. 119-2, FAQ 2-4 and 2-5). Yen come from the ECB's reference rates, on Japanese days. Runs in the page, so what you answer is
// never sent anywhere.
import { dayIn, fifo } from './fifo.js';
import { penny } from './us-gains.js';

export const jpDay = dayIn('Asia/Tokyo');
export const SMALL = 150; // yen: less than this from or to one account, in one coin, isn't asked about
export const FILE_ABOVE = 200000; // yen: a salaried person whose employer settles their tax needn't file for other income up to this (Act s. 121)
const nil = (v, size = 1) => Math.abs(v) <= Math.max(Math.abs(size), 1) * 1e-9;
/** Yen rounded down, and up, as the tax agency's calculation sheets round a coin's sales and its costs, leaving aside only the last digits a
 * computer can't keep, so that 3,106,000.0000000005 is 3,106,000 but a cost of 0.0018 yen is 1 yen. */
const slack = (v) => Math.max(1e-9, Math.abs(v) * 1e-12);
export const yenDown = (v) => Math.floor(v + slack(v)) + 0, yenUp = (v) => Math.ceil(v - slack(v)) + 0; // + 0 makes -0 plain 0

/** US dollars for one yen on each day the ECB has both rates: its dollars for a euro over its yen for a euro. */
export function perYen(eur, jpy) {
  return Object.fromEntries(Object.keys(eur).filter((d) => jpy[d] > 0).map((d) => [d, eur[d] / jpy[d]]));
}

/** What the coins were given for: another crypto-asset, money, a gift, or something else the person said. */
const given = (s) => (s.gift ? 'gift' : s.fee ? 'other' : s.place ? 'money' : s.answered ? 'other' : 'crypto');

/** Values go in to the sen, each purchase and each year's value carried forward, as on the calculation sheet, so that its formulas give
 * the same figures as the page. Each coin's year by year: held at the start, bought, sold and held at the end, and what each sale cost, by either method. */
function average(buys, sales, coins, method) {
  const steps = [...buys.map((b) => ({ seq: b.id, coin: b.coin, year: b.day.slice(0, 4), buy: b })), ...sales.map((s) => ({ seq: s.n, coin: s.coin, year: s.year, sale: s }))].sort((a, b) => a.seq - b.seq);
  const books = new Map(), costs = new Map(), now = coins.map(() => ({ units: 0, value: 0, unit: 0 }));
  const book = (coin, year) => {
    const k = `${coin}|${year}`;
    if (!books.has(k)) { const h = now[coin]; books.set(k, { coin, year, open: { units: h.units, value: h.value }, bought: { units: 0, value: 0 }, sold: 0, proceeds: 0, unit: null, close: null, sales: [] }); }
    return books.get(k);
  };
  if (method === 'moving') {
    for (const s of steps) {
      const b = book(s.coin, s.year), h = now[s.coin];
      if (s.buy) { const cost = penny(s.buy.cost ?? 0); h.units += s.buy.units; h.value += cost; h.unit = h.units > 0 ? h.value / h.units : 0; b.bought.units += s.buy.units; b.bought.value += cost; }
      else { // what is left is valued at the average, rounded up to a yen as on the tax agency's sheet but not above what was held, and the sale cost the rest
        const before = h.value; h.units = Math.max(0, h.units - s.sale.units); if (nil(h.units, s.sale.units)) h.units = 0;
        h.value = h.units > 0 ? Math.min(before, yenUp(h.unit * h.units)) : 0; costs.set(s.sale.n, before - h.value); b.sold += s.sale.units; b.proceeds += s.sale.proceeds ?? 0; b.sales.push(s.sale);
      }
      b.close = { units: h.units, value: h.value };
    }
    return { books, costs, now };
  }
  // The total average method: a year's purchases are all known before what its sales cost can be, so first gather each year, then go through them.
  for (const s of steps) {
    const b = books.get(`${s.coin}|${s.year}`) ?? books.set(`${s.coin}|${s.year}`, { coin: s.coin, year: s.year, open: null, bought: { units: 0, value: 0 }, sold: 0, proceeds: 0, unit: null, close: null, sales: [] }).get(`${s.coin}|${s.year}`);
    if (s.buy) { b.bought.units += s.buy.units; b.bought.value += penny(s.buy.cost ?? 0); } else { b.sold += s.sale.units; b.proceeds += s.sale.proceeds ?? 0; b.sales.push(s.sale); }
  }
  for (const b of [...books.values()].sort((x, y) => (x.year < y.year ? -1 : x.year > y.year ? 1 : 0))) {
    const h = now[b.coin], units = h.units + b.bought.units, unit = units > 0 ? (h.value + b.bought.value) / units : 0;
    b.open = { units: h.units, value: h.value }; b.unit = unit;
    for (const s of b.sales) costs.set(s.n, s.units * unit);
    let left = Math.max(0, units - b.sold); if (nil(left, b.sold)) left = 0;
    b.close = { units: left, value: left * unit }; h.units = left; h.value = penny(left * unit); h.unit = unit; // carried to next year as the sheet shows it
  }
  return { books, costs, now };
}

/**
 * @param reports what `/api/swaps?money=usd` gave for each wallet
 * @param answers by question, as on the US page, with amounts typed in yen
 * @param exchanges files read by `readUsMoves` in yen
 * @param rates US dollars for one yen, by day, from `perYen`
 * @param method 'total' for the total average method, which applies unless another was chosen, or 'moving'
 * @returns each coin's state and what is held of it at its average cost, each sale (newest first) with its year and what it cost, each coin's
 *   books for each year, the questions that matter, and income received
 */
export function jpGains(reports, answers = {}, exchanges = [], rates = {}, method = 'total') {
  const { buys, ...g } = fifo(reports, answers, exchanges, rates, jpDay, undefined, SMALL), ok = (coin) => g.coins[coin].status === 'ok';
  const { books, costs, now } = average(buys, [...g.sales].reverse(), g.coins, method);
  return {
    ...g, method,
    coins: g.coins.map((c, i) => ({ ...c, average: c.status === 'ok' || c.held ? { units: now[i].units, value: penny(now[i].value) } : null })),
    sales: g.sales.map(({ n, answered, acquired, first, ...s }) => {
      const cost = ok(s.coin) && s.proceeds !== null ? penny(costs.get(n)) : null;
      return { ...s, for: given({ ...s, answered }), taxed: true, cost, gain: cost === null ? null : penny(s.proceeds - cost) };
    }),
    books: [...books.values()].map(({ sales, ...b }) => ({ ...b, name: g.coins[b.coin].name, issuer: g.coins[b.coin].issuer, kind: g.coins[b.coin].kind, ok: ok(b.coin), cost: b.open.value + b.bought.value - b.close.value })),
  };
}

/**
 * One year's figures, as the tax agency's calculation sheet has them for each coin sold that year: held at the start, bought, the average, sold
 * and what for, what it cost, held at the end, and the income, the sales rounded down to a yen less their cost rounded up. Coins are set
 * against each other, all being miscellaneous income.
 */
export function jpTax(g, year) { // an average under a yen, for a token worth a fraction of one, keeps six figures
  const sold = g.books.filter((b) => b.year === year && b.sold > 0), done = sold.filter((b) => b.ok);
  const coins = done.map((b) => ({ coin: b.coin, name: b.name, issuer: b.issuer, kind: b.kind, open: { units: b.open.units, value: penny(b.open.value) }, bought: { units: b.bought.units, value: penny(b.bought.value) },
    unit: b.unit === null ? null : b.unit >= 1 ? penny(b.unit) : Number(b.unit.toPrecision(6)), sold: b.sold, proceeds: penny(b.proceeds), cost: penny(b.cost), close: { units: b.close.units, value: penny(b.close.value) }, income: yenDown(b.proceeds) - yenUp(b.cost) }));
  const sales = g.sales.filter((s) => s.year === year), sum = (f) => coins.reduce((t, c) => t + f(c), 0);
  return { coins, missing: sold.length - done.length, count: sales.filter((s) => s.cost !== null).length, gifts: sales.filter((s) => s.gift && s.cost !== null).length,
    proceeds: sum((c) => yenDown(c.proceeds)), cost: sum((c) => yenUp(c.cost)), income: sum((c) => c.income) };
}

/** Income received in a year, like staking, at what it was worth: miscellaneous income too (FAQ 1-7). */
export function jpIncome(income, year) {
  const all = income.filter((i) => i.year === year), done = all.filter((i) => i.usd !== null);
  return { count: done.length, missing: all.length - done.length, total: yenDown(done.reduce((t, i) => t + i.usd, 0)) };
}
