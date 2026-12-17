import { $, CLEARED, account, cell, connect, count, el, flag, keeper, request, secretLike, short, table, trouble, usd, waiting, when } from './common.js';
import { priceArrivals } from './join.js';
import { out, units } from './tax-words.js';
import { US_COLUMNS, readUsMoves } from './trades.js';
import { form8949, isLong, usDay, usGains } from './us-gains.js';
import { holdings } from './held.js';
import { stillHeld } from './held-view.js';
import { boxOf, toUsWorkbook } from './us-workbook.js';
import { zipSync } from './zip.js';

const SHOWN = 100, ASKED = 40, WALLETS = 10, IRS = 'https://www.irs.gov/', kept = keeper('us-swaps'); // in this browser only, and only when asked to
const CHOICES = {
  in: { day: 'Bought that day', earned: 'Income that day, like an airdrop or pay', paid: 'Bought earlier, or a gift to me…', back: 'Came back from my own account' },
  out: { mine: 'Still mine, in another wallet or exchange', gone: 'Sold or spent that day', got: 'Sold or spent, and I got…', gift: 'Given away' },
};
const TYPED = ['paid', 'got'], AT_VALUE = ['day', 'earned', 'gone'], ADD = 'It\'s my wallet, so read it too';
const named = (c) => (c.kind === 'shares' ? `${c.name} pool shares` : c.name);
const day = (d) => (d === 'VARIOUS' ? 'Various' : new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }));
const signed = (v) => (v > 0 ? `+${usd(v)}` : usd(v));
const worth = (v) => (v === null ? 'no price found' : `worth ${usd(v)} at the time`);
const options = (dir, keep = () => true) => [el('option', { value: '' }, 'Choose…'), ...Object.entries(CHOICES[dir]).filter(([v]) => keep(v)).map(([value, text]) => el('option', { value }, text))];

/** The choice for one answer, with boxes for an amount and a day when it needs them. */
function chooser({ key, dir, about, value, last, extra = [], answers, changed, picked = () => false }) {
  const old = answers[key] ?? {}, pick = el('select', { ariaLabel: `What ${about} was` }, ...options(dir, (v) => value !== null || !AT_VALUE.includes(v)), ...extra);
  const typed = el('input', { type: 'number', min: 0, step: '0.01', inputMode: 'decimal', placeholder: dir === 'in' ? '$ paid in total' : '$ in total', value: old.usd ?? '', ariaLabel: `Dollars in total for ${about}` });
  const on = el('input', { type: 'date', max: last, value: old.on ?? '', ariaLabel: `Day ${about} was bought` }), bought = el('label', { className: 'bought' }, 'Bought on', on), hint = el('p', {}, 'For a gift, what the giver paid and when.');
  const boxes = () => { typed.hidden = !TYPED.includes(pick.value); bought.hidden = hint.hidden = pick.value !== 'paid'; };
  const save = () => { boxes(); if (pick.value) answers[key] = { is: pick.value, ...(typed.value === '' ? {} : { usd: Number(typed.value) }), ...(on.value ? { on: on.value } : {}) }; else delete answers[key]; };
  pick.value = old.is ?? ''; boxes();
  pick.addEventListener('change', () => { if (picked(pick.value)) { pick.value = answers[key]?.is ?? ''; return; } save(); changed(); if (!typed.hidden) typed.focus(); });
  for (const box of [typed, on]) box.addEventListener('input', () => { save(); changed(); });
  return { node: el('div', { className: 'answer' }, pick, typed, bought, hint), set: (v) => { pick.value = v; save(); }, get: () => pick.value };
}

/** One account's arrivals or departures of one coin, and each of them by itself if asked for. */
function question(g, q, answers, changed, add) {
  const name = named(g.coins[q.coin]), about = `${units(q.units)} ${name} ${q.dir === 'in' ? 'from' : 'to'} ${q.who}`, linked = /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(q.who ?? '') && Boolean(add);
  const each = el('div', { className: 'each' });
  const split = () => each.replaceChildren(...(answers[q.key]?.is !== 'each' ? [] : q.items.map((i) => el('div', { className: 'ask' }, el('div', {}, `${units(i.units)} ${name}`, el('p', {}, `${day(i.day)}, ${worth(i.usd)}`)),
    chooser({ key: i.key, dir: q.dir, about: `${units(i.units)} ${name} on ${day(i.day)}`, value: i.usd, last: i.day, answers, changed }).node))));
  const more = () => { split(); changed(); };
  const extra = [q.times > 1 && q.times <= ASKED ? el('option', { value: 'each' }, 'Answer each one separately') : null, linked ? el('option', { value: 'add' }, ADD) : null].filter(Boolean);
  const main = chooser({ key: q.key, dir: q.dir, about, value: q.usd, last: q.first, extra, answers, changed: more, picked: (v) => { if (v !== 'add') return false; add(q.who); return true; } }); split();
  const line = el('div', { className: 'ask' }, el('div', {}, el('b', {}, `${units(q.units)} ${name}`), q.dir === 'in' ? ' from ' : ' to ', linked ? account(q.who) : q.who ?? 'an unknown account',
    el('p', {}, `${count(q.times, 'time')}, ${q.first === q.last ? day(q.first) : `${day(q.first)} to ${day(q.last)}`}, ${worth(q.usd)}`)), main.node, each);
  return { line, get: main.get, set: (v) => { if (v === '' || q.usd !== null || !AT_VALUE.includes(v)) { main.set(v); split(); } } };
}

function asking(g, answers, changed, add) {
  const part = (dir, title, why) => {
    const list = g.questions.filter((q) => q.dir === dir);
    if (!list.length) return [];
    const lines = list.map((q) => question(g, q, answers, changed, add)), all = el('select', { id: `all-${dir}` }, ...options(dir, (v) => !TYPED.includes(v)));
    all.addEventListener('change', () => { if (!all.value) return; for (const l of lines) if (![...TYPED, 'each'].includes(l.get())) l.set(all.value); changed(); });
    return [el('h3', {}, title), el('p', { className: 'more' }, why),
      ...(list.length > 1 ? [el('div', { className: 'ask all' }, el('label', { htmlFor: `all-${dir}` }, `The same answer for all ${list.length}`), el('div', { className: 'answer' }, all))] : []),
      el('div', { className: 'asks' }, ...lines.slice(0, ASKED).map((l) => l.line)),
      ...(list.length > ASKED ? [el('p', { className: 'more' }, `Showing the largest ${ASKED}. The choice above answers the rest too.`)] : [])];
  };
  return [...part('in', 'Coins that arrived', 'The ledger can\'t show what you paid for coins you sent in, or when you bought them. Both matter: coins held more than a year are usually taxed at lower rates. Your answers are never sent anywhere.'),
    ...part('out', 'Coins that left', 'Moving coins to a wallet or exchange of your own isn\'t a sale. Spending them is.')];
}

function forReturn(g, year, at) {
  const t = form8949(g.sales, year), box = boxOf(year), sale = (n) => count(n, 'line'), income = g.income.filter((i) => i.year === year), earned = income.reduce((a, i) => a + (i.usd ?? 0), 0);
  const row = (name, part, line, p) => [cell(name), cell(signed(p.gain), 'n'), cell(usd(p.proceeds), 'n'), cell(usd(p.basis), 'n'), cell(part), cell(line), cell(p.count.toLocaleString('en-US'), 'n')];
  return [el('h3', {}, `For your ${year} tax return`), el('p', { className: 'more' }, 'Form 8949, for sales no broker reported to you. The Excel file lists every line in the form\'s own columns, to attach or copy.'),
    ...(g.open ? [el('p', { className: 'warning' }, `Not finished: ${count(g.open, 'question')} above still ${g.open === 1 ? 'needs' : 'need'} an answer${t.missing ? `, and ${count(t.missing, 'sale')} ${t.missing === 1 ? 'isn\'t' : 'aren\'t'} worked out yet` : ''}.`)]
      : t.missing ? [el('p', { className: 'warning' }, `Not complete: ${count(t.missing, 'sale')} could not be worked out and ${t.missing === 1 ? 'is' : 'are'} missing here. The list of coins below says why.`)] : []),
    table([['Held'], ['Gain or loss', 'n'], ['Proceeds', 'n'], ['Cost', 'n'], ['Form 8949'], ['Schedule D'], ['Lines', 'n']], [row('A year or less', `Part I, box ${box.short}`, 'Line 3', t.short), row('More than a year', `Part II, box ${box.long}`, 'Line 10', t.long)]),
    el('ul', { className: 'notes' }, ...[
      ...(year === usDay(at).slice(0, 4) ? [[`${year} isn't over, so these figures can still change.`]] : []),
      ...(earned ? [[`${usd(earned)} of income from ${sale(income.length).replace('line', 'arrival')} goes on your return as well, apart from Form 8949.`]] : []),
      [`This is only what ${g.wallets > 1 ? 'these wallets' : 'this wallet'} did. Add anything you sold, swapped or spent elsewhere.`],
      ['Swapping tokens also means answering Yes to ', out(`${IRS}filing/digital-assets`, 'the digital asset question'), ' on your return.'],
    ].map((n) => el('li', {}, ...n)))];
}

const WHY = { ask: 'Needs an answer above', price: 'No price found for some of it', short: 'More was sold than the record shows it held. Check the answers above', gap: 'The record doesn\'t add up to what the wallet holds' };
function figures(g, year, at, choose, example) {
  const years = [...new Set(g.sales.map((s) => s.year))].sort().reverse(); if (!years.length) return [el('p', {}, g.open ? 'Nothing was swapped. Answer the questions above to see if anything was sold.' : 'Nothing was sold or swapped, so there is no gain or loss.')];
  const parts = []; if (years.length > 1) parts.push(el('h3', {}, 'Tax year'), el('div', { className: 'choices', role: 'group', ariaLabel: 'Tax year' }, ...years.map((y) => { const b = el('button', { type: 'button', ariaPressed: String(y === year) }, y); b.addEventListener('click', () => choose(y)); return b; })));
  parts.push(...forReturn(g, year, at), el('h3', {}, 'By coin'));
  const all = g.sales.filter((s) => s.year === year), sum = (list, k, only = () => true) => (list.some((s) => s[k] === null) ? null : list.filter(only).reduce((a, s) => a + s[k], 0));
  const coins = g.coins.map((c, i) => ({ c, list: all.filter((s) => s.coin === i) })).filter((x) => x.list.length).map(({ c, list }) => ({ c, proceeds: sum(list, 'proceeds'), basis: sum(list, 'basis'), gain: sum(list, 'gain'), short: sum(list, 'gain', (s) => !s.long), long: sum(list, 'gain', (s) => s.long) })).sort((a, b) => Math.abs(b.gain ?? Infinity) - Math.abs(a.gain ?? Infinity));
  parts.push(table([['Coin'], ['Gain or loss', 'n'], ['Short-term', 'n'], ['Long-term', 'n'], ['Proceeds', 'n'], ['Cost', 'n']], coins.slice(0, SHOWN).map((x) => [cell(x.c.issuer && !example ? out(`https://livenet.xrpl.org/accounts/${x.c.issuer}`, named(x.c), x.c.issuer) : named(x.c)),
    ...(x.gain === null ? [cell(WHY[x.c.status], 'n why'), cell(''), cell('')] : [cell(signed(x.gain), 'n'), cell(signed(x.short), 'n'), cell(signed(x.long), 'n')]), cell(usd(x.proceeds), 'n'), cell(x.basis === null ? '' : usd(x.basis), 'n')])));
  parts.push(el('h3', {}, `Every sale in ${year}`), table([['Sold'], ['What was sold'], ['Gain or loss', 'n'], ['Held'], ['Acquired'], ['Proceeds', 'n'], ['Cost', 'n'], ['Amount', 'n']],
    all.slice(0, SHOWN).map((s) => [cell(day(s.day)), cell(named(s)), cell(s.gain === null ? 'Not yet' : signed(s.gain), 'n'), cell(s.long === null ? '' : s.long ? 'Over a year' : 'A year or less'), cell(s.acquired ? day(s.acquired) : ''), cell(usd(s.proceeds), 'n'), cell(s.basis === null ? '' : usd(s.basis), 'n'), cell(units(s.units), 'n')])));
  if (all.length > SHOWN) parts.push(el('p', { className: 'more' }, `Showing the latest ${SHOWN} of ${all.length.toLocaleString('en-US')}. The Excel file has them all.`));
  return parts;
}

/** What was read from one exchange file, in words, so that it can be checked against the exchange. */
function fromFile(s, f) {
  const total = (kind) => units(f.rows.filter((r) => r.kind === kind).reduce((t, r) => t + r.units, 0)), parts = [
    s.bought ? `bought ${total('buy')} XRP in ${count(s.bought, 'purchase')}` : null, s.sold ? `sold ${total('sell')} XRP in ${count(s.sold, 'sale')}` : null,
    s.out ? `${count(s.out, 'withdrawal')}, ${s.traced === s.out ? (s.out === 1 ? 'found' : 'all found') : s.traced ? `${s.traced} found` : 'none found'} in your wallets` : null, s.in ? `${count(s.in, 'deposit')}, ${s.back} from your wallets` : null].filter(Boolean).join(', ');
  return parts ? `${parts[0].toUpperCase()}${parts.slice(1)}, ${day(usDay(f.rows[0].at))} to ${day(usDay(f.rows.at(-1).at))}` : 'No XRP found';
}
function fileWarning(s, f) {
  return [s.early ? `${count(s.early, 'withdrawal')} took XRP bought before this file begins, so ${s.early === 1 ? 'it is' : 'they are'} asked about below.` : null,
    f.atDayPrice ? `${count(f.atDayPrice, 'trade')} not in dollars ${f.atDayPrice === 1 ? 'uses' : 'use'} that day's XRP price.` : null,
    f.margin || f.unsure ? `Left out ${[f.margin ? count(f.margin, 'margin entry', 'margin entries') : null, f.unsure ? `${count(f.unsure, 'row')} it couldn't read` : null].filter(Boolean).join(' and ')}.` : null].filter(Boolean).join(' ');
}

let current = null;
/** Draws one person's record: the first wallet, then any others they add. */
function show(first) {
  const me = current = {}, answers = {}, others = [], files = [], again = [], now = new Map(); let year = null, keep = false, busy = '', said = '', bad = false, redraw = () => {};
  // What each wallet holds today, at today's prices. The rest of the page doesn't wait for it.
  const look = (r) => request('api/held', { address: r.address }, { live: () => current === me }).then((b) => { if (b) { now.set(r.address, b); redraw(); } }, () => {});
  if (first.now) now.set(first.address, { at: first.at, coins: first.now }); else if (first.address) look(first);
  const store = () => { if (keep) kept.set(first.address, { answers, wallets: [...new Set([...others.map((o) => o.address), ...again])] }); };

  async function add(address) {
    const tell = (text, wrong = false) => { said = text; bad = wrong; sources(); };
    if (busy) return tell('Still reading the last wallet. Add this one when it\'s done.');
    if (secretLike(address)) return tell(CLEARED, true);
    if (address === first.address || others.some((o) => o.address === address)) return tell('That wallet is already here.');
    if (others.length + 1 >= WALLETS) return tell(`This page puts together up to ${WALLETS} wallets.`, true);
    busy = address; tell(`Reading ${short(address)}. Busy addresses can take up to half a minute.`);
    try {
      const r = await request('api/swaps', { address, money: 'usd' }, { waiting, say: tell, live: () => current === me });
      if (!r) return;
      if (!r.events.length) { busy = ''; return tell(`${short(address)} wasn't added. ${r.notes[0] ?? 'It has no history to read, so check the address.'}`, true); }
      others.push(r); look(r); await priceArrivals([first, ...others], (q) => request('api/worth', { ...q, money: 'usd' }), () => tell('Looking up what some tokens were worth when they arrived.')); busy = ''; if (current !== me) return;
      again.splice(0, again.length, ...again.filter((a) => a !== address)); said = `Added ${short(address)}.`; bad = false; store(); render();
    } catch (e) { busy = ''; if (current === me) tell(trouble(e), true); }
  }

  async function addFiles(list) {
    const wrong = [];
    try {
      const { days } = await request('api/xrp-prices', { money: 'usd' });
      for (const file of list) try { files.push({ ...readUsMoves(await file.text(), (d) => days[d] ?? null), file: file.name }); } catch (e) { wrong.push(`${file.name}: ${e.message}`); }
    } catch (e) { wrong.push(trouble(e)); }
    if (current !== me) return;
    said = wrong.join(' '); bad = wrong.length > 0; render();
  }

  // The list of wallets and files. It has its own place, so that progress there doesn't disturb half-typed answers.
  const place = el('div', {});
  function sources() {
    const summary = usGains([first, ...others], answers, files).files;
    const about = (r) => count(r.events.filter((e) => e.kind === 'swap').length, 'swap');
    const line = (r, gone) => el('div', { className: 'ask' }, el('div', {}, account(r.address), el('p', {}, about(r))), gone ? el('div', { className: 'answer end' }, gone) : null);
    const remove = (o) => { const b = el('button', { type: 'button', className: 'link', ariaLabel: `Remove ${o.address}` }, 'Remove'); b.addEventListener('click', () => { others.splice(others.indexOf(o), 1); said = ''; store(); render(); }); return b; };
    const address = el('input', { id: 'more-address', placeholder: 'r…', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, ariaLabel: 'Another of your wallet addresses', value: place.querySelector('#more-address')?.value ?? '' });
    const form = el('form', { className: 'add' }, address, el('button', { type: 'submit', disabled: Boolean(busy) }, 'Add wallet')); form.addEventListener('submit', (e) => { e.preventDefault(); const a = address.value.trim(); address.value = ''; if (a) add(a); });
    const file = el('input', { id: 'trades', type: 'file', accept: '.csv,.txt,text/csv', multiple: true, className: 'away' }); file.addEventListener('change', () => { if (file.files.length) addFiles([...file.files]); });
    const drop = (f) => { const b = el('button', { type: 'button', className: 'link', ariaLabel: `Remove ${f.file}` }, 'Remove'); b.addEventListener('click', () => { files.splice(files.indexOf(f), 1); said = ''; render(); }); return b; };
    const fileLine = (f, s) => el('div', { className: 'ask' }, el('div', {}, el('b', {}, `${f.name}, ${f.file}`), el('p', {}, fromFile(s, f)), ...(fileWarning(s, f) ? [el('p', { className: 'bad' }, fileWarning(s, f))] : [])), el('div', { className: 'answer end' }, drop(f)));
    const tick = el('input', { type: 'checkbox', checked: keep });
    tick.addEventListener('change', () => { keep = tick.checked; if (keep) { store(); if (!kept.get(first.address)) { keep = tick.checked = false; said = 'This browser won\'t let the page keep anything.'; bad = true; sources(); } } else kept.set(first.address, null); });
    place.replaceChildren(el('h3', {}, 'Your wallets and exchanges'), el('p', { className: 'more' }, 'Coins you move between your own wallets keep their cost and date, and so does XRP you withdraw from an exchange. Add your other wallets and your exchange\'s file, and the page follows the coins, with nothing to answer.'),
      el('div', { className: 'asks' }, line(first), ...others.map((o) => line(o, remove(o))), ...files.map((f, k) => fileLine(f, summary[k]))), el('div', { className: 'adding' }, form, el('label', { className: 'button quiet', htmlFor: 'trades' }, file, 'Add exchange file')),
      el('p', { className: bad ? 'more bad' : 'more', role: 'status' }, said),
      el('details', { className: 'more' }, el('summary', {}, 'Which files work'), el('p', {}, `Kraken's ledger export and Coinbase's transaction history, both as CSV. Kraken's trades export works too, but it has no withdrawals, so the ledger is better. For any other exchange, make a list in a spreadsheet with the headings ${US_COLUMNS} and save it as CSV. Type is buy, sell, withdrawal or deposit, and dates are month/day/year. A column called Fee is optional: for a purchase or sale it is dollars, and for a withdrawal it is the XRP the exchange kept. Only XRP is read. The file is read in this page and never sent anywhere, and it isn't kept, so add it again next time.`)),
      el('label', { className: 'keep' }, tick, ' Keep my answers and wallets in this browser for next time'));
  }

  function render() {
    const reports = [first, ...others], read = () => ({ ...usGains(reports, answers, files), wallets: reports.length }); let g = read();
    const hashes = (...kinds) => new Set(reports.flatMap((r) => r.events.filter((e) => kinds.includes(e.kind)).map((e) => e.hash))).size, swaps = hashes('swap'), pools = hashes('join', 'leave'), notes = [...new Set(reports.flatMap((r) => r.notes))];
    const save = el('button', { type: 'button', className: 'button' }, 'Download Excel file');
    save.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([toUsWorkbook(reports, answers, zipSync, files)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      el('a', { href: url, download: `us-swap-records-${(first.address ?? 'example').slice(0, 8)}-${first.at.slice(0, 10)}.xlsx` }).click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });
    const any = reports.some((r) => r.events.length), title = any ? `${count(swaps, 'swap')}${pools ? `, and ${count(pools, 'pool join or exit', 'pool joins and exits')}` : ''}` : notes.length ? 'Not worked out' : 'Nothing to list';
    const top = el('div', { className: 'top' }, el('div', {}, el('h2', {}, title), el('p', {}, first.example ?? `${others.length ? count(reports.length, 'wallet') : first.address}, at ${when(first.at)} UTC`)), any ? save : null), warnings = notes.map((n) => el('p', { className: 'warning' }, n));
    if (!any) return $('result').replaceChildren(top, ...warnings, ...(notes.length ? [] : [el('p', {}, 'Check the address.')]));

    const heads = el('dl', { className: 'flags' }), body = el('div', {}), still = el('div', {});
    const draw = () => {
      g = read(); store(); const years = [...new Set(g.sales.map((s) => s.year))].sort().reverse(); if (!years.includes(year)) year = years[0];
      heads.replaceChildren(...years.slice(0, 3).map((y) => {
        const list = g.sales.filter((s) => s.year === y), t = form8949(list, y), done = new Set(list.filter((s) => s.gain !== null).map((s) => s.coin)).size, coins = new Set(list.map((s) => s.coin)).size, gain = t.short.gain + t.long.gain;
        return flag(y, done ? signed(gain) : 'Not yet', done === coins && !g.open ? `${signed(t.short.gain)} short-term, ${signed(t.long.gain)} long-term` : `${done} of ${count(coins, 'coin')} worked out so far`);
      }));
      body.replaceChildren(...figures(g, year, first.at, (y) => { year = y; draw(); }, first.example));
      holding();
    };
    const holding = () => {
      const today = reports.map((r) => now.get(r.address)).filter(Boolean);
      still.replaceChildren(...(today.length ? stillHeld(holdings(g, today, { today: usDay(today[0].at), long: isLong }), { money: usd, signed, long: true, name: (r) => (r.issuer && !first.example ? out(`https://livenet.xrpl.org/accounts/${r.issuer}`, named(r), r.issuer) : named(r)), notes: [
        ['Today\'s prices: XRP at Kraken\'s latest XRP/USD price, RLUSD and USDC at $1, other tokens through their XRP pool now, and pool shares at their part of what the pool holds. Prices move, so this is only a guide.'],
        ['Coins held more than a year on the day they are sold are long-term. This uses the same first-acquired order as the sales above, and only coins in these wallets.'],
        ...(today.length < reports.length ? [[`Still reading what ${count(reports.length - today.length, 'wallet')} ${reports.length - today.length === 1 ? 'holds' : 'hold'} today.`]] : []),
      ] }) : []));
    };
    redraw = holding; draw(); if (!first.example) sources();
    const how = [
      ['Swapping one coin for another sells the first and buys the second, as the ', out(`${IRS}individuals/international-taxpayers/frequently-asked-questions-on-digital-asset-transactions`, 'IRS explains'), '.'],
      ['Each sale uses the coins acquired first in that wallet. That is ', out(`${IRS}irb/2024-31_IRB`, 'the rule since 2025'), ' unless your own records named other coins before the sale.'],
      ['Joining or leaving a pool is treated as a swap for the pool\'s shares. The IRS hasn\'t said how pools are taxed, so ask a tax professional about those.'],
      ['Before 2025 many people counted all their wallets together. If you did, what each wallet held on January 1, 2025 may need ', out(`${IRS}pub/irs-drop/rp-24-28.pdf`, 'a different split'), '.'],
      ['A swap is worth its official RLUSD or USDC at $1 each, or what its XRP was worth at Kraken\'s XRP/USD close for the day. A swap between two other tokens is valued through an XRP pool. Prices before March 2024 are Bitstamp\'s, and go back to January 1, 2017.'],
      ...(g.small.in + g.small.out ? [[`${count(g.small.in + g.small.out, 'small transfer')} aren't asked about, because each account's came to under $1. They count as bought or sold that day.`]] : []),
      ['Days are New York days. ', `Network fees, ${units(reports.reduce((t, r) => t + r.fees, 0))} XRP in all, are left out.`],
      ['Sales on an exchange aren\'t here. From 2025, US exchanges report those to you on Form 1099-DA. XRP withdrawn from an exchange whose file you added keeps what it cost there, earliest bought first, and the XRP it kept as a fee counts as sold.'],
      ['Tokenized stocks can fall under the wash sale rule, which this doesn\'t check. State tax isn\'t covered either.'],
      ['It is a record to check with a tax professional. It isn\'t tax advice.'],
    ];
    // The questions are the ones with no answers given, so that a line doesn't move or go while someone works down the list.
    $('result').replaceChildren(top, ...warnings, heads, ...(first.example ? [] : [place]), ...asking(usGains(reports, {}, files), answers, draw, first.example ? null : add), body, still, el('h3', {}, 'How to read this'), el('ul', { className: 'notes' }, ...how.map((n) => el('li', {}, ...n))));
  }

  const old = first.address && kept.get(first.address);
  if (old) { keep = true; again.push(...old.wallets); Object.assign(answers, old.answers); said = 'Your saved answers are back.'; } // wallets are still to be read, so not forgotten if that fails
  render();
  if (again.length) (async () => { const back = said; for (const a of [...again]) if (current === me) await add(a); if (current === me && !bad) { said = back; sources(); } })();
}

connect(() => ({ path: 'api/swaps', query: { money: 'usd' } }), show, waiting);
$('example').addEventListener('click', async () => { show(await (await fetch('us-example.json')).json()); $('message').textContent = ''; $('result').hidden = false; });
