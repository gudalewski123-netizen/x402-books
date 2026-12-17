import { matchShares, taxYear } from './matching.js';
import { NEW_RULES } from './tax-form.js';

// Gains on every coin a wallet swapped. The ledger shows what each swap was worth. It can't show what coins sent in had cost, or whether
// coins sent out were sold, so those are questions, and `answers` holds what the person said. Runs in the page, and for the Excel file.

export const SMALL = 1; // pounds. Less than this from or to one account, in one coin, isn't asked about.
const penny = (v) => Math.round(v * 100) / 100 + 0;
const plus = (a, b) => (a === null || b === null ? null : a + b); // one missing figure makes the total missing

/** A name for a coin that stays the same whichever wallets are read. A pool's shares go by the pool, whose name isn't always known. */
export const coinKey = (c) => (c.issuer === null ? c.name : `${c.kind === 'shares' ? 'shares' : c.name}.${c.issuer}`);

/** Coins that arrived or left without a swap, put together by who sent or received them. */
export function groups(report) {
  const found = new Map(), names = report.coins.map(coinKey);
  for (const e of report.events) {
    if (e.kind !== 'in' && e.kind !== 'out') continue;
    for (const [coin, units, gbp] of e.moves) {
      const key = `${e.kind}|${e.who}|${names[coin]}`, g = found.get(key) ?? { key, dir: e.kind, who: e.who, coin, units: 0, gbp: 0, times: 0, first: e.day, last: e.day }; found.set(key, g);
      g.units += Math.abs(units); g.gbp = plus(g.gbp, gbp); g.times++; g.last = e.day;
    }
  }
  return [...found.values()];
}

/** What an answer makes of one arrival or departure: a purchase, a sale, nothing at all, or `null` when it hasn't been answered. */
function settle(g, answer, units, gbp, day) {
  const is = g.gbp !== null && g.gbp < SMALL ? 'small' : answer?.is, typed = Number.isFinite(answer?.gbp) && answer.gbp >= 0 ? answer.gbp * (Math.abs(units) / g.units) : null;
  if (is === 'mine') return [];
  if (is === 'small' || is === (g.dir === 'in' ? 'day' : 'gone')) return [{ day, shares: units, gbp }];
  if (is === 'paid' && g.dir === 'in' && typed !== null) return [{ day, shares: units, gbp: typed, earlier: true }];
  if (is === 'got' && g.dir === 'out' && typed !== null) return [{ day, shares: units, gbp: typed }];
  return null;
}

/**
 * @param report what `/api/swaps` gives: coins, and events oldest first, each with its moves [coin, how many, pounds, and any
 * fee for selling]
 * @param answers by group key: { is: 'day' | 'paid' | 'mine' | 'gone' | 'got', gbp }
 * @returns each coin's state, each disposal (one per coin per day, newest first), and the questions that matter
 */
export function gains(report, answers = {}) {
  const all = groups(report), byKey = new Map(all.map((g) => [g.key, g])), small = { in: 0, out: 0 };
  const names = report.coins.map(coinKey), coins = report.coins.map((c) => ({ ...c, moves: [], open: false, rules: false }));
  for (const e of report.events) for (const [i, units, gbp, fee = 0] of e.moves) {
    const c = coins[i], g = byKey.get(`${e.kind}|${e.who}|${names[i]}`);
    if ((e.kind === 'join' || e.kind === 'leave') && e.day >= NEW_RULES) { c.rules = true; continue; }
    const now = g ? settle(g, answers[g.key], units, gbp, e.day) : [{ day: e.day, shares: units, gbp, fee }];
    if (now) c.moves.push(...now); else if (g.dir === 'out') c.unsaid = true; else c.open = true;
  }
  const disposals = [];
  coins.forEach((c, i) => {
    const sells = c.moves.some((m) => m.shares < 0), matters = sells || c.unsaid || c.rules, matched = matchShares(c.moves.map((m) => ({ ...m, gbp: m.gbp ?? 0 })));
    const sold = c.moves.reduce((t, m) => t - Math.min(0, m.shares), 0), short = matched.reduce((t, m) => t + (m?.short ?? 0), 0) > sold * 1e-6;
    c.status = !matters ? 'kept' : !c.ties ? 'gap' : c.rules ? 'rules' : c.unsaid || c.open ? 'ask' : c.moves.some((m) => m.gbp === null) ? 'price' : short ? 'short' : 'ok';
    c.left = matched.left; c.leftCost = c.status === 'ok' ? penny(matched.leftCost) : null;
    const days = new Map();
    c.moves.forEach((m, n) => {
      if (m.shares >= 0) return;
      const { sameDay, within30, average, cost } = matched[n];
      const d = days.get(m.day) ?? { day: m.day, year: taxYear(m.day), coin: i, name: c.name, issuer: c.issuer, kind: c.kind, amount: 0, proceeds: 0, cost: 0, matched: { sameDay: 0, within30: 0, average: 0 } }; days.set(m.day, d);
      d.amount -= m.shares; d.proceeds = plus(d.proceeds, m.gbp); d.cost += cost + (m.fee ?? 0); d.matched.sameDay += sameDay; d.matched.within30 += within30; d.matched.average += average;
    });
    for (const d of days.values()) {
      const ok = c.status === 'ok'; d.proceeds = d.proceeds === null ? null : penny(d.proceeds); d.cost = ok ? penny(d.cost) : null;
      disposals.push({ ...d, matched: ok ? d.matched : null, gain: ok ? penny(d.proceeds - d.cost) : null });
    }
  });
  const questions = [];
  for (const g of all) {
    if (g.gbp !== null && g.gbp < SMALL) { small[g.dir] += g.times; continue; }
    const c = coins[g.coin]; // what a coin cost only matters once some of it has gone
    if (g.dir === 'out' || c.unsaid || c.moves.some((m) => m.shares < 0)) questions.push({ ...g, answered: settle(g, answers[g.key], 1, g.gbp, g.last) !== null });
  }
  return {
    small, open: questions.filter((q) => !q.answered).length, questions: questions.sort((a, b) => (b.gbp ?? Infinity) - (a.gbp ?? Infinity)),
    coins: coins.map(({ moves, open, rules, unsaid, ...c }) => c),
    disposals: disposals.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0)),
  };
}
