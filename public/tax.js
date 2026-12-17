import { $, cell, connect, count, el, flag, gbp, table, when } from './common.js';

const units = (v) => Math.abs(v).toLocaleString('en-GB', v !== 0 && Math.abs(v) < 1 ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: 2 });
const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const signed = (v) => (v > 0 ? `+${gbp(v)}` : gbp(v));
const out = (url, text, title = '') => el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', title }, text);
const HMRC = 'https://www.gov.uk/hmrc-internal-manuals/cryptoassets-manual/';
const SHOWN = 100;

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
  parts.push(el('h3', {}, 'By tax year'), table([['Tax year'], ['Times joined', 'n'], ['Coins put in', 'n'], ['Times left', 'n'], ['Coins taken out', 'n'], ['Cost of shares', 'n'], ['Gain or loss', 'n'], ...(r.years.some((y) => y.leftOut) ? [['Not worked out', 'n']] : [])],
    r.years.map((y) => [cell(y.year), cell(y.joins.toLocaleString('en-GB'), 'n'), cell(y.joins ? gbp(y.given) : '', 'n'), cell(y.exits.toLocaleString('en-GB'), 'n'), cell(y.exits ? gbp(y.proceeds) : '', 'n'), cell(y.exits ? gbp(y.cost) : '', 'n'), cell(y.exits ? signed(y.gain) : '', 'n'), ...(r.years.some((z) => z.leftOut) ? [cell(y.leftOut ? y.leftOut.toLocaleString('en-GB') : '', 'n')] : [])])));
  parts.push(el('p', { className: 'more' }, `${r.years.some((y) => y.leftOut) ? 'Coins taken out, cost and gain leave out anything not worked out. ' : ''}The gain or loss is on pool shares only. Joining can also make a gain on the coins you put in, and that needs what you paid for them. The Excel file has a column for it.`));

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
