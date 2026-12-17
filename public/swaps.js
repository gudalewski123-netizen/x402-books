import { $, CLEARED, account, cell, connect, count, el, flag, gbp, request, secretLike, short, table, trouble, when } from './common.js';
import { gains } from './gains.js';
import { fill, joinReports, unpriced } from './join.js';
import { STATES, toSwapWorkbook } from './swap-workbook.js';
import { boxes, returnYear } from './tax-form.js';
import { HMRC, day, formNotes, out, signed, units } from './tax-words.js';
import { COLUMNS, readTrades } from './trades.js';
import { zipSync } from './zip.js';

const SHOWN = 100, ASKED = 40, WALLETS = 10, KEPT = 'uk-swaps';
const CHOICES = {
  in: { day: 'Bought that day, or a gift or reward', paid: 'Bought earlier, and I paid…', mine: 'Already mine, so nothing was bought' },
  out: { mine: 'Still mine, in another wallet or exchange', gone: 'Sold, spent or given away that day', got: 'Sold or spent, and I got…' },
};
const TYPED = ['paid', 'got'], ADD = 'It\'s my wallet, so read it too';
const named = (c) => (c.kind === 'shares' ? `${c.name} pool shares` : c.name);
const dates = (q) => (q.first === q.last ? day(q.first) : `${day(q.first)} to ${day(q.last)}`);

const options = (dir, blank, keep = () => true) => [el('option', { value: '' }, blank), ...Object.entries(CHOICES[dir]).filter(([v]) => keep(v)).map(([value, text]) => el('option', { value }, text))];

/** One arrival or departure to explain, with a box for an amount when the answer needs one. */
function question(r, q, answers, changed, add) {
  const name = named(r.coins[q.coin]), about = `${units(q.units)} ${name} ${q.dir === 'in' ? 'from' : 'to'} ${q.who}`;
  const typed = el('input', { type: 'number', min: 0, step: '0.01', inputMode: 'decimal', placeholder: '£ in total', hidden: true, ariaLabel: `Pounds in total for ${about}` });
  const linked = /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(q.who ?? '') && !r.example, old = answers[q.key];
  const pick = el('select', { ariaLabel: `What ${about} was` }, ...options(q.dir, 'Choose…', (v) => q.gbp !== null || (v !== 'day' && v !== 'gone')), linked ? el('option', { value: 'add' }, ADD) : null);
  if (old) { pick.value = old.is; typed.value = old.gbp ?? ''; typed.hidden = !TYPED.includes(old.is); }
  const save = () => { typed.hidden = !TYPED.includes(pick.value); answers[q.key] = { is: pick.value, gbp: typed.value === '' ? undefined : Number(typed.value) }; };
  pick.addEventListener('change', () => { if (pick.value === 'add') { pick.value = answers[q.key]?.is ?? ''; add(q.who); return; } save(); changed(); if (!typed.hidden) typed.focus(); }); typed.addEventListener('input', () => { save(); changed(); });
  const line = el('div', { className: 'ask' },
    el('div', {}, el('b', {}, `${units(q.units)} ${name}`), q.dir === 'in' ? ' from ' : ' to ', linked ? account(q.who) : q.who ?? 'an unknown account',
      el('p', {}, `${count(q.times, 'time')}, ${dates(q)}${q.gbp === null ? ', no price found' : `, worth ${gbp(q.gbp)} at the time`}`)),
    el('div', { className: 'answer' }, pick, typed));
  return { q, line, set: (v) => { pick.value = v; save(); }, get: () => pick.value };
}

function asking(r, g, answers, changed, add) {
  const twice = tradesIn(r) ? { in: 'XRP from an exchange whose trades you added is already mine. Any other answer counts it twice.', out: 'XRP sent to an exchange whose trades you added is still mine. Any other answer counts its sale twice.' } : {};
  const part = (dir, title, why) => {
    const list = g.questions.filter((q) => q.dir === dir);
    if (!list.length) return [];
    const lines = list.map((q) => question(r, q, answers, changed, add)), all = el('select', { id: `all-${dir}` }, ...options(dir, 'Choose…', (v) => !TYPED.includes(v)));
    all.addEventListener('change', () => { if (!all.value) return; for (const l of lines) if (!TYPED.includes(l.get())) l.set(all.value); changed(); });
    return [el('h3', {}, title), el('p', { className: 'more' }, why), ...(twice[dir] ? [el('p', { className: 'more bad' }, twice[dir])] : []),
      ...(list.length > 1 ? [el('div', { className: 'ask all' }, el('label', { htmlFor: `all-${dir}` }, `The same answer for all ${list.length}`), el('div', { className: 'answer' }, all))] : []),
      el('div', { className: 'asks' }, ...lines.slice(0, ASKED).map((l) => l.line)),
      ...(list.length > ASKED ? [el('p', { className: 'more' }, `Showing the largest ${ASKED}. The choice above answers the rest too.`)] : [])];
  };
  return [...part('in', 'Coins that arrived', 'The ledger can\'t show what you paid for coins you sent in, such as XRP from an exchange. Your answers are never sent anywhere.'),
    ...part('out', 'Coins that left', 'Moving coins to a wallet or exchange of your own isn\'t a sale. Spending them or giving them away is.')];
}

const tradesIn = (r) => r.events.some((e) => e.kind === 'bought' || e.kind === 'sold');
const scope = (r) => (tradesIn(r) ? 'these wallets and files show' : r.addresses?.length > 1 ? 'these wallets did' : 'this wallet did');
function forReturn(r, g, year) {
  const { shares, coins } = boxes(g.disposals, year), sum = (k) => shares[k] + coins[k], numbered = year === '2025/26';
  const lines = [['13.1', 'Number of disposals', sum('count').toLocaleString('en-GB')], ['13.2', 'Disposal proceeds', gbp(sum('proceeds'))], ['13.3', 'Allowable costs', gbp(sum('cost'))], ['13.4', 'Gains, before losses', gbp(sum('gains'))], ['13.5', 'Losses', gbp(sum('losses'))]];
  const figures = table([...(numbered ? [['Box']] : []), ['On the form'], ['Total', 'n']], lines.map(([box, name, v]) => [...(numbered ? [cell(box)] : []), cell(name), cell(v, 'n')]));
  figures.classList.add('fits');
  const without = sum('noCost');
  return [el('h3', {}, `For your ${year} tax return`), el('p', { className: 'more' }, 'The cryptoassets section of the capital gains pages.'),
    ...(g.open ? [el('p', { className: 'warning' }, `Not finished: ${count(g.open, 'question')} above still ${g.open === 1 ? 'needs' : 'need'} an answer${without ? `, and ${count(without, 'disposal')} ${without === 1 ? 'has' : 'have'} no cost yet` : ''}.`)]
      : without ? [el('p', { className: 'warning' }, `Not complete: ${count(without, 'disposal')} could not be worked out, so costs, gains and losses are missing ${without === 1 ? 'it' : 'them'}. The list of coins below says why.`)] : []),
    figures, el('ul', { className: 'notes' }, ...[[`This is only what ${scope(r)}. Add anything else you sold, swapped or spent that year.`], ['Everything of one kind that went on the same day counts as one disposal.'], ...(numbered ? formNotes() : [])].map((n) => el('li', {}, ...n)))];
}

const WHY = { ask: 'Needs an answer above', price: 'No price found for some of it', short: 'More was sold than the record shows being bought. Check the answers above', gap: 'The record doesn\'t add up to what the wallet holds', rules: 'New rules are due from 6 April 2027' };
function figures(r, g, year, choose) {
  const parts = [], years = [...new Set(g.disposals.map((d) => d.year))].sort().reverse(); if (!years.length) return [el('p', {}, g.open ? 'Nothing was swapped. Answer the questions above to see if anything was sold.' : 'Nothing was sold or swapped, so there is no gain or loss.')];
  parts.push(...forReturn(r, g, year));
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


const kept = { // in this browser only, and only when asked to
  all() { try { return JSON.parse(localStorage.getItem(KEPT)) ?? {}; } catch { return {}; } },
  get(address) { return this.all()[address] ?? null; },
  set(address, v) { const all = this.all(); if (v) all[address] = v; else delete all[address]; try { localStorage.setItem(KEPT, JSON.stringify(all)); return true; } catch { return false; } },
};
const waiting = (r) => (r.complete ? null : `Still reading. This wallet has a long history, and ${r.read.toLocaleString('en-GB')} transactions are done so far.`);

/** What was read from one exchange file, in words, so that it can be checked against the exchange. */
function readFrom(f) {
  const side = (list) => `${units(list.reduce((t, x) => t + x.units, 0))} XRP in ${count(list.length, 'trade')}`, bought = f.trades.filter((t) => t.units > 0), sold = f.trades.filter((t) => t.units < 0);
  const said = [bought.length ? `bought ${side(bought)}` : null, sold.length ? `sold ${side(sold)}` : null].filter(Boolean).join(', ');
  return said ? `${said[0].toUpperCase()}${said.slice(1)}, ${day(f.trades[0].day)} to ${day(f.trades.at(-1).day)}` : 'No XRP trades found';
}
const leftOut = (f) => [f.margin ? `${count(f.margin, 'margin entry', 'margin entries')}` : null, f.unsure ? `${count(f.unsure, 'row')} it couldn't read or place` : null].filter(Boolean).join(' and ');

let current = null;
/** Draws one person's record: the first wallet, then any other wallets and exchange files they add. */
function show(first) {
  const me = current = {}, answers = {}, others = [], files = [], again = []; let year = null, keep = false, busy = '', said = '', bad = false;
  const store = () => { if (keep) kept.set(first.address, { answers, wallets: [...new Set([...others.map((o) => o.address), ...again])], files: files.length > 0 }); };

  async function add(address) {
    const tell = (text, wrong = false) => { said = text; bad = wrong; sources(); };
    if (busy) return tell('Still reading the last wallet. Add this one when it\'s done.');
    if (secretLike(address)) return tell(CLEARED, true);
    if (address === first.address || others.some((o) => o.address === address)) return tell('That wallet is already here.');
    if (others.length + 1 >= WALLETS) return tell(`This page puts together up to ${WALLETS} wallets.`, true);
    busy = address; tell(`Reading ${short(address)}. Busy addresses can take up to half a minute.`);
    try {
      const r = await request('api/swaps', { address }, { waiting, say: tell, live: () => current === me });
      if (!r) return;
      if (!r.events.length) { busy = ''; return tell(`${short(address)} wasn't added. ${r.notes[0] ?? 'It has no history to read, so check the address.'}`, true); }
      others.push(r); await priceArrivals(() => tell('Looking up what some tokens were worth when they arrived.')); busy = ''; if (current !== me) return;
      again.splice(0, again.length, ...again.filter((a) => a !== address)); said = `Added ${short(address)}.`; bad = false; store(); render();
    } catch (e) { busy = ''; if (current === me) tell(trouble(e), true); }
  }
  /** A token that only arrived in one wallet has no price, until another wallet turns out to have sold it. */
  async function priceArrivals(tell) {
    const all = [first, ...others];
    for (const { address, hashes } of unpriced(all)) for (let i = 0; i < hashes.length && i < 200; i += 20) {
      const some = hashes.slice(i, i + 20); tell();
      try { fill(all, address, some, (await request('api/worth', { address, hashes: some.join(',') })).worth); } catch { return; } // they stay without a price, and say so
    }
  }
  async function addFiles(list) {
    const wrong = [];
    try {
      const { days } = await request('api/xrp-prices', {});
      for (const file of list) try { files.push({ ...readTrades(await file.text(), (d) => days[d] ?? null), file: file.name }); } catch (e) { wrong.push(`${file.name}: ${e.message}`); }
    } catch (e) { wrong.push(trouble(e)); }
    if (current !== me) return;
    said = wrong.join(' '); bad = wrong.length > 0; store(); render();
  }

  // The list of wallets and files. It has its own place, so that progress there doesn't disturb half-typed answers.
  const place = el('div', {});
  function sources() {
    const line = (what, about, gone, warn = '') => el('div', { className: 'ask' }, el('div', {}, what, el('p', {}, about), warn ? el('p', { className: 'bad' }, warn) : null), gone ? el('div', { className: 'answer end' }, gone) : null);
    const remove = (name, from, x) => { const b = el('button', { type: 'button', className: 'link', ariaLabel: `Remove ${name}` }, 'Remove'); b.addEventListener('click', () => { from.splice(from.indexOf(x), 1); said = ''; store(); render(); }); return b; };
    const address = el('input', { id: 'more-address', placeholder: 'r…', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, ariaLabel: 'Another of your wallet addresses', value: place.querySelector('#more-address')?.value ?? '' }), go = el('button', { type: 'submit', disabled: Boolean(busy) }, 'Add wallet');
    const form = el('form', { className: 'add' }, address, go); form.addEventListener('submit', (e) => { e.preventDefault(); const a = address.value.trim(); address.value = ''; if (a) add(a); });
    const file = el('input', { id: 'trades', type: 'file', accept: '.csv,.txt,text/csv', multiple: true, className: 'away' }); file.addEventListener('change', () => { if (file.files.length) addFiles([...file.files]); });
    const about = (r) => count(r.events.filter((e) => e.kind === 'swap').length, 'swap'), tick = el('input', { type: 'checkbox', checked: keep });
    tick.addEventListener('change', () => { keep = tick.checked; if (keep) { store(); if (!kept.get(first.address)) { keep = tick.checked = false; said = 'This browser won\'t let the page keep anything.'; bad = true; sources(); } } else kept.set(first.address, null); });
    place.replaceChildren(
      el('h3', {}, 'Everywhere you hold XRP and tokens'),
      el('p', { className: 'more' }, 'HMRC averages what a coin cost across everywhere you hold it. Add your other wallets and your exchange\'s trades, and moves between your wallets stop being questions.'),
      el('div', { className: 'asks' }, line(account(first.address), about(first)), ...others.map((o) => line(account(o.address), about(o), remove(o.address, others, o))),
        ...files.map((f) => line(el('b', {}, `${f.name}, ${f.file}`), `${readFrom(f)}${f.atDayPrice ? `. ${count(f.atDayPrice, 'trade')} not in pounds ${f.atDayPrice === 1 ? 'uses' : 'use'} that day's XRP price` : ''}${f.others ? `. ${count(f.others, 'entry', 'entries')} for other coins left out` : ''}`, remove(f.file, files, f), leftOut(f) ? `Left out ${leftOut(f)}, so the figures may be missing something.` : ''))),
      el('div', { className: 'adding' }, form, el('label', { className: 'button quiet', htmlFor: 'trades' }, file, 'Add exchange file')),
      el('p', { className: bad ? 'more bad' : 'more', role: 'status' }, said),
      el('details', { className: 'more' }, el('summary', {}, 'Which files work'), el('p', {}, `Kraken's trades or ledger export, and Coinbase's transaction history, both as CSV. For any other exchange, make a list in a spreadsheet with the headings ${COLUMNS} and save it as CSV. Type is buy or sell, and a fifth column called Fee is optional. Only XRP trades are read. The file is read in this page and never sent anywhere.`)),
      el('label', { className: 'keep' }, tick, ' Keep my answers and wallets in this browser for next time'));
  }

  function render() {
    const r = first.example ? first : joinReports([first, ...others], files); let g = gains(r, answers);
    const swaps = r.events.filter((e) => e.kind === 'swap').length, pools = r.events.filter((e) => e.kind === 'join' || e.kind === 'leave').length;
    const save = el('button', { type: 'button', className: 'button' }, 'Download Excel file');
    save.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([toSwapWorkbook(r, answers, zipSync)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      el('a', { href: url, download: `uk-swap-records-${(r.address ?? 'example').slice(0, 8)}-${r.at.slice(0, 10)}.xlsx` }).click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });
    const who = others.length || files.length ? `${count(others.length + 1, 'wallet')}${files.length ? ` and ${count(files.length, 'exchange file')}` : ''}` : r.address;
    const top = el('div', { className: 'top' }, el('div', {}, el('h2', {}, r.events.length ? `${count(swaps, 'swap')}${pools ? `, and ${count(pools, 'pool join or exit', 'pool joins and exits')}` : ''}` : r.notes.length ? 'Not worked out' : 'Nothing to list'), el('p', {}, r.example ?? `${who}, at ${when(r.at)} UTC`)), r.events.length ? save : null);
    const warnings = r.notes.map((n) => el('p', { className: 'warning' }, n));
    if (!r.events.length) return $('result').replaceChildren(top, ...warnings, ...(r.notes.length ? [] : [el('p', {}, 'Check the address.')]));

    const heads = el('dl', { className: 'flags' }), body = el('div', {});
    const draw = () => {
      g = gains(r, answers); store(); const years = [...new Set(g.disposals.map((d) => d.year))].sort().reverse(); if (!years.includes(year)) year = returnYear(g.disposals, r.at) ?? years[0];
      heads.replaceChildren(...years.slice(0, 3).map((y) => {
        const list = g.disposals.filter((d) => d.year === y), done = new Set(list.filter((d) => d.gain !== null).map((d) => d.coin)).size, coins = new Set(list.map((d) => d.coin)).size, gain = list.reduce((t, d) => t + (d.gain ?? 0), 0);
        return flag(y, done ? signed(gain) : 'Not yet', done === coins && !g.open ? `${gain < 0 ? 'loss' : 'gain'}, with every coin worked out` : `${done} of ${count(coins, 'coin')} worked out so far`);
      }));
      body.replaceChildren(...figures(r, g, year, (y) => { year = y; draw(); }));
    };
    draw(); if (!first.example) sources();
    const notes = [
      ['Swapping one coin for another sells the first and buys the second, as in ', out(`${HMRC}crypto22257`, 'HMRC\'s own example'), '.'],
      ['Coins sold are matched in ', out(`${HMRC}crypto22200`, 'HMRC\'s order'), ': the same day, then the next 30 days, then the average cost.'],
      [`The average is right only if ${others.length || files.length ? 'these wallets and files cover' : 'this wallet\'s record covers'} all of that coin you have held.${first.example ? '' : ' Add any other wallet or exchange above.'}`],
      ...(r.own ? [[`${count(r.own, 'transfer')} between your own wallets ${r.own === 1 ? 'is' : 'are'} left out, because nothing was sold.`]] : []),
      ['A swap is worth what its XRP was worth at Kraken\'s XRP/GBP close for the day, or its official RLUSD or USDC in pounds. A swap between two other tokens is valued through an XRP pool.'],
      ...(g.small.in + g.small.out ? [[`${count(g.small.in + g.small.out, 'small transfer')} aren't asked about, because each account's came to under £1. They count as bought or sold that day.`]] : []),
      [`Network fees, ${units(r.fees)} XRP in all, are left out.`],
      ['Rewards and some airdrops can be taxed as income as well. This doesn\'t work that out.'],
      ['It is a record to check with an accountant. It isn\'t tax advice.'],
    ];
    // The questions are the ones with no answers given, so that a line doesn't move or go while someone works down the list.
    $('result').replaceChildren(top, ...warnings, heads, ...(first.example ? [] : [place]), ...asking(r, gains(r, {}), answers, draw, add), body, el('h3', {}, 'How to read this'), el('ul', { className: 'notes' }, ...notes.map((n) => el('li', {}, ...n))));
  }

  const old = first.address && kept.get(first.address);
  if (old) { keep = true; again.push(...old.wallets); // still to be read, so not forgotten if that fails
    Object.assign(answers, old.answers); said = old.files ? 'Your saved answers are back. Exchange files aren\'t kept, so add them again.' : 'Your saved answers are back.'; }
  render();
  if (again.length) (async () => { const back = said; for (const a of [...again]) if (current === me) await add(a); if (current === me && !bad) { said = back; sources(); } })();
}

connect(() => ({ path: 'api/swaps', query: {} }), show, waiting);
$('example').addEventListener('click', async () => { show(await (await fetch('swaps-example.json')).json()); $('message').textContent = ''; $('result').hidden = false; });
