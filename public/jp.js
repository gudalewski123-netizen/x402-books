import { $, CLEARED, account, cell, connect, count, el, flag, keeper, request, secretLike, short, table, trouble, waiting, when } from './common.js';
import { rateOn } from './ca-gains.js';
import { FILE_ABOVE, jpDay, jpGains, jpIncome, jpTax, perYen } from './jp-gains.js';
import { methodLine, toJpWorkbook } from './jp-workbook.js';
import { holdings } from './held.js';
import { stillHeld } from './held-view.js';
import { priceArrivals } from './join.js';
import { out, units } from './tax-words.js';
import { JP_COLUMNS, readUsMoves } from './trades.js';
import { zipSync } from './zip.js';

const SHOWN = 100, ASKED = 40, WALLETS = 10, kept = keeper('jp-swaps'); // in this browser only, and only when asked to
// The National Tax Agency's FAQ on crypto-assets (December 2025), its calculation sheets, and its tax answer on who has to file.
const FAQ = 'https://www.nta.go.jp/publication/pamph/pdf/virtual_currency_faq_03.pdf', SHEETS = 'https://www.nta.go.jp/publication/pamph/shotoku/kakuteishinkokukankei/kasoutuka/index.htm';
const FILING = 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1900.htm';
const usd = (v) => {
  if (v === null) return 'No price';
  const n = Number(v);
  return n !== 0 && Math.abs(n) < 1 ? `¥${n.toLocaleString('en-US', { maximumSignificantDigits: 2 })}` : n.toLocaleString('en-US', { style: 'currency', currency: 'JPY', maximumFractionDigits: 0 });
};
// The ECB's reference rates, read once: its US dollars and its yen for one euro, which give US dollars for one yen. Everything in dollars from
// the ledger is turned into yen with them, in this page.
let rates = null, method = 'total';
const ready = Promise.all([request('api/eur-rates', {}), request('api/jpy-rates', {})]).then(([e, j]) => { rates = perYen(e.days, j.days); return rates; });
const gains = (reports, answers, files) => jpGains(reports, answers, files, rates, method);
const GIVEN = { crypto: 'Another crypto-asset', money: 'Money, on an exchange', gift: 'Given away, at its value', other: 'Sold or spent, as you said' };
const CHOICES = {
  in: { day: 'Bought that day, or a gift to me', earned: 'Income that day, like staking or an airdrop', paid: 'Bought earlier…', back: 'Came back from my own account' },
  out: { mine: 'Still mine, in another wallet or exchange', gone: 'Sold or spent that day', got: 'Sold or spent, and I got…', gift: 'Given away, which counts as sold at its value' },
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
  const typed = el('input', { type: 'number', min: 0, step: '1', inputMode: 'decimal', placeholder: dir === 'in' ? '¥ paid in total' : '¥ in total', value: old.usd ?? '', ariaLabel: `Yen in total for ${about}` });
  const on = el('input', { type: 'date', max: last, value: old.on ?? '', ariaLabel: `Day ${about} was bought` }), bought = el('label', { className: 'bought' }, 'Bought on', on), hint = el('p', {}, 'The day you bought them, and what you paid in total. A gift costs what it was worth when you got it, so answer it as bought that day.');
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
  return [...part('in', 'Coins that arrived', 'The ledger can\'t show what you paid for coins you sent in. Each kind of coin has one average cost, so what you paid for every one of them counts. Your answers are never sent anywhere.'),
    ...part('out', 'Coins that left', 'Moving coins to a wallet or exchange of your own isn\'t a sale. Spending them is, and so is giving them away, at what they were worth.')];
}

const STATUS = { file: 'Over ¥200,000', small: '¥200,000 or less', loss: 'A loss, which counts as nil', none: 'None' };
const statusOf = (total) => (total > FILE_ABOVE ? 'file' : total > 0 ? 'small' : total < 0 ? 'loss' : 'none');
function forReturn(g, year, at) {
  const t = jpTax(g, year), inc = jpIncome(g.income, year), all = t.income + inc.total, row = (name, value) => [cell(name), cell(value, 'n')], status = statusOf(all);
  return [el('h3', {}, `For ${year}`), el('p', { className: 'more' }, `Miscellaneous income (雑所得) from crypto-assets, calendar year ${year}, worked out coin by coin as on the tax agency's `, out(SHEETS, 'calculation sheet for crypto-assets'), '. The Excel file has that calculation, with its sums as formulas, to keep with your records.'),
    ...(g.open ? [el('p', { className: 'warning' }, `Not finished: ${count(g.open, 'question')} above still ${g.open === 1 ? 'needs' : 'need'} an answer${t.missing ? `, and ${count(t.missing, 'coin')} ${t.missing === 1 ? 'isn\'t' : 'aren\'t'} worked out yet` : ''}.`)]
      : t.missing ? [el('p', { className: 'warning' }, `Not complete: ${count(t.missing, 'coin')} sold in ${year} could not be worked out and ${t.missing === 1 ? 'is' : 'are'} missing here. The list of coins below says why.`)] : []),
    table([['What'], ['Amount', 'n']], [row('Coins sold', t.coins.length.toLocaleString('en-US')), row('Sold for, each coin rounded down to a yen', usd(t.proceeds)), row('What it cost, each coin rounded up', usd(t.cost)),
      row('Income from crypto-asset trades', signed(t.income)), ...(inc.count ? [row('Other income, like staking', usd(inc.total))] : []), row('Miscellaneous income from crypto-assets', signed(all)), row('In all', STATUS[status])]),
    el('h3', {}, 'For the calculation sheet'), el('p', { className: 'more' }, `${methodLine(g.method)} One row for each coin sold.`),
    table([['Coin'], ['(A) Held at the start', 'n'], ['(C) Bought', 'n'], ['(E) Average', 'n'], ['(F) Sold', 'n'], ['(G) What it cost', 'n'], ['(H) Held at the end', 'n'], ['Sold for', 'n'], ['Income', 'n']],
      t.coins.slice(0, SHOWN).map((c) => [cell(named(c)), cell(units(c.open.units), 'n'), cell(units(c.bought.units), 'n'), cell(c.unit === null ? '' : usd(c.unit), 'n'), cell(units(c.sold), 'n'), cell(usd(c.cost), 'n'), cell(units(c.close.units), 'n'), cell(usd(c.proceeds), 'n'), cell(signed(c.income), 'n')])),
    ...(t.coins.length > SHOWN ? [el('p', { className: 'more' }, `Showing the first ${SHOWN} of ${t.coins.length.toLocaleString('en-US')} coins. The Excel file has them all.`)] : []),
    el('ul', { className: 'notes' }, ...[
      ...(status === 'small' ? [['If you are paid a salary by one employer who settles your tax at the year end, you needn\'t file an income tax return when your income other than salary, all of it together, is ¥200,000 or less (', out(FILING, 'tax answer No. 1900'), '). It still counts for resident tax, so tell your city office. Anyone who files anyway has to include it.']] : []),
      ...(status === 'file' ? [['Over ¥200,000, so it goes in a return (確定申告): on the first page as miscellaneous income, other (雑 その他), and on the second page with what it was sold for and what it cost. It is added to your other income and taxed at your own rate, with resident tax on top.']] : []),
      ...(status === 'loss' ? [['A loss counts as nil. It can\'t be set against your salary or other income, and isn\'t carried to another year (FAQ 2-11), though it does come off other miscellaneous income of the same year.']] : []),
      ...(t.gifts ? [[`${count(t.gifts, 'gift')} you made ${t.gifts === 1 ? 'counts' : 'count'} as sold at what ${t.gifts === 1 ? 'it was' : 'they were'} worth, and ${t.gifts === 1 ? 'is' : 'are'} in the figures (FAQ 2-10).`]] : []),
      ...(year === jpDay(at).slice(0, 4) ? [[`${year} isn't over, so these figures can still change${g.method === 'total' ? ': by the total average method, what is bought later in the year changes what earlier sales cost' : ''}.`]] : []),
      ...(inc.count ? [[`Staking rewards and other income you answered, ${usd(inc.total)} in ${year}, are miscellaneous income too, at what the coins were worth when you got them (FAQ 1-7).`]] : []),
      [`This is only what ${g.wallets > 1 ? 'these wallets' : 'this wallet'}${g.exchanges ? ' and your exchange files' : ''} did. Add anything you sold, swapped or spent elsewhere, and your other miscellaneous income.`],
    ].map((n) => el('li', {}, ...n)))];
}

const WHY = { ask: 'Needs an answer above', price: 'No price found for some of it', short: 'More was sold than the record shows it held. Check the answers above', gap: 'The record doesn\'t add up to what the wallet holds' };
const METHODS = { total: 'Total average', moving: 'Moving average' };
function figures(g, year, at, choose, pick, example) {
  const years = [...new Set(g.sales.map((s) => s.year))].sort().reverse(); if (!years.length) return [el('p', {}, g.open ? 'Nothing was swapped. Answer the questions above to see if anything was sold.' : 'Nothing was sold or swapped, so there is no income from it.')];
  const parts = [], group = (label, list, now, click) => el('div', { className: 'choices', role: 'group', ariaLabel: label }, ...list.map(([v, text]) => { const b = el('button', { type: 'button', ariaPressed: String(v === now) }, text); b.addEventListener('click', () => click(v)); return b; }));
  parts.push(el('h3', {}, 'How cost is worked out'), group('How cost is worked out', Object.entries(METHODS), g.method, pick),
    el('p', { className: 'more' }, 'The total average method applies unless you told the tax office you chose the moving average method, by the due date of the return for the year you first got crypto-assets (FAQ 2-5).'));
  if (years.length > 1) parts.push(el('h3', {}, 'Year'), group('Year', years.map((y) => [y, y]), year, choose));
  parts.push(...forReturn(g, year, at), el('h3', {}, 'By coin'));
  const t = jpTax(g, year), all = g.sales.filter((s) => s.year === year), by = new Map(t.coins.map((c) => [c.coin, c]));
  const coins = g.coins.map((c, i) => ({ c, i, list: all.filter((s) => s.coin === i) })).filter((x) => x.list.length).map((x) => ({ ...x, row: by.get(x.i) ?? null })).sort((a, b) => Math.abs(b.row?.income ?? Infinity) - Math.abs(a.row?.income ?? Infinity));
  parts.push(table([['Coin'], ['Income', 'n'], ['Sold for', 'n'], ['What it cost', 'n'], ['Held now', 'n']], coins.slice(0, SHOWN).map((x) => [cell(x.c.issuer && !example ? out(`https://livenet.xrpl.org/accounts/${x.c.issuer}`, named(x.c), x.c.issuer) : named(x.c)),
    x.row ? cell(signed(x.row.income), 'n') : cell(WHY[x.c.status], 'n why'), cell(usd(x.list.reduce((a, s) => (a === null || s.proceeds === null ? null : a + s.proceeds), 0)), 'n'), cell(x.row ? usd(x.row.cost) : '', 'n'), cell(units(x.c.left), 'n')])));
  parts.push(el('h3', {}, `Every sale in ${year}`), table([['Date'], ['What'], ['Gain or loss', 'n'], ['Given for'], ['Sold for', 'n'], ['Cost', 'n'], ['Amount', 'n']],
    all.slice(0, SHOWN).map((s) => [cell(day(s.day)), cell(`${named(s)}${s.gift ? ', given away' : s.fee ? `, ${s.fee} fee` : s.place ? `, on ${s.place}` : ''}`), cell(s.gain === null ? 'Not yet' : signed(s.gain), 'n'),
      cell(GIVEN[s.for]), cell(usd(s.proceeds), 'n'), cell(s.cost === null ? '' : usd(s.cost), 'n'), cell(units(s.units), 'n')])));
  if (all.length > SHOWN) parts.push(el('p', { className: 'more' }, `Showing the latest ${SHOWN} of ${all.length.toLocaleString('en-US')}. The Excel file has them all.`));
  return parts;
}

/** What was read from one exchange file, in words, so that it can be checked against the exchange. */
function fromFile(s, f) {
  const total = (kind) => units(f.rows.filter((r) => r.kind === kind).reduce((t, r) => t + r.units, 0)), parts = [
    s.bought ? `bought ${total('buy')} XRP in ${count(s.bought, 'purchase')}` : null, s.sold ? `sold ${total('sell')} XRP in ${count(s.sold, 'sale')}` : null,
    s.out ? `${count(s.out, 'withdrawal')}, ${s.traced === s.out ? (s.out === 1 ? 'found' : 'all found') : s.traced ? `${s.traced} found` : 'none found'} in your wallets` : null, s.in ? `${count(s.in, 'deposit')}, ${s.back} from your wallets` : null].filter(Boolean).join(', ');
  return parts ? `${parts[0].toUpperCase()}${parts.slice(1)}, ${day(jpDay(f.rows[0].at))} to ${day(jpDay(f.rows.at(-1).at))}` : 'No XRP found';
}
function fileWarning(s, f) {
  return [s.early ? `${count(s.early, 'withdrawal')} took XRP bought before this file begins, so ${s.early === 1 ? 'it is' : 'they are'} asked about below.` : null,
    f.atDayPrice ? `${count(f.atDayPrice, 'trade')} not in yen ${f.atDayPrice === 1 ? 'uses' : 'use'} that day's XRP price.` : null,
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
      const r = await request('api/swaps', { address, money: 'usd', page: 'jp' }, { waiting, say: tell, live: () => current === me });
      if (!r) return;
      if (!r.events.length) { busy = ''; return tell(`${short(address)} wasn't added. ${r.notes[0] ?? 'It has no history to read, so check the address.'}`, true); }
      others.push(r); look(r); await priceArrivals([first, ...others], (q) => request('api/worth', { ...q, money: 'usd' }), () => tell('Looking up what some tokens were worth when they arrived.')); busy = ''; if (current !== me) return;
      again.splice(0, again.length, ...again.filter((a) => a !== address)); said = `Added ${short(address)}.`; bad = false; store(); render();
    } catch (e) { busy = ''; if (current === me) tell(trouble(e), true); }
  }

  async function addFiles(list) {
    const wrong = [];
    try {
      const { days } = await request('api/xrp-prices', { money: 'usd' }), jpy = (d) => { const p = days[d], rate = rateOn(rates, d); return p === undefined || rate === null ? null : p / rate; };
      for (const file of list) try { files.push({ ...readUsMoves(await file.text(), jpy, { cur: 'JPY', iso: true }), file: file.name }); } catch (e) { wrong.push(`${file.name}: ${e.message}`); }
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
    place.replaceChildren(el('h3', {}, 'Your wallets and exchanges'), el('p', { className: 'more' }, 'Each kind of coin has one average cost wherever you hold it, so add your other wallets and your exchange\'s file. Coins you move between them aren\'t sold, and XRP you withdraw from an exchange is followed into your wallet, with nothing to answer.'),
      el('div', { className: 'asks' }, line(first), ...others.map((o) => line(o, remove(o))), ...files.map((f, k) => fileLine(f, summary[k]))), el('div', { className: 'adding' }, form, el('label', { className: 'button quiet', htmlFor: 'trades' }, file, 'Add exchange file')),
      el('p', { className: bad ? 'more bad' : 'more', role: 'status' }, said),
      el('details', { className: 'more' }, el('summary', {}, 'Which files work'), el('p', {}, `Kraken's ledger export and Coinbase's transaction history, both as CSV. Kraken's trades export works too, but it has no withdrawals, so the ledger is better. For any other exchange, make a list in a spreadsheet with the headings ${JP_COLUMNS} and save it as CSV. Type is buy, sell, withdrawal or deposit, and dates are written 2025-05-01. A column called Fee is optional: for a purchase or sale it is yen, and for a withdrawal it is the XRP the exchange kept. Trades in other money use that day's XRP price. Only XRP is read. The file is read in this page and never sent anywhere, and it isn't kept, so add it again next time.`)),
      el('label', { className: 'keep' }, tick, ' Keep my answers and wallets in this browser for next time'));
  }

  function render() {
    const reports = [first, ...others], read = () => ({ ...gains(reports, answers, files), wallets: reports.length, exchanges: files.length }); let g = read();
    const hashes = (...kinds) => new Set(reports.flatMap((r) => r.events.filter((e) => kinds.includes(e.kind)).map((e) => e.hash))).size, swaps = hashes('swap'), pools = hashes('join', 'leave'), notes = [...new Set(reports.flatMap((r) => r.notes))];
    const save = el('button', { type: 'button', className: 'button' }, 'Download Excel file');
    save.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([toJpWorkbook(reports, answers, zipSync, files, rates, method)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      el('a', { href: url, download: `japan-swap-records-${(first.address ?? 'example').slice(0, 8)}-${first.at.slice(0, 10)}.xlsx` }).click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });
    const any = reports.some((r) => r.events.length), title = any ? `${count(swaps, 'swap')}${pools ? `, and ${count(pools, 'pool join or exit', 'pool joins and exits')}` : ''}` : notes.length ? 'Not worked out' : 'Nothing to list';
    const top = el('div', { className: 'top' }, el('div', {}, el('h2', {}, title), el('p', {}, first.example ?? `${others.length ? count(reports.length, 'wallet') : first.address}, at ${when(first.at)} UTC`)), any ? save : null), warnings = notes.map((n) => el('p', { className: 'warning' }, n));
    if (!any) return $('result').replaceChildren(top, ...warnings, ...(notes.length ? [] : [el('p', {}, 'Check the address.')]));

    const heads = el('dl', { className: 'flags' }), body = el('div', {}), still = el('div', {});
    const draw = () => {
      g = read(); store(); const years = [...new Set(g.sales.map((s) => s.year))].sort().reverse(); if (!years.includes(year)) year = years[0];
      heads.replaceChildren(...years.slice(0, 3).map((y) => {
        const list = g.sales.filter((s) => s.year === y), t = jpTax(g, y), inc = jpIncome(g.income, y), all = t.income + inc.total, done = new Set(list.filter((s) => s.gain !== null).map((s) => s.coin)).size, coins = new Set(list.map((s) => s.coin)).size;
        const said = { file: 'Over ¥200,000, so in a return', small: '¥200,000 or less in all', loss: 'A loss, which counts as nil', none: 'No income' }[statusOf(all)];
        return flag(y, done ? signed(all) : 'Not yet', done === coins && !g.open ? said : `${done} of ${count(coins, 'coin')} worked out so far`);
      }));
      body.replaceChildren(...figures(g, year, first.at, (y) => { year = y; draw(); }, (m) => { method = m; draw(); }, first.example));
      holding();
    };
    const holding = () => {
      const today = reports.map((r) => now.get(r.address)).filter(Boolean), on = today.length && jpDay(today[0].at), rate = on && rateOn(rates, on);
      const avg = { ...g, coins: g.coins.map((c) => ({ ...c, held: c.average ? [{ units: c.average.units, cost: c.average.value, day: '' }] : null })) }; // what is held is at its average cost
      still.replaceChildren(...(today.length && rate ? stillHeld(holdings(avg, today, { today: on, money: (v) => v / rate }), { money: usd, signed, long: false, name: (r) => (r.issuer && !first.example ? out(`https://livenet.xrpl.org/accounts/${r.issuer}`, named(r), r.issuer) : named(r)), notes: [
        [`Today's prices: XRP at Kraken's latest XRP/USD price, RLUSD and USDC at US$1, other tokens through their XRP pool now, and pool shares at their part of what the pool holds, all turned into yen at the ECB's latest rates, ${Math.round((1 / rate) * 100) / 100} yen to the dollar. Prices move, so this is only a guide.`],
        ['Cost is what the coins still held cost at their average, including any you said are still yours on an exchange or in another account.'],
        ...(today.length < reports.length ? [[`Still reading what ${count(reports.length - today.length, 'wallet')} ${reports.length - today.length === 1 ? 'holds' : 'hold'} today.`]] : []),
      ] }) : []));
    };
    redraw = holding; draw(); if (!first.example) sources();
    const how = [
      ['Selling a crypto-asset for yen, spending it, or swapping it for another is miscellaneous income (雑所得): what it was sold for, or what was received for it, less what it cost, as the ', out(FAQ, 'National Tax Agency\'s FAQ on crypto-assets'), ' says (questions 1-1 to 1-3 and 2-2). A swap has one value for both sides here. Days are Japanese days, and the year is the calendar year.'],
      ['Each kind of coin has one average cost wherever you hold it. By the total average method, which applies unless you chose another, it is what you held at the start of the year and bought in it, over how many coins that was. By the moving average method it is worked out again after each purchase (Income Tax Act s. 48-2, FAQ 2-4 and 2-5).'],
      ['A coin\'s income is what it was sold for in the year, rounded down to a yen, less what it cost, rounded up, as on the tax agency\'s ', out(SHEETS, 'calculation sheet'), '. Coins are set against each other, being one kind of income, but a loss in all counts as nil against your other income and isn\'t carried to another year (FAQ 2-11).'],
      ['Giving coins away counts as selling them at what they were worth (Income Tax Act s. 40, FAQ 2-10). Coins you receive as a gift cost what they were worth then (FAQ 1-5), so answer them as bought that day. Gift tax may be due on them.'],
      ['Values are in yen, from the ECB\'s reference rates for the day, or the last one before it: its dollars for a euro over its yen for a euro. Source: ECB statistics. These are close to, but not the same as, the TTM rate Japanese banks publish. A swap is worth its official RLUSD or USDC at US$1 each, or what its XRP was worth at Kraken\'s XRP/USD close for the day.'],
      ['Joining or leaving a pool is treated as a swap for the pool\'s shares. The FAQ doesn\'t deal with pools, so ask a tax accountant (税理士) about those.'],
      ...(g.small.in + g.small.out ? [[`${count(g.small.in + g.small.out, 'small transfer')} aren't asked about, because each account's came to under ¥150. They count as bought or sold that day.`]] : []),
      [`Network fees, ${units(reports.reduce((t, r) => t + r.fees, 0))} XRP in all, are left out. Fees for a sale can count as expenses (FAQ 2-3).`],
      ['Sales on an exchange whose file you added are sales too, and are in the figures. XRP it kept as a withdrawal fee counts as spent.'],
      ['Staking rewards and airdrops are miscellaneous income at what the coins were worth when you got them, and that is then what they cost (FAQ 1-5 and 1-7). Answer them as income.'],
      ['If your crypto-asset sales come to more than ¥3 million in a year, the income can be business income, or miscellaneous income from a business, which is taxed differently (FAQ 2-2).'],
      ['A law passed in 2026 moves sales of some crypto-assets, through exchanges registered in Japan, to a separate tax of 20% from January of the year after a change to the Financial Instruments and Exchange Act takes effect, expected to be 2028. Swaps on the ledger itself may stay as they are. Check before filing for those years.'],
      ['It is a record to check with a tax accountant. It isn\'t tax advice.'],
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
connect(() => ({ path: 'api/swaps', query: { money: 'usd', page: 'jp' } }), shown, waiting);
$('example').addEventListener('click', async () => { await shown(await (await fetch('us-example.json')).json()); $('message').textContent = ''; $('result').hidden = false; });
