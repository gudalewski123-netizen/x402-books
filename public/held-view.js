// The "What you still hold" part of the US and Canada pages, drawn from what held.js works out.
import { cell, count, el, table } from './common.js';
import { units } from './tax-words.js';

const WHY = { cost: 'Cost not worked out yet', price: 'No price today' };

/** h: what holdings() gave. money and signed write amounts in the page's money; long is true on the US page; name draws a coin. */
export function stillHeld(h, { money, signed, long, name, notes }) {
  if (!h.rows.length) return [];
  const rows = [...h.rows].sort((a, b) => (b.value ?? -1) - (a.value ?? -1)), t = h.total, done = h.rows.length - h.left, blank = long ? [cell(''), cell('')] : [];
  const line = (r) => [cell(name(r)), cell(units(r.units), 'n'), cell(r.cost === null ? '' : money(r.cost), 'n'), cell(r.value === null ? '' : money(r.value), 'n'),
    ...(r.why ? [cell(WHY[r.why], 'n why'), ...blank] : [cell(signed(r.gain), 'n'), ...(long ? [cell(r.short ? signed(r.short.gain) : '', 'n'), cell(r.long ? signed(r.long.gain) : '', 'n')] : [])])];
  const sum = done ? `Sold today, ${done === 1 ? 'it' : `the ${count(done, 'coin')} worked out here`} would come to ${signed(t.gain)}${long ? `: ${signed(t.short)} short-term and ${signed(t.long)} long-term` : ''}. ${done === 1 ? 'It cost' : 'They cost'} ${money(t.cost)} and ${done === 1 ? 'is' : 'are'} worth ${money(t.value)}.` : '';
  return [el('h3', {}, 'What you still hold'),
    el('p', { className: 'more' }, 'What the coins you still hold cost, what they are worth today, and the gain or loss if they were sold now. Nothing is taxed until it is sold or swapped.'),
    el('p', {}, done ? `${sum}${h.left ? ` ${count(h.left, 'coin')} ${h.left === 1 ? 'isn\'t' : 'aren\'t'} in that, as the table says.` : ''}` : 'Not worked out yet, for the reasons in the table.'),
    table([['Coin'], ['Held', 'n'], ['Cost', 'n'], ['Worth today', 'n'], ['Gain or loss if sold', 'n'], ...(long ? [['Short-term', 'n'], ['Long-term', 'n']] : [])], rows.slice(0, 100).map(line)),
    el('ul', { className: 'notes' }, ...notes.map((n) => el('li', {}, ...n)))];
}
