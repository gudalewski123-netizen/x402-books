import { $, cell, connect, count, el, flag, gbp, table, when } from './common.js';
import { boxes, disposals, returnYear } from './tax-form.js';

const units = (v) => Math.abs(v).toLocaleString('en-GB', v !== 0 && Math.abs(v) < 1 ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: 2 });
const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const signed = (v) => (v > 0 ? `+${gbp(v)}` : gbp(v));
const out = (url, text, title = '') => el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', title }, text);
const HMRC = 'https://www.gov.uk/hmrc-internal-manuals/cryptoassets-manual/';
const SHOWN = 100;

/** The boxes on the capital gains form that this wallet's joins and exits fill in, for the last tax year that has ended. */
function forReturn(r) {
  const list = disposals(r.rows), year = returnYear(list, r.at);
  if (!year) return [];
  const { shares, coins } = boxes(list, year), numbered = year === '2025/26', ask = 'Needs cost';
  const lines = [
    ['13.1', 'Number of disposals', shares.count.toLocaleString('en-GB'), coins.count.toLocaleString('en-GB')],
    ['13.2', 'Disposal proceeds', gbp(shares.proceeds), gbp(coins.proceeds)],
    ['13.3', 'Allowable costs', gbp(shares.cost), ask],
    ['13.4', 'Gains, before losses', gbp(shares.gains), ask],
    ['13.5', 'Losses', gbp(shares.losses), ask],
  ];
  const figures = table([...(numbered ? [['Box']] : []), ['On the form'], ...(shares.count ? [['Pool shares', 'n']] : []), ...(coins.count ? [['Coins put in', 'n']] : [])],
      lines.map(([box, name, a, b]) => [...(numbered ? [cell(box)] : []), cell(name), ...(shares.count ? [cell(a, 'n')] : []), ...(coins.count ? [cell(b, 'n')] : [])]));
  figures.classList.add('fits');
  const parts = [el('h3', {}, `For your ${year} tax return`), el('p', { className: 'more' }, 'The cryptoassets section of the capital gains pages.'), figures];
  const noValue = shares.noValue + coins.noValue;
  if (shares.noCost) parts.push(el('p', { className: 'warning' }, `Not complete: ${count(shares.noCost, 'disposal')} of pool shares could not be worked out, so costs, gains and losses are missing ${shares.noCost === 1 ? 'it' : 'them'}.`));
  if (noValue) parts.push(el('p', { className: 'warning' }, `Not complete: ${count(noValue, 'disposal')} had no sterling price, so proceeds are missing ${noValue === 1 ? 'it' : 'them'}.`));
  parts.push(el('ul', { className: 'notes' }, ...[
    coins.count ? ['The ledger doesn\'t show what you paid for the coins. Enter it in the Excel file\'s Disposals sheet, and its Tax return sheet adds up every box.'] : null,
    ['This is only what this wallet did in XRPL pools. Add anything else you sold, swapped or spent that year.'],
    ['Coins of one kind that went on the same day count as one disposal, so the number can differ from the joins and exits below.'],
    numbered ? ['HMRC wants these pages if everything you sold that year came to more than £50,000, if your gains before losses were more than £3,000, or if you want to claim a loss. The full list is in the notes to ', out('https://www.gov.uk/government/publications/self-assessment-capital-gains-summary-sa108', 'form SA108'), '.'] : null,
    numbered && new Date() < new Date('2027-02-01T00:00:00Z') ? ['The deadline to file online, and to pay, is ', out('https://www.gov.uk/self-assessment-tax-returns/deadlines', '31 January 2027'), '.'] : null,
  ].filter(Boolean).map((n) => el('li', {}, ...n))));
  return parts;
}

function show(r) {
  const parts = [], joins = r.rows.filter((x) => x.kind === 'join').length, exits = r.rows.length - joins;
  parts.push(el('div', { className: 'top' },
    el('div', {}, el('h2', {}, r.rows.length ? `Joined ${count(joins, 'time')} and left ${count(exits, 'time')}, across ${count(r.pools.length, 'pool')}` : r.pools.length || r.notes.length ? 'Nothing to list' : 'This wallet has never joined a pool'), el('p', {}, r.example ?? `${r.address}, at ${when(r.at)} UTC`)),
    r.rows.length && !r.example ? el('a', { className: 'button', href: `api/tax.xlsx?${new URLSearchParams({ address: r.address })}` }, 'Download Excel file') : null));
  if (r.notes.length) parts.push(...r.notes.map((n) => el('p', { className: 'warning' }, n)));
  if (!r.rows.length) { if (!r.notes.length) parts.push(el('p', {}, 'Check the address.')); return $('result').replaceChildren(...parts); }

  const latest = r.years.filter((y) => y.exits > 0).slice(0, 3);
  if (latest.length) parts.push(el('dl', { className: 'flags' }, ...latest.map((y) => {
    const worked = r.rows.filter((x) => x.year === y.year && x.gain !== null).length;
    return flag(y.year, worked ? signed(y.gain) : 'Not worked out', worked ? `${y.gain < 0 ? 'loss' : 'gain'} on pool shares, from ${worked < y.exits ? `${worked.toLocaleString('en-GB')} of ` : ''}${count(y.exits, 'exit')}` : 'see the note above');
  })));
  parts.push(...forReturn(r));
  parts.push(el('h3', {}, 'By tax year'), table([['Tax year'], ['Times joined', 'n'], ['Coins put in', 'n'], ['Times left', 'n'], ['Coins taken out', 'n'], ['Cost of shares', 'n'], ['Gain or loss', 'n'], ...(r.years.some((y) => y.leftOut) ? [['Not worked out', 'n']] : [])],
    r.years.map((y) => [cell(y.year), cell(y.joins.toLocaleString('en-GB'), 'n'), cell(y.joins ? gbp(y.given) : '', 'n'), cell(y.exits.toLocaleString('en-GB'), 'n'), cell(y.exits ? gbp(y.proceeds) : '', 'n'), cell(y.exits ? gbp(y.cost) : '', 'n'), cell(y.exits ? signed(y.gain) : '', 'n'), ...(r.years.some((z) => z.leftOut) ? [cell(y.leftOut ? y.leftOut.toLocaleString('en-GB') : '', 'n')] : [])])));
  parts.push(el('p', { className: 'more' }, `${r.years.some((y) => y.leftOut) ? 'Coins taken out, cost and gain leave out anything not worked out. ' : ''}The gain or loss is on pool shares only. Joining can also make a gain on the coins you put in, and that needs what you paid for them. The Excel file has a column for it, in its Disposals sheet.`));

  parts.push(el('h3', {}, 'Every join and exit'), table([['Date (UK)'], ['Pool'], ['What happened'], ['Coins', 'n'], ['Value', 'n'], ['Cost of shares', 'n'], ['Gain or loss', 'n'], ['Transaction']],
    r.rows.slice(0, SHOWN).map((x) => [cell(day(x.day)), cell(out(`https://livenet.xrpl.org/accounts/${x.amm}`, x.name, x.amm)), cell(x.kind === 'join' ? 'Joined' : 'Left'),
      cell(x.coins.filter((c) => c.units).map((c) => `${units(c.units)} ${c.name}`).join(' + '), 'n'), cell(gbp(x.gbp), 'n'), cell(x.cost === null ? '' : gbp(x.cost), 'n'), cell(x.kind === 'join' ? '' : x.gain === null ? 'Not worked out' : signed(x.gain), 'n'),
      cell(r.example ? 'Example' : out(`https://livenet.xrpl.org/transactions/${x.hash}`, `${x.hash.slice(0, 10)}…`))])));
  if (r.rows.length > SHOWN) parts.push(el('p', { className: 'more' }, `Showing the latest ${SHOWN} of ${r.rows.length.toLocaleString('en-GB')}. The Excel file has them all.`));

  parts.push(el('h3', {}, 'How to read this'), el('ul', { className: 'notes' }, ...[
    ['Joining is treated as selling the coins that go in, and leaving as selling the pool shares, as in ', out(`${HMRC}crypto61680`, 'HMRC\'s own example'), '. Whether that applies to you depends on the facts.'],
    ['Pool shares are matched in HMRC\'s order: the same day, then the next 30 days, then the average cost.'],
    ['XRP is valued at Kraken\'s XRP/GBP close for the day, and the other coin at the pool\'s own rate a few seconds after the transaction. In a pool of two ordinary tokens, one of them is valued through its own XRP pool.'],
    ['A ', out('https://www.gov.uk/government/publications/cryptoasset-loans-and-liquidity-pools', 'draft law'), ' would change how pools are taxed from 6 April 2027. It isn\'t in force, and it may not cover pools built into a ledger, like XRPL\'s.'],
    ['This covers one wallet. Coins and shares you hold in other wallets and exchanges count too.'],
    ['It is a record to check with an accountant. It isn\'t tax advice.'],
  ].map((n) => el('li', {}, ...n))));
  $('result').replaceChildren(...parts);
}

connect(() => ({ path: 'api/tax', query: {} }), show, (r) => (r.complete ? null : `Still reading. This wallet has a long history${r.readTo ? `, and it has got back to ${day(r.readTo)}` : ''}.`));
$('example').addEventListener('click', async () => { show(await (await fetch('tax-example.json')).json()); $('message').textContent = ''; $('result').hidden = false; });
