import { gains } from './gains.js';
import { taxYear } from './matching.js';
import { boxes } from './tax-form.js';
import { book, head, num, returnRows, serial, sheet, when } from './sheets.js';

export const STATES = { ok: 'Worked out', ask: 'Needs an answer', price: 'No price', short: 'Sold more than bought', gap: 'Doesn\'t add up', rules: 'New rules from April 2027', kept: 'Nothing sold' };
const KINDS = { swap: 'Swap', join: 'Joined a pool', leave: 'Left a pool', nft: 'NFT', bought: 'Bought on an exchange', sold: 'Sold on an exchange', in: 'Arrived', out: 'Left' };
const ANSWERS = { day: 'Bought that day, or a gift or reward', paid: 'Bought earlier', mine: 'Still mine', gone: 'Sold, spent or given away that day', got: 'Sold or spent for this amount' };

/** The whole record and its sums as an Excel file, made in the page so that the answers never leave it. */
export function toSwapWorkbook(r, answers, zip) {
  const g = gains(r, answers), day = (d) => serial(`${d}T00:00:00Z`, 'date'), money = (v) => (v === null ? { v: '', s: 'money' } : num(v, 'money')), shares = (c) => (c.kind === 'shares' ? `${c.name} pool shares` : c.name);
  const years = [...new Set(g.disposals.map((d) => d.year))].sort().reverse();
  const files = [...new Set(r.events.filter((e) => e.kind === 'bought' || e.kind === 'sold').map((e) => e.where))], several = files.length || r.addresses?.length > 1;
  return book({
    Summary: sheet([
      [{ v: 'UK swap records', s: 'title' }], ...(r.addresses ?? [r.address ?? 'Example']).map((a) => ['Address', a]), ...files.map((f) => ['Exchange trades', f]), ['Read at (UTC)', when(r.at)], ['Network fees paid, in XRP', num(r.fees)], [],
      head('Tax year', 'Disposals', 'Proceeds £', 'Cost £', 'Gains £', 'Losses £', 'Without a cost'),
      ...years.map((y) => { const { shares: a, coins: b } = boxes(g.disposals, y), t = (k) => a[k] + b[k]; return [y, num(t('count'), 'int'), num(t('proceeds'), 'money'), num(t('cost'), 'money'), num(t('gains'), 'money'), num(t('losses'), 'money'), num(t('noCost'), 'int')]; }), [],
      head('Coin', 'State', 'Left', 'Cost of what is left £', 'Issuer'),
      ...g.coins.map((c) => [shares(c), STATES[c.status], num(c.left), money(c.leftCost), c.issuer ?? '']), [],
      head('Notes'), ...[...r.notes, ...NOTES].map((n) => [n]),
    ], [30, 24, 20, 22, 38, 14, 16]),
    'Tax return': sheet(returnRows(g.disposals, `Only what ${several ? 'these wallets and files show' : 'this wallet did'}. Add anything else you sold, swapped or spent.${g.open ? ` Not finished: ${g.open} question${g.open === 1 ? '' : 's'} on the Answers sheet ${g.open === 1 ? 'has' : 'have'} no answer, so sales may be missing.` : ''}`), [8, 40, 16, 16, 16, 16, 16]),
    Disposals: sheet([head('Date (UK)', 'Tax year', 'What was sold', 'Issuer', 'State', 'Amount', 'Value £', 'What it cost £', 'Gain or loss £', 'Same day', 'Next 30 days', 'Average'),
      ...g.disposals.map((d, i) => [day(d.day), d.year, shares(d), d.issuer ?? '', STATES[g.coins[d.coin].status], num(d.amount), money(d.proceeds), money(d.cost),
        { f: `IF(OR(G${i + 2}="",H${i + 2}=""),"",ROUND(G${i + 2}-H${i + 2},2))`, v: d.gain, s: 'money' }, num(d.matched?.sameDay), num(d.matched?.within30), num(d.matched?.average)])], [12, 10, 28, 38, 20, 20, 14, 16, 16, 18, 18, 18], true),
    Movements: sheet([head('Date (UK)', 'Tax year', 'What happened', 'Coin', 'Issuer', 'Amount', 'Value £', 'From or to', 'Transaction', 'Wallet or exchange', 'Fee £'),
      ...r.events.flatMap((e) => e.moves.map(([c, units, gbp, fee]) => [day(e.day), taxYear(e.day), KINDS[e.kind], shares(r.coins[c]), r.coins[c].issuer ?? '', num(units), money(gbp), e.who ?? '', e.hash ? `https://livenet.xrpl.org/transactions/${e.hash}` : '', e.where ?? r.address ?? '', fee ? num(fee, 'money') : '']))], [12, 10, 22, 28, 38, 20, 14, 38, 100, 38, 12], true),
    Answers: sheet([head('What happened', 'Coin', 'From or to', 'Times', 'First (UK)', 'Last (UK)', 'Amount', 'Answer', 'Amount typed £', 'Value that day £'),
      ...g.questions.map((q) => { const a = answers[q.key]; return [KINDS[q.dir], shares(r.coins[q.coin]), q.who, num(q.times, 'int'), day(q.first), day(q.last), num(q.units), q.answered ? ANSWERS[a.is] : 'Not answered', q.answered && (a.is === 'paid' || a.is === 'got') ? num(a.gbp, 'money') : '', money(q.gbp)]; })], [16, 28, 38, 10, 12, 12, 20, 38, 16, 16], true),
  }, zip);
}
const NOTES = [
  'Swapping one coin for another sells the first and buys the second, as in HMRC\'s example CRYPTO22257.',
  'Coins sold are matched to the same day first, then the next 30 days, then the average cost. Each kind of coin has its own average.',
  'A swap is worth what its XRP was worth at the Kraken XRP/GBP close for the day, or its official RLUSD or USDC in pounds. A swap between two other tokens is valued through the one with the deeper XRP pool.',
  'The average is right only if this record covers all of that coin you have held, in every wallet and exchange.',
  'Coins that arrived or left in amounts under £1 in all, from or to one account, are treated as bought or sold that day.',
  'Network fees are left out. Where a cost is blank, enter it in the Disposals sheet and the tax return figures follow.',
  'A record to check, not tax advice.',
];
