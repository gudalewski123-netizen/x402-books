import { $, account, amount, cell, connect, count, el, flag, pct, short, table, usd, when } from './common.js';

function side(title, t) {
  if (!t.count) return [];
  const rows = Object.entries(t.byAsset).map(([a, v]) => [cell(a), cell(v.count.toLocaleString('en-US'), 'n'), cell(amount(v.amount), 'n'), cell(usd(v.usd), 'n')]);
  return [el('h3', {}, title), table([['Paid in'], ['Payments', 'n'], ['Amount', 'n'], ['US dollars', 'n']], rows, [cell('Total'), cell(t.count.toLocaleString('en-US'), 'n'), cell(''), cell(el('span', {}, usd(t.usd)), 'n')])];
}

function show(r, { days }) {
  const { sales, purchases } = r.summary, f = r.flags, top = f.topBuyer, big = f.topBuyerByValue;
  const said = [];
  if (sales.count) said.push(`${count(sales.count, 'sale')} worth ${usd(sales.usd)} from ${count(f.distinctBuyers, 'buyer')}`);
  if (purchases.count) said.push(`${count(purchases.count, 'purchase')} costing ${usd(purchases.usd)}`);
  const out = [];
  out.push(el('div', { className: 'top' },
    el('div', {}, el('h2', {}, said.length ? said.join(', and ') : 'No x402 payments in this period'), el('p', {}, `${r.address}, ${r.from.slice(0, 10)} to ${r.to.slice(0, 10)} (UTC)`)),
    said.length ? el('a', { className: 'button', href: `api/report.xlsx?${new URLSearchParams({ address: r.address, days })}` }, 'Download Excel file') : null));
  if (!r.complete) out.push(el('p', { className: 'warning' }, r.notes[0]));
  if (!said.length) { if (r.complete) out.push(el('p', {}, 'Check the address, or choose a longer period.')); return $('result').replaceChildren(...out); }

  if (top) out.push(el('dl', { className: 'flags' },
    flag('Distinct buyers', f.distinctBuyers.toLocaleString('en-US'), f.distinctBuyers === 1 ? 'Every sale came from the same wallet.' : 'Separate wallets. One person can own several.'),
    flag('Largest buyer', pct((big ?? top)[big ? 'shareOfValue' : 'shareOfPayments']), big
      ? `of value, from ${short(big.address)}. ${big.address === top.address ? `It also made ${pct(top.shareOfPayments).toLowerCase()} of payments.` : `A different wallet, ${short(top.address)}, made ${pct(top.shareOfPayments).toLowerCase()} of payments.`}`
      : `of payments, from ${short(top.address)}`),
    flag('Claw Credit (estimate)', pct(f.clawCredit.shareOfPayments), `of payments came from wallets t54 funds on credit${f.clawCredit.uncheckedPayments ? `. ${count(f.clawCredit.uncheckedPayments, 'payment')} not checked` : ''}`)));
  out.push(...side('Sales', sales), ...side('Purchases', purchases));

  if (r.journal.length) {
    out.push(el('h3', {}, 'Draft journal'), table([['Date'], ['Account'], ['Debit', 'n'], ['Credit', 'n'], ['Description']],
      r.journal.map((l) => [cell(l.date), cell(l.account, l.credit ? 'in' : ''), cell(l.debit ? Number(l.debit).toLocaleString('en-US', { minimumFractionDigits: 2 }) : '', 'n'), cell(l.credit ? Number(l.credit).toLocaleString('en-US', { minimumFractionDigits: 2 }) : '', 'n'), cell(l.note)])));
  }
  if (r.buyers.length) {
    out.push(el('h3', {}, 'Buyers'), table([['Wallet'], ['Payments', 'n'], ['US dollars', 'n'], ['First'], ['Last'], ['Claw Credit']],
      r.buyers.slice(0, 10).map((b) => [cell(account(b.address)), cell(b.payments.toLocaleString('en-US'), 'n'), cell(usd(b.usd), 'n'), cell(when(b.first)), cell(when(b.last)), cell(b.clawCredit === null ? 'Not checked' : b.clawCredit ? 'Yes' : 'No')])));
    if (r.buyers.length > 10) out.push(el('p', { className: 'more' }, `Showing 10 of ${r.buyers.length.toLocaleString('en-US')}. The Excel file has them all.`));
  }
  out.push(el('h3', {}, 'Payments'), table([['Date (UTC)'], ['Type'], ['Other party'], ['Amount', 'n'], ['US dollars', 'n'], ['Transaction']],
    r.payments.slice(0, 50).map((p) => [cell(when(p.date)), cell(p.kind === 'sale' ? 'Sale' : 'Purchase'), cell(account(p.party)), cell(`${amount(p.amount)} ${p.asset}`, 'n'), cell(usd(p.usd), 'n'),
      cell(el('a', { href: `https://livenet.xrpl.org/transactions/${p.hash}`, target: '_blank', rel: 'noopener noreferrer' }, `${p.hash.slice(0, 10)}…`))])));
  if (r.payments.length > 50) out.push(el('p', { className: 'more' }, `Showing the newest 50 of ${r.payments.length.toLocaleString('en-US')}. The Excel file has them all.`));

  out.push(el('h3', {}, 'Before you post this'), el('ul', { className: 'notes' }, ...[
    'The journal is a draft. Receipts are shown as service revenue, so change the account if they are deposits or money held for others.',
    'XRP is valued at the daily Kraken XRP/USD close. RLUSD and USDC are valued at one dollar.',
    'Gains and losses on XRP spent are not calculated, because they need your cost basis.',
    ...r.notes.slice(r.complete ? 0 : 1),
  ].map((n) => el('li', {}, n))));
  $('result').replaceChildren(...out);
}

const run = connect(() => ({ path: 'api/report', query: { days: $('days').value } }), show);
$('example').addEventListener('click', () => { $('address').value = 'rnFHPGmgTLSg7hjzfr8wiHaTdTh3PijrZZ'; $('days').value = '365'; run(); });
