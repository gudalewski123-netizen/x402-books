// What a wallet's joins and exits put in the cryptoasset boxes of the UK capital gains form. Used by the page and the Excel file.
export const NEW_RULES = '2027-04-06'; // the draft law on pools applies to transactions from this day
const penny = (v) => Math.round(v * 100) / 100;
const plus = (a, b) => (a === null || b === null ? null : penny(a + b)); // one missing figure makes the total missing
export const ukDay = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

/**
 * Each disposal, newest first: the coins put in when joining, and the pool shares given up when leaving. Everything of one kind that
 * went on one day is a single disposal (TCGA 1992 s.105(1)(a)), whichever pool it went into. What coins cost isn't on the ledger.
 */
export function disposals(rows) {
  const found = new Map();
  const add = (r, kind, name, issuer, amount, proceeds, cost) => {
    const key = [r.day, kind, kind === 'shares' ? r.amm : `${name}|${issuer}`].join('|'), d = found.get(key);
    if (!d) { found.set(key, { day: r.day, year: r.year, kind, name, issuer, pools: [r.name], amount, proceeds, cost }); return; }
    d.amount += amount; d.proceeds = plus(d.proceeds, proceeds); d.cost = plus(d.cost, cost);
    if (!d.pools.includes(r.name)) d.pools.push(r.name);
  };
  for (const r of rows) {
    if (r.day >= NEW_RULES) continue;
    if (r.kind === 'leave') add(r, 'shares', r.name, null, -r.shares, r.gbp, r.cost);
    else for (const c of r.coins) if (c.units) add(r, 'coins', c.name, c.issuer, Math.abs(c.units), c.gbp, null);
  }
  return [...found.values()]
    .map((d) => ({ ...d, gain: d.proceeds === null || d.cost === null ? null : penny(d.proceeds - d.cost) }))
    .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}

/** One year's figures for the form, pool shares and coins apart. `noCost` and `noValue` count the disposals still missing a figure. */
export function boxes(list, year) {
  const add = (kind) => {
    const t = { count: 0, proceeds: 0, cost: 0, gains: 0, losses: 0, noCost: 0, noValue: 0 };
    for (const d of list) {
      if (d.year !== year || d.kind !== kind) continue;
      t.count++; if (d.cost === null) t.noCost++; if (d.proceeds === null) t.noValue++;
      t.proceeds = penny(t.proceeds + (d.proceeds ?? 0)); t.cost = penny(t.cost + (d.cost ?? 0));
      if (d.gain > 0) t.gains = penny(t.gains + d.gain); else if (d.gain < 0) t.losses = penny(t.losses - d.gain);
    }
    return t;
  };
  return { shares: add('shares'), coins: add('coins') };
}

/** The latest tax year with something to put on a return, leaving out the year still running. Null if there is none. */
export function returnYear(list, at) {
  const today = ukDay(at);
  return list.map((d) => d.year).filter((y) => today >= `${Number(y.slice(0, 4)) + 1}-04-06`).sort().at(-1) ?? null;
}
