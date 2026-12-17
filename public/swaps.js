import { $, account, cell, connect, count, el, flag, gbp, table, when } from './common.js';
import { gains } from './gains.js';
import { STATES, toSwapWorkbook } from './swap-workbook.js';
import { boxes, returnYear } from './tax-form.js';
import { HMRC, day, formNotes, out, signed, units } from './tax-words.js';
import { zipSync } from './zip.js';

const SHOWN = 100, ASKED = 40;
const CHOICES = {
  in: { day: 'Bought that day, or a gift or reward', paid: 'Bought earlier, and I paid…', mine: 'Already mine, coming back' },
  out: { mine: 'Still mine, in another wallet or exchange', gone: 'Sold, spent or given away that day', got: 'Sold or spent, and I got…' },
};
const TYPED = ['paid', 'got'];
const named = (c) => (c.kind === 'shares' ? `${c.name} pool shares` : c.name);
const dates = (q) => (q.first === q.last ? day(q.first) : `${day(q.first)} to ${day(q.last)}`);

const options = (dir, blank, keep = () => true) => [el('option', { value: '' }, blank), ...Object.entries(CHOICES[dir]).filter(([v]) => keep(v)).map(([value, text]) => el('option', { value }, text))];

/** One arrival or departure to explain, with a box for an amount when the answer needs one. */
function question(r, q, answers, changed) {
  const name = named(r.coins[q.coin]), about = `${units(q.units)} ${name} ${q.dir === 'in' ? 'from' : 'to'} ${q.who}`;
  const typed = el('input', { type: 'number', min: 0, step: '0.01', inputMode: 'decimal', placeholder: '£ in total', hidden: true, ariaLabel: `Pounds in total for ${about}` });
  const pick = el('select', { ariaLabel: `What ${about} was` }, ...options(q.dir, 'Choose…'));
  const save = () => { typed.hidden = !TYPED.includes(pick.value); answers[q.key] = { is: pick.value, gbp: typed.value === '' ? undefined : Number(typed.value) }; };
  pick.addEventListener('change', () => { save(); changed(); if (!typed.hidden) typed.focus(); }); typed.addEventListener('input', () => { save(); changed(); });
  const line = el('div', { className: 'ask' },
    el('div', {}, el('b', {}, `${units(q.units)} ${name}`), q.dir === 'in' ? ' from ' : ' to ', /^r/.test(q.who ?? '') && !r.example ? account(q.who) : q.who ?? 'an unknown account',
      el('p', {}, `${count(q.times, 'time')}, ${dates(q)}${q.gbp === null ? ', no price found' : `, worth ${gbp(q.gbp)} at the time`}`)),
    el('div', { className: 'answer' }, pick, typed));
  return { q, line, set: (v) => { pick.value = v; save(); }, get: () => pick.value };
}

function asking(r, g, answers, changed) {
  const part = (dir, title, why) => {
    const list = g.questions.filter((q) => q.dir === dir);
    if (!list.length) return [];
    const lines = list.map((q) => question(r, q, answers, changed)), all = el('select', { id: `all-${dir}` }, ...options(dir, 'Choose…', (v) => !TYPED.includes(v)));
    all.addEventListener('change', () => { if (!all.value) return; for (const l of lines) if (!TYPED.includes(l.get())) l.set(all.value); changed(); });
    return [el('h3', {}, title), el('p', { className: 'more' }, why),
      ...(list.length > 1 ? [el('div', { className: 'ask all' }, el('label', { htmlFor: `all-${dir}` }, `The same answer for all ${list.length}`), el('div', { className: 'answer' }, all))] : []),
      el('div', { className: 'asks' }, ...lines.slice(0, ASKED).map((l) => l.line)),
      ...(list.length > ASKED ? [el('p', { className: 'more' }, `Showing the largest ${ASKED}. The choice above answers the rest too.`)] : [])];
  };
  return [...part('in', 'Coins that arrived', 'The ledger can\'t show what you paid for coins you sent in, such as XRP from an exchange. Your answers stay in this page and aren\'t sent or saved.'),
    ...part('out', 'Coins that left', 'Moving coins to a wallet or exchange of your own isn\'t a sale. Spending them or giving them away is.')];
}

function forReturn(g, year) {
  const { shares, coins } = boxes(g.disposals, year), sum = (k) => shares[k] + coins[k], numbered = year === '2025/26';
  const lines = [['13.1', 'Number of disposals', sum('count').toLocaleString('en-GB')], ['13.2', 'Disposal proceeds', gbp(sum('proceeds'))], ['13.3', 'Allowable costs', gbp(sum('cost'))], ['13.4', 'Gains, before losses', gbp(sum('gains'))], ['13.5', 'Losses', gbp(sum('losses'))]];
  const figures = table([...(numbered ? [['Box']] : []), ['On the form'], ['This wallet', 'n']], lines.map(([box, name, v]) => [...(numbered ? [cell(box)] : []), cell(name), cell(v, 'n')]));
  figures.classList.add('fits');
  const without = sum('noCost');
  return [el('h3', {}, `For your ${year} tax return`), el('p', { className: 'more' }, 'The cryptoassets section of the capital gains pages.'),
    ...(g.open ? [el('p', { className: 'warning' }, `Not finished: ${count(g.open, 'question')} above still ${g.open === 1 ? 'needs' : 'need'} an answer${without ? `, and ${count(without, 'disposal')} ${without === 1 ? 'has' : 'have'} no cost yet` : ''}.`)]
      : without ? [el('p', { className: 'warning' }, `Not complete: ${count(without, 'disposal')} could not be worked out, so costs, gains and losses are missing ${without === 1 ? 'it' : 'them'}. The list of coins below says why.`)] : []),
    figures, el('ul', { className: 'notes' }, ...[['This is only what this wallet did. Add anything else you sold, swapped or spent that year.'], ['Everything of one kind that went on the same day counts as one disposal.'], ...(numbered ? formNotes() : [])].map((n) => el('li', {}, ...n)))];
}

const WHY = { ask: 'Needs an answer above', price: 'No price for one of its swaps', short: 'More was sold than the record shows being bought. Check the answers above', gap: 'The record doesn\'t add up to what the wallet holds', rules: 'New rules are due from 6 April 2027' };
function figures(r, g, year, choose) {
  const parts = [], years = [...new Set(g.disposals.map((d) => d.year))].sort().reverse(); if (!years.length) return [el('p', {}, g.open ? 'Nothing was swapped. Answer the questions above to see if anything was sold.' : 'Nothing was sold or swapped, so there is no gain or loss.')];
  parts.push(...forReturn(g, year));
  parts.push(el('h3', {}, 'By coin'));
  if (years.length > 1) parts.push(el('div', { className: 'choices', role: 'group', ariaLabel: 'Tax year' }, ...years.map((y) => { const b = el('button', { type: 'button', ariaPressed: String(y === year) }, y); b.addEventListener('click', () => choose(y)); return b; })));
  const coins = g.coins.map((c, i) => ({ c, list: g.disposals.filter((d) => d.coin === i && d.year === year) })).filter((x) => x.list.length)
    .map(({ c, list }) => { const t = (k) => (list.some((d) => d[k] === null) ? null : list.reduce((a, d) => a + d[k], 0)); return { c, days: list.length, proceeds: t('proceeds'), cost: t('cost'), gain: t('gain') }; })
    .sort((a, b) => Math.abs(b.gain ?? Infinity) - Math.abs(a.gain ?? Infinity));
  parts.push(table([['Coin'], ['Gain or loss', 'n'], ['Proceeds', 'n'], ['Cost', 'n'], ['Disposals', 'n']], coins.slice(0, SHOWN).map((x) => [cell(x.c.issuer && !r.example ? out(`https://livenet.xrpl.org/accounts/${x.c.issuer}`, named(x.c), x.c.issuer) : named(x.c)), x.gain === null ? cell(WHY[x.c.status], 'n why') : cell(signed(x.gain), 'n'), cell(gbp(x.proceeds), 'n'), cell(x.cost === null ? '' : gbp(x.cost), 'n'), cell(x.days.toLocaleString('en-GB'), 'n')])));
  const all = g.disposals.filter((d) => d.year === year);
  parts.push(el('h3', {}, `Every disposal in ${year}`), table([['Date (UK)'], ['What was sold'], ['Gain or loss', 'n'], ['Proceeds', 'n'], ['Cost', 'n'], ['Amount', 'n']],
    all.slice(0, SHOWN).map((d) => [cell(day(d.day)), cell(named(d)), cell(d.gain === null ? STATES[g.coins[d.coin].status] : signed(d.gain), 'n'), cell(gbp(d.proceeds), 'n'), cell(d.cost === null ? '' : gbp(d.cost), 'n'), cell(units(d.amount), 'n')])));
  if (all.length > SHOWN) parts.push(el('p', { className: 'more' }, `Showing the latest ${SHOWN} of ${all.length.toLocaleString('en-GB')}. The Excel file has them all.`));
  return parts;
}

function show(r) {
  const answers = {}; let g = gains(r, answers), year = null;
  const swaps = r.events.filter((e) => e.kind === 'swap').length, pools = r.events.filter((e) => e.kind === 'join' || e.kind === 'leave').length;
  const save = el('button', { type: 'button', className: 'button' }, 'Download Excel file');
  save.addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([toSwapWorkbook(r, answers, zipSync)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    el('a', { href: url, download: `uk-swap-records-${(r.address ?? 'example').slice(0, 8)}-${r.at.slice(0, 10)}.xlsx` }).click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
  });
  const top = el('div', { className: 'top' }, el('div', {}, el('h2', {}, r.events.length ? `${count(swaps, 'swap')}${pools ? `, and ${count(pools, 'pool join or exit', 'pool joins and exits')}` : ''}` : r.notes.length ? 'Not worked out' : 'Nothing to list'), el('p', {}, r.example ?? `${r.address}, at ${when(r.at)} UTC`)), r.events.length ? save : null);
  const warnings = r.notes.map((n) => el('p', { className: 'warning' }, n));
  if (!r.events.length) return $('result').replaceChildren(top, ...warnings, ...(r.notes.length ? [] : [el('p', {}, 'Check the address.')]));

  const heads = el('dl', { className: 'flags' }), body = el('div', {});
  const draw = () => {
    g = gains(r, answers); const years = [...new Set(g.disposals.map((d) => d.year))].sort().reverse(); if (!years.includes(year)) year = returnYear(g.disposals, r.at) ?? years[0];
    heads.replaceChildren(...years.slice(0, 3).map((y) => {
      const list = g.disposals.filter((d) => d.year === y), done = new Set(list.filter((d) => d.gain !== null).map((d) => d.coin)).size, coins = new Set(list.map((d) => d.coin)).size, gain = list.reduce((t, d) => t + (d.gain ?? 0), 0);
      return flag(y, done ? signed(gain) : 'Not yet', done === coins && !g.open ? `${gain < 0 ? 'loss' : 'gain'}, with every coin worked out` : `${done} of ${count(coins, 'coin')} worked out so far`);
    }));
    body.replaceChildren(...figures(r, g, year, (y) => { year = y; draw(); }));
  };
  draw();
  const notes = [
    ['Swapping one coin for another sells the first and buys the second, as in ', out(`${HMRC}crypto22257`, 'HMRC\'s own example'), '.'],
    ['Coins sold are matched in ', out(`${HMRC}crypto22200`, 'HMRC\'s order'), ': the same day, then the next 30 days, then the average cost.'],
    ['The average is right only if this wallet\'s record covers all of that coin you have held. Coins in your other wallets and exchanges count too.'],
    ['A swap is worth what its XRP was worth at Kraken\'s XRP/GBP close for the day, or its official RLUSD or USDC in pounds. A swap between two other tokens is valued through an XRP pool.'],
    ...(g.small.in + g.small.out ? [[`${count(g.small.in + g.small.out, 'small transfer')} aren't asked about, because each account's came to under £1. They count as bought or sold that day.`]] : []),
    [`Network fees, ${units(r.fees)} XRP in all, are left out.`],
    ['Rewards and some airdrops can be taxed as income as well. This doesn\'t work that out.'],
    ['It is a record to check with an accountant. It isn\'t tax advice.'],
  ];
  $('result').replaceChildren(top, ...warnings, heads, ...asking(r, g, answers, draw), body, el('h3', {}, 'How to read this'), el('ul', { className: 'notes' }, ...notes.map((n) => el('li', {}, ...n))));
}

connect(() => ({ path: 'api/swaps', query: {} }), show, (r) => (r.complete ? null : `Still reading. This wallet has a long history, and ${r.read.toLocaleString('en-GB')} transactions are done so far.`));
$('example').addEventListener('click', async () => { show(await (await fetch('swaps-example.json')).json()); $('message').textContent = ''; $('result').hidden = false; });
