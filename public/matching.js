// UK tax years, and the order in which HMRC matches what was sold with what was bought. Used by the server, the pages and the Excel files.
export function taxYear(day) {
  const start = Number(day.slice(0, 4)) - (day.slice(5) < '04-06' ? 1 : 0);
  return `${start}/${String((start + 1) % 100).padStart(2, '0')}`;
}
export const addDays = (day, n) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * What each lot that left had cost. `moves` are { day, shares (minus for leaving), gbp }. The order is the same day, then what was
 * acquired in the next 30 days, then the average cost of the rest (TCGA 1992 s.105, s.106A and s.104). A move marked `earlier` was
 * bought before it arrived, so it joins the average without being matched to a day. Gives null for arrivals. `short` is how many
 * of a lot had no purchase behind them.
 */
export function matchShares(moves) {
  const days = new Map();
  for (const m of moves) {
    const d = days.get(m.day) ?? { day: m.day, in: 0, paid: 0, out: 0, cost: 0, old: 0, oldPaid: 0, short: 0 }; days.set(m.day, d);
    if (m.shares < 0) d.out -= m.shares; else if (m.earlier) { d.old += m.shares; d.oldPaid += m.gbp; } else { d.in += m.shares; d.paid += m.gbp; }
  }
  const list = [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
  for (const d of list) {
    d.each = d.in ? d.paid / d.in : 0; d.same = Math.min(d.in, d.out);
    d.cost = d.same * d.each; d.inLeft = d.in - d.same; d.outLeft = d.out - d.same; d.soon = 0;
  }
  list.forEach((d, i) => {
    const last = addDays(d.day, 30);
    for (let j = i + 1; d.outLeft && j < list.length && list[j].day <= last; j++) {
      const a = list[j], n = Math.min(d.outLeft, a.inLeft); d.cost += n * a.each; d.outLeft -= n; a.inLeft -= n; d.soon += n;
    }
  });
  let pool = 0, paid = 0;
  for (const d of list) {
    pool += d.inLeft + d.old; paid += d.inLeft * d.each + d.oldPaid;
    if (!d.outLeft) continue;
    const gone = pool > 0 ? paid * Math.min(1, d.outLeft / pool) : 0; d.short = Math.max(0, d.outLeft - pool); d.cost += gone; paid -= gone; pool = Math.max(0, pool - d.outLeft);
  }
  return Object.assign(moves.map((m) => {
    if (m.shares >= 0) return null;
    const d = days.get(m.day), part = -m.shares / d.out;
    return { cost: d.cost * part, sameDay: d.same * part, within30: d.soon * part, average: d.outLeft * part, short: d.short * part };
  }), { left: pool, leftCost: paid });
}
