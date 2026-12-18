import { $, CLEARED, account, cell, connect, count, el, flag, keeper, request, secretLike, short, table, trouble, waiting, when } from './common.js';
import { rateOn } from './ca-gains.js';
import { deDay, deGains, deIncome, deReturn, deTax } from './de-gains.js';
import { freeFrom, lawLine, toDeWorkbook } from './de-workbook.js';
import { holdings } from './held.js';
import { stillHeld } from './held-view.js';
import { priceArrivals } from './join.js';
import { out, units } from './tax-words.js';
import { EU_COLUMNS, readUsMoves } from './trades.js';
import { zipSync } from './zip.js';

const SHOWN = 100, ASKED = 40, WALLETS = 10, kept = keeper('de-swaps'); // in this browser only, and only when asked to
// The income tax law as the Federal Ministry of Justice publishes it, and the Federal Ministry of Finance's letter of 6 March 2025 on crypto-assets.
const S22 = 'https://www.gesetze-im-internet.de/estg/__22.html', S23 = 'https://www.gesetze-im-internet.de/estg/__23.html';
const BMF = 'https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Einkommensteuer/2025-03-06-einzelfragen-kryptowerte.html';
const usd = (v) => {
  if (v === null) return 'No price';
  const n = Number(v);
  return n !== 0 && Math.abs(n) < 0.01 ? `€${n.toLocaleString('en-IE', { maximumSignificantDigits: 2 })}` : n.toLocaleString('en-IE', { style: 'currency', currency: 'EUR' });
};
// The ECB's reference rates, read once: US dollars for one euro. Everything in dollars from the ledger is turned into euro with them, in this page.
let rates = null; const ready = request('api/eur-rates', {}).then((b) => { rates = b.days; return rates; });
const gains = (reports, answers, files) => deGains(reports, answers, files, rates);
const GIVEN = { crypto: 'Another crypto-asset', money: 'Money, on an exchange', gift: 'Given away, not a sale', other: 'Sold or spent, as you said' };
const CHOICES = {
  in: { day: 'Bought that day', earned: 'Income that day, like an airdrop or pay', paid: 'Bought earlier, or a gift to me…', back: 'Came back from my own account' },
  out: { mine: 'Still mine, in another wallet or exchange', gone: 'Sold or spent that day', got: 'Sold or spent, and I got…', gift: 'Given away, which isn\'t a sale' },
};
const TYPED = ['paid', 'got'], AT_VALUE = ['day', 'earned', 'gone'], ADD = 'It\'s my wallet, so read it too';
const named = (c) => (c.kind === 'shares' ? `${c.name} pool shares` : c.name);
const day = (d) => (d === 'VARIOUS' ? 'Various' : new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }));
const signed = (v) => (v > 0 ? `+${usd(v)}` : usd(v));
const worth = (v) => (v === null ? 'no price found' : `worth ${usd(v)} at the time`);
const options = (dir, keep = () => true) => [el('option', { value: '' }, 'Choose…'), ...Object.entries(CHOICES[dir]).filter(([v]) => keep(v)).map(([value, text]) => el('option', { value }, text))];

/** The choice for one answer, with boxes for an amount and a day when it needs them. */
function chooser({ key, dir, about, value, last, extra = [], answers, changed, picked = () => false }) {
  const old = answers[key] ?? {}, pick = el('select', { ariaLabel: `What ${about} was` }, ...options(dir, (v) => value !== null || !AT_VALUE.includes(v)), ...extra);
  const typed = el('input', { type: 'number', min: 0, step: '0.01', inputMode: 'decimal', placeholder: dir === 'in' ? '€ paid in total' : '€ in total', value: old.usd ?? '', ariaLabel: `Euro in total for ${about}` });
  const on = el('input', { type: 'date', max: last, value: old.on ?? '', ariaLabel: `Day ${about} was bought` }), bought = el('label', { className: 'bought' }, 'Bought on', on), hint = el('p', {}, 'For a gift, the day the person who gave it bought it, and what it cost them, since you take over both.');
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
  return [...part('in', 'Coins that arrived', 'The ledger can\'t show what you paid for coins you sent in, or when you bought them. Both matter: coins held for more than a year are sold tax free, and the coins you got first count as sold first. Your answers are never sent anywhere.'),
    ...part('out', 'Coins that left', 'Moving coins to a wallet or exchange of your own isn\'t a sale. Spending them or giving them away is.')];
}

const acq = (p) => (p.from === p.to ? day(p.from) : `${day(p.from)} to ${day(p.to)}`);
const STATUS = { under: 'Tax free, under the limit', over: 'Taxed in full', loss: 'A loss, to carry', none: 'No gain' };
function forReturn(g, year, at) {
  const t = deTax(g.sales, year), v = deReturn(g.sales, year), inc = deIncome(g.income, year), row = (name, value) => [cell(name), cell(value, 'n')], limit = usd(t.limit).replace(/\.00$/, '');
  return [el('h3', {}, `For ${year}`), el('p', { className: 'more' }, `${lawLine(year)} The Excel file has that statement, with every sale, to send with your return and keep with your records.`),
    ...(g.open ? [el('p', { className: 'warning' }, `Not finished: ${count(g.open, 'question')} above still ${g.open === 1 ? 'needs' : 'need'} an answer${t.missing ? `, and ${count(t.missing, 'sale')} ${t.missing === 1 ? 'isn\'t' : 'aren\'t'} worked out yet` : ''}.`)]
      : t.missing ? [el('p', { className: 'warning' }, `Not complete: ${count(t.missing, 'sale')} could not be worked out and ${t.missing === 1 ? 'is' : 'are'} missing here. The list of coins below says why.`)] : []),
    table([['What'], ['Amount', 'n']], [row('Sales of coins held for a year or less', t.rows.toLocaleString('en-IE')), row('Sold for', usd(t.proceeds)), row('Cost', usd(t.cost)),
      row('Gains', usd(t.gains)), row('Losses', usd(t.losses)), row('Gains and losses set against each other', usd(t.net)), row(`Tax free if under ${limit}`, STATUS[t.status]),
      row('Taxable, at your own rate', usd(t.taxable)), ...(t.loss ? [row('Loss to carry back or forward', usd(t.loss))] : []),
      ...(t.free.count ? [row(`Held for more than a year, so not taxed: ${count(t.free.count, 'sale')}, gain or loss`, signed(t.free.gain))] : []), ...(inc.count ? [row('Staking rewards and other income', usd(inc.total))] : [])]),
    el('h3', {}, 'For Anlage SO'), el('p', { className: 'more' }, 'The separate statement lists each sale of coins held for a year or less, with the day they were bought, the day they were sold, what they were sold for and what they cost.'),
    table([['No.', 'n'], ['Crypto-asset'], ['Bought'], ['Sold'], ['Sold for', 'n'], ['Cost', 'n'], ['Gain or loss', 'n']],
      v.rows.slice(0, SHOWN).map((x) => [cell(String(x.no), 'n'), cell(named(x)), cell(acq(x)), cell(day(x.day)), cell(usd(x.proceeds), 'n'), cell(usd(x.cost), 'n'), cell(signed(x.gain), 'n')])),
    ...(v.rows.length > SHOWN ? [el('p', { className: 'more' }, `Showing the first ${SHOWN} of ${v.rows.length.toLocaleString('en-IE')} rows. The Excel file has them all.`)] : []),
    el('ul', { className: 'notes' }, ...[
      ...(t.status === 'under' ? [[`The total is under ${limit}, so it is tax free, as long as your other private sales in ${year}, of anything, don't take it to ${limit} or more. Married couples each have their own limit.`]] : []),
      ...(t.status === 'over' ? [[`The total is ${limit} or more, so all of it is taxed, not just what is over the limit, at your own income tax rate.`]] : []),
      ...(t.loss ? [[`A loss on private sales can't be set against your other income. It is carried back to the year before, unless you ask in Anlage SO for it not to be, and then forward to later years' private sales.`]] : []),
      ...(t.free.count ? [[`${count(t.free.count, 'sale')} of coins held for more than a year ${t.free.count === 1 ? 'isn\'t' : 'aren\'t'} taxed, and ${t.free.count === 1 ? 'isn\'t' : 'aren\'t'} in the statement.`]] : []),
      ...(t.gifts ? [[`${count(t.gifts, 'gift')} you made ${t.gifts === 1 ? 'isn\'t a sale' : 'aren\'t sales'}, so ${t.gifts === 1 ? 'it is' : 'they are'} left out. Whoever received ${t.gifts === 1 ? 'it' : 'them'} takes over the day you bought ${t.gifts === 1 ? 'it' : 'them'}. Gift tax has its own rules.`]] : []),
      ...(year === deDay(at).slice(0, 4) ? [[`${year} isn't over, so these figures can still change.`]] : []),
      ['A sale that took coins held for more than a year and coins held for less is split between them, by how many coins came from each.'],
      ...(inc.count ? [[`Staking rewards and other income you answered, ${usd(inc.total)} in ${year}, are other income (§ 22 Nr. 3 EStG), ${inc.free ? 'tax free, being under €256 for the year, unless other such income of yours takes it over' : 'all taxed, being €256 or more for the year'}. They go in lines 14 and 15 of Anlage SO.`]] : []),
      [`This is only what ${g.wallets > 1 ? 'these wallets' : 'this wallet'}${g.exchanges ? ' and your exchange files' : ''} did. Add anything you sold, swapped or spent elsewhere.`],
    ].map((n) => el('li', {}, ...n)))];
}

const WHY = { ask: 'Needs an answer above', price: 'No price found for some of it', short: 'More was sold than the record shows it held. Check the answers above', gap: 'The record doesn\'t add up to what the wallet holds' };
function figures(g, year, at, choose, example) {
  const years = [...new Set(g.sales.map((s) => s.year))].sort().reverse(); if (!years.length) return [el('p', {}, g.open ? 'Nothing was swapped. Answer the questions above to see if anything was sold.' : 'Nothing was sold or swapped, so there are no gains.')];
  const parts = []; if (years.length > 1) parts.push(el('h3', {}, 'Year'), el('div', { className: 'choices', role: 'group', ariaLabel: 'Year' }, ...years.map((y) => { const b = el('button', { type: 'button', ariaPressed: String(y === year) }, y); b.addEventListener('click', () => choose(y)); return b; })));
  parts.push(...forReturn(g, year, at), el('h3', {}, 'By coin'));
  const all = g.sales.filter((s) => s.year === year), sum = (list, f) => (list.some((s) => s.gain === null) ? null : list.reduce((a, s) => a + f(s), 0));
  const coins = g.coins.map((c, i) => ({ c, list: all.filter((s) => s.coin === i) })).filter((x) => x.list.length).map(({ c, list }) => ({ c, taxed: sum(list, (s) => s.taxable?.gain ?? 0), free: sum(list, (s) => s.free?.gain ?? 0), proceeds: list.reduce((a, s) => (a === null || s.proceeds === null ? null : a + s.proceeds), 0), cost: sum(list, (s) => s.cost) }))
    .sort((a, b) => Math.abs(b.taxed ?? Infinity) - Math.abs(a.taxed ?? Infinity));
  parts.push(table([['Coin'], ['Taxed gain or loss', 'n'], ['Held over a year, not taxed', 'n'], ['Sold for', 'n'], ['Cost', 'n'], ['Held now', 'n']], coins.slice(0, SHOWN).map((x) => [cell(x.c.issuer && !example ? out(`https://livenet.xrpl.org/accounts/${x.c.issuer}`, named(x.c), x.c.issuer) : named(x.c)),
    x.taxed === null ? cell(WHY[x.c.status], 'n why') : cell(signed(x.taxed), 'n'), cell(x.free === null ? '' : signed(x.free), 'n'), cell(usd(x.proceeds), 'n'), cell(x.cost === null ? '' : usd(x.cost), 'n'), cell(units(x.c.left), 'n')])));
  parts.push(el('h3', {}, `Every sale in ${year}`), table([['Date'], ['What'], ['Taxed', 'n'], ['Not taxed', 'n'], ['Given for'], ['Bought'], ['Sold for', 'n'], ['Cost', 'n'], ['Amount', 'n']],
    all.slice(0, SHOWN).map((s) => [cell(day(s.day)), cell(`${named(s)}${s.gift ? ', given away' : s.fee ? `, ${s.fee} fee` : s.place ? `, on ${s.place}` : ''}`), cell(s.gain === null ? 'Not yet' : s.taxable ? signed(s.taxable.gain) : '', 'n'), cell(s.free ? signed(s.free.gain) : '', 'n'),
      cell(GIVEN[s.for]), cell(s.acquired ? day(s.acquired) : ''), cell(usd(s.proceeds), 'n'), cell(s.cost === null ? '' : usd(s.cost), 'n'), cell(units(s.units), 'n')])));
  if (all.length > SHOWN) parts.push(el('p', { className: 'more' }, `Showing the latest ${SHOWN} of ${all.length.toLocaleString('en-IE')}. The Excel file has them all.`));
  return parts;
}

/** When the coins still held become tax free: how many already are, and when the rest will be, by coin. */
function taxFree(g, today, example) {
  const coins = g.coins.filter((c) => c.held?.length).map((c) => {
    const free = c.held.filter((l) => freeFrom(l.day) <= today), later = c.held.filter((l) => freeFrom(l.day) > today), next = later.length ? freeFrom(later[0].day) : null;
    return { c, free: free.reduce((t, l) => t + l.units, 0), later: later.reduce((t, l) => t + l.units, 0), next, then: later.filter((l) => freeFrom(l.day) === next).reduce((t, l) => t + l.units, 0) };
  }).filter((x) => x.free + x.later > 0).sort((a, b) => (a.next ?? '9') < (b.next ?? '9') ? -1 : 1);
  if (!coins.length) return [];
  return [el('h3', {}, 'When what you hold is tax free'), el('p', { className: 'more' }, 'Coins held for more than a year can be sold or swapped tax free. A swap starts the year again for the coins you get.'),
    table([['Coin'], ['Tax free now', 'n'], ['Not yet', 'n'], ['Next tax free', 'n'], ['On'], ['Last tax free on']], coins.slice(0, SHOWN).map((x) => [cell(x.c.issuer && !example ? out(`https://livenet.xrpl.org/accounts/${x.c.issuer}`, named(x.c), x.c.issuer) : named(x.c)),
      cell(units(x.free), 'n'), cell(units(x.later), 'n'), cell(x.next ? units(x.then) : '', 'n'), cell(x.next ? day(x.next) : ''), cell(x.later ? day(freeFrom(x.c.held.at(-1).day)) : '')])),
    el('ul', { className: 'notes' }, el('li', {}, 'In each wallet the coins it got first are sold first, so selling some of a coin takes the oldest first: those tax free before the rest. Coins you moved between your own wallets keep the day you bought them.'))];
}

/** What was read from one exchange file, in words, so that it can be checked against the exchange. */
function fromFile(s, f) {
  const total = (kind) => units(f.rows.filter((r) => r.kind === kind).reduce((t, r) => t + r.units, 0)), parts = [
    s.bought ? `bought ${total('buy')} XRP in ${count(s.bought, 'purchase')}` : null, s.sold ? `sold ${total('sell')} XRP in ${count(s.sold, 'sale')}` : null,
    s.out ? `${count(s.out, 'withdrawal')}, ${s.traced === s.out ? (s.out === 1 ? 'found' : 'all found') : s.traced ? `${s.traced} found` : 'none found'} in your wallets` : null, s.in ? `${count(s.in, 'deposit')}, ${s.back} from your wallets` : null].filter(Boolean).join(', ');
  return parts ? `${parts[0].toUpperCase()}${parts.slice(1)}, ${day(deDay(f.rows[0].at))} to ${day(deDay(f.rows.at(-1).at))}` : 'No XRP found';
}
function fileWarning(s, f) {
  return [s.early ? `${count(s.early, 'withdrawal')} took XRP bought before this file begins, so ${s.early === 1 ? 'it is' : 'they are'} asked about below.` : null,
    f.atDayPrice ? `${count(f.atDayPrice, 'trade')} not in euro ${f.atDayPrice === 1 ? 'uses' : 'use'} that day's XRP price.` : null,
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
      const r = await request('api/swaps', { address, money: 'usd', page: 'de' }, { waiting, say: tell, live: () => current === me });
      if (!r) return;
      if (!r.events.length) { busy = ''; return tell(`${short(address)} wasn't added. ${r.notes[0] ?? 'It has no history to read, so check the address.'}`, true); }
      others.push(r); look(r); await priceArrivals([first, ...others], (q) => request('api/worth', { ...q, money: 'usd' }), () => tell('Looking up what some tokens were worth when they arrived.')); busy = ''; if (current !== me) return;
      again.splice(0, again.length, ...again.filter((a) => a !== address)); said = `Added ${short(address)}.`; bad = false; store(); render();
    } catch (e) { busy = ''; if (current === me) tell(trouble(e), true); }
  }

  async function addFiles(list) {
    const wrong = [];
    try {
      const { days } = await request('api/xrp-prices', { money: 'usd' }), eur = (d) => { const p = days[d], rate = rateOn(rates, d); return p === undefined || rate === null ? null : p / rate; };
      for (const file of list) try { files.push({ ...readUsMoves(await file.text(), eur, { cur: 'EUR', iso: true }), file: file.name }); } catch (e) { wrong.push(`${file.name}: ${e.message}`); }
    } catch (e) { wrong.push(trouble(e)); }
    if (current !== me) return;
    said = wrong.join(' '); bad = wrong.length > 0; render();
  }

  // The list of wallets and files. It has its own place, so that progress there doesn't disturb half-typed answers.
  const place = el('div', {});
  function sources() {
    const summary = gains([first, ...others], answers, files).files;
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
    place.replaceChildren(el('h3', {}, 'Your wallets and exchanges'), el('p', { className: 'more' }, 'In each wallet and on each exchange, the coins it got first count as sold first. Coins you move between your own wallets take the day you bought them with them, so add your other wallets and your exchange\'s file. XRP you withdraw from an exchange is then followed into your wallet, with nothing to answer.'),
      el('div', { className: 'asks' }, line(first), ...others.map((o) => line(o, remove(o))), ...files.map((f, k) => fileLine(f, summary[k]))), el('div', { className: 'adding' }, form, el('label', { className: 'button quiet', htmlFor: 'trades' }, file, 'Add exchange file')),
      el('p', { className: bad ? 'more bad' : 'more', role: 'status' }, said),
      el('details', { className: 'more' }, el('summary', {}, 'Which files work'), el('p', {}, `Kraken's ledger export and Coinbase's transaction history, both as CSV. Kraken's trades export works too, but it has no withdrawals, so the ledger is better. For any other exchange, make a list in a spreadsheet with the headings ${EU_COLUMNS} and save it as CSV. Type is buy, sell, withdrawal or deposit, and dates are written 2025-05-01. A column called Fee is optional: for a purchase or sale it is euro, and for a withdrawal it is the XRP the exchange kept. Trades in other money use that day's XRP price. Only XRP is read. The file is read in this page and never sent anywhere, and it isn't kept, so add it again next time.`)),
      el('label', { className: 'keep' }, tick, ' Keep my answers and wallets in this browser for next time'));
  }

  function render() {
    const reports = [first, ...others], read = () => ({ ...gains(reports, answers, files), wallets: reports.length, exchanges: files.length }); let g = read();
    const hashes = (...kinds) => new Set(reports.flatMap((r) => r.events.filter((e) => kinds.includes(e.kind)).map((e) => e.hash))).size, swaps = hashes('swap'), pools = hashes('join', 'leave'), notes = [...new Set(reports.flatMap((r) => r.notes))];
    const save = el('button', { type: 'button', className: 'button' }, 'Download Excel file');
    save.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([toDeWorkbook(reports, answers, zipSync, files, rates)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      el('a', { href: url, download: `germany-swap-records-${(first.address ?? 'example').slice(0, 8)}-${first.at.slice(0, 10)}.xlsx` }).click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });
    const any = reports.some((r) => r.events.length), title = any ? `${count(swaps, 'swap')}${pools ? `, and ${count(pools, 'pool join or exit', 'pool joins and exits')}` : ''}` : notes.length ? 'Not worked out' : 'Nothing to list';
    const top = el('div', { className: 'top' }, el('div', {}, el('h2', {}, title), el('p', {}, first.example ?? `${others.length ? count(reports.length, 'wallet') : first.address}, at ${when(first.at)} UTC`)), any ? save : null), warnings = notes.map((n) => el('p', { className: 'warning' }, n));
    if (!any) return $('result').replaceChildren(top, ...warnings, ...(notes.length ? [] : [el('p', {}, 'Check the address.')]));

    const heads = el('dl', { className: 'flags' }), body = el('div', {}), still = el('div', {});
    const draw = () => {
      g = read(); store(); const years = [...new Set(g.sales.map((s) => s.year))].sort().reverse(); if (!years.includes(year)) year = years[0];
      heads.replaceChildren(...years.slice(0, 3).map((y) => {
        const list = g.sales.filter((s) => s.year === y), t = deTax(list, y), done = new Set(list.filter((s) => s.gain !== null).map((s) => s.coin)).size, coins = new Set(list.map((s) => s.coin)).size;
        const said = t.status === 'over' ? `${usd(t.taxable)} taxable` : t.status === 'loss' ? `${usd(t.loss)} loss to carry` : t.status === 'under' ? `Under the ${usd(t.limit).replace(/\.00$/, '')} limit, so tax free` : 'Nothing taxable';
        return flag(y, done ? signed(t.net) : 'Not yet', done === coins && !g.open ? said : `${done} of ${count(coins, 'coin')} worked out so far`);
      }));
      body.replaceChildren(...figures(g, year, first.at, (y) => { year = y; draw(); }, first.example));
      holding();
    };
    const holding = () => {
      const today = reports.map((r) => now.get(r.address)).filter(Boolean), on = today.length && deDay(today[0].at), rate = on && rateOn(rates, on);
      still.replaceChildren(...(today.length && rate ? stillHeld(holdings(g, today, { today: on, money: (v) => v / rate }), { money: usd, signed, long: false, name: (r) => (r.issuer && !first.example ? out(`https://livenet.xrpl.org/accounts/${r.issuer}`, named(r), r.issuer) : named(r)), notes: [
        [`Today's prices: XRP at Kraken's latest XRP/USD price, RLUSD and USDC at US$1, other tokens through their XRP pool now, and pool shares at their part of what the pool holds, all turned into euro at the ECB's latest rate, ${rate} dollars to the euro. Prices move, so this is only a guide.`],
        ['Cost is what the coins still held cost, the ones bought last, including any you said are still yours on an exchange or in another account.'],
        ...(today.length < reports.length ? [[`Still reading what ${count(reports.length - today.length, 'wallet')} ${reports.length - today.length === 1 ? 'holds' : 'hold'} today.`]] : []),
      ] }) : []), ...taxFree(g, deDay(first.at), first.example));
    };
    redraw = holding; draw(); if (!first.example) sources();
    const how = [
      ['Selling, swapping or spending a crypto-asset is a private sale, taxed only if it was held for a year or less, under ', out(S23, '§ 23 Abs. 1 Satz 1 Nr. 2 EStG'), '. Swapping one coin for another sells the one and buys the other, and the year starts again for the coins received, as the ', out(BMF, 'Federal Ministry of Finance\'s letter of 6 March 2025'), ' says (Rz. 54 and 55). A swap has one value for both sides here.'],
      ['A coin bought on 10 March 2025 is held for more than a year if it is sold on 11 March 2026 or later. Days are German days.'],
      ['In each wallet, and on each exchange, the coins of one kind it got first count as sold first, both for the year and for the values (Rz. 61 and 62). Coins you send between your own wallets take their days and costs with them.'],
      ['A year\'s gains and losses on coins held for a year or less are set against each other. If the total is under €1,000 (€600 up to 2023) it is tax free, counting your other private sales. If it is more, all of it is taxed at your own rate (§ 23 Abs. 3 Satz 5). A loss can only be set against private sales, in the year before or the years after.'],
      ['A gift isn\'t a sale. Whoever receives coins as a gift takes over the day the giver bought them (§ 23 Abs. 1 Satz 3), so answer a gift you received with that day and what it cost the giver.'],
      ['Values are in euro, from the ECB\'s reference rate for the day, or the last one before it. Source: ECB statistics. A swap is worth its official RLUSD or USDC at US$1 each, or what its XRP was worth at Kraken\'s XRP/USD close for the day, a daily price the letter accepts (Rz. 43 and 91).'],
      ['Joining or leaving a pool is treated as a swap for the pool\'s shares. The letter doesn\'t deal with pools, so ask a tax adviser about those.'],
      ...(g.small.in + g.small.out ? [[`${count(g.small.in + g.small.out, 'small transfer')} aren't asked about, because each account's came to under €1. They count as bought or sold that day.`]] : []),
      [`Network fees, ${units(reports.reduce((t, r) => t + r.fees, 0))} XRP in all, are left out. Fees for a sale can come off it.`],
      ['Sales on an exchange whose file you added are sales too, and are in the figures. XRP it kept as a withdrawal fee counts as sold.'],
      ['Staking rewards are other income (', out(S22, '§ 22 Nr. 3 EStG'), '), tax free if under €256 in the year with any other such income, and the coins are then bought at that value. An airdrop you did nothing for may be a gift instead (Rz. 74). Answer either as income, and ask a tax adviser.'],
      ['Buying and selling very often can make it a business, which is taxed differently (Rz. 52).'],
      ['It is a record to check with a tax adviser. It isn\'t tax advice.'],
    ];

    // The questions are the ones with no answers given, so that a line doesn't move or go while someone works down the list.
    $('result').replaceChildren(top, ...warnings, heads, ...(first.example ? [] : [place]), ...asking(gains(reports, {}, files), answers, draw, first.example ? null : add), body, still, el('h3', {}, 'How to read this'), el('ul', { className: 'notes' }, ...how.map((n) => el('li', {}, ...n))));
  }

  const old = first.address && kept.get(first.address);
  if (old) { keep = true; again.push(...old.wallets); Object.assign(answers, old.answers); said = 'Your saved answers are back.'; } // wallets are still to be read, so not forgotten if that fails
  render();
  if (again.length) (async () => { const back = said; for (const a of [...again]) if (current === me) await add(a); if (current === me && !bad) { said = back; sources(); } })();
}

const shown = (first) => ready.then(() => show(first), (e) => $('result').replaceChildren(el('p', { className: 'warning' }, `Couldn't get the ECB's rates. ${trouble(e)}`)));
connect(() => ({ path: 'api/swaps', query: { money: 'usd', page: 'de' } }), shown, waiting);
$('example').addEventListener('click', async () => { await shown(await (await fetch('us-example.json')).json()); $('message').textContent = ''; $('result').hidden = false; });
