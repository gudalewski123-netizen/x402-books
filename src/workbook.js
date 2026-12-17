import { zipSync, strToU8 } from 'fflate';
import { boxes, disposals } from '../public/tax-form.js';

const esc = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const col = (i) => String.fromCharCode(65 + i);
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'http://schemas.openxmlformats.org';
// style ids, in the order they appear in styles.xml
const S = { text: 0, head: 1, amount: 2, money: 3, percent: 4, title: 5, wrap: 6, int: 7, total: 8, headNum: 9, dateTime: 10, date: 11, totalAmount: 12 };

const num = (v, s = 'amount') => (v === null || v === undefined || v === '' ? '' : { v: Number(v), s });
const when = (iso) => iso.slice(0, 19).replace('T', ' ');
// Excel counts days from 1899-12-30, so these sort and filter as real dates.
const serial = (iso, s) => ({ v: Date.parse(iso) / 86_400_000 + 25_569, s });

function sheet(rows, widths, freeze) {
  const cell = (c, r, i) => {
    if (c === '' || c === null || c === undefined) return '';
    const o = typeof c === 'object' ? c : { v: c };
    const at = `r="${col(i)}${r + 1}" s="${S[o.s ?? 'text']}"`;
    // Only ever our own formula. Its answer goes in too, for viewers that don't calculate.
    if (o.f) return typeof o.v === 'number' ? `<c ${at}><f>${esc(o.f)}</f><v>${o.v}</v></c>` : `<c ${at} t="str"><f>${esc(o.f)}</f><v></v></c>`;
    if (o.v === '') return `<c ${at}/>`;
    // Text is always an inline string, so nothing from the ledger can become a formula.
    return typeof o.v === 'number' ? `<c ${at}><v>${o.v}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${esc(o.v)}</t></is></c>`;
  };
  const pane = freeze ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
  return `${X}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>${pane}<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((r, n) => `<row r="${n + 1}">${r.map((c, i) => cell(c, n, i)).join('')}</row>`).join('')}</sheetData><pageSetup orientation="landscape" fitToHeight="0"/></worksheet>`;
}

const NUMERIC = new Set(['Payments', 'Amount', 'US dollars', 'Debit', 'Credit', 'Times joined', 'Times left', 'Pool shares', 'Same day', 'Next 30 days', 'Average', 'Coins entitled to', 'Not worked out']);
const head = (...names) => names.map((v) => ({ v, s: NUMERIC.has(v) || /£/.test(v) ? 'headNum' : 'head' }));

function summaryRows(r) {
  const { summary: s, flags: f } = r;
  const side = (name, t) => [
    head(name, 'Payments', 'Amount', 'US dollars'),
    ...Object.entries(t.byAsset).map(([a, v]) => [a, num(v.count, 'int'), num(v.amount), num(v.usd)]),
    [{ v: 'Total', s: 'total' }, num(t.count, 'total'), { v: '', s: 'total' }, num(t.usd, 'totalAmount')], [],
  ];
  return [
    [{ v: 'x402 payments', s: 'title' }], ['Address', r.address], ['Period (UTC)', `${when(r.from)} to ${when(r.to)}`], [],
    ...side('Sales', s.sales), ...side('Purchases', s.purchases),
    [{ v: 'Who is paying', s: 'head' }, { v: '', s: 'head' }],
    ['Distinct buyers', num(f.distinctBuyers, 'int')],
    ...(f.topBuyer ? [['Most frequent buyer', f.topBuyer.address], ['Most frequent buyer, share of payments', num(f.topBuyer.shareOfPayments, 'percent')]] : []),
    ...(f.topBuyerByValue ? [['Largest buyer by value', f.topBuyerByValue.address], ['Largest buyer by value, share of value', num(f.topBuyerByValue.shareOfValue, 'percent')]] : []),
    ['Claw Credit, share of payments (estimate)', num(f.clawCredit.shareOfPayments, 'percent')],
    ['Payments whose buyer was not checked for Claw Credit', num(f.clawCredit.uncheckedPayments, 'int')], [],
    [{ v: 'Notes', s: 'head' }],
    ...[...r.notes, 'XRP is valued at the daily Kraken XRP/USD close. RLUSD and USDC are valued at one dollar.', 'Journal entries are drafts for review. Receipts are shown as service revenue; change the account if they are deposits or amounts held for others.', 'Gains and losses on XRP spent are not calculated, because they need your cost basis.'].map((n) => [n]),
  ];
}

export function toWorkbook(r) {
  const sheets = {
    Summary: sheet(summaryRows(r), [52, 40, 18, 16]),
    Payments: sheet([head('Date (UTC)', 'Type', 'Other party', 'Asset', 'Amount', 'US dollars', 'Settled as', 'Invoice ref', 'Transaction'),
      ...r.payments.map((p) => [serial(p.date, 'dateTime'), p.kind === 'sale' ? 'Sale' : 'Purchase', p.party, p.asset, num(p.amount), num(p.usd), p.method === 'batch' ? 'Batch check' : 'Payment', p.invoiceRef, `https://livenet.xrpl.org/transactions/${p.hash}`])],
    [20, 10, 38, 12, 14, 14, 12, 38, 100], true),
    Buyers: sheet([head('Buyer', 'Payments', 'US dollars', 'First payment (UTC)', 'Last payment (UTC)', 'Claw Credit (estimate)'),
      ...r.buyers.map((b) => [b.address, num(b.payments, 'int'), num(b.usd), serial(b.first, 'dateTime'), serial(b.last, 'dateTime'), b.clawCredit === null ? 'Not checked' : b.clawCredit ? 'Yes' : 'No'])],
    [38, 12, 14, 20, 20, 22], true),
    Journal: sheet([head('Date', 'Reference', 'Account', 'Debit', 'Credit', 'Description'),
      ...r.journal.map((l) => [serial(`${l.date}T00:00:00Z`, 'date'), l.ref, l.account, num(l.debit, 'money'), num(l.credit, 'money'), l.note])],
    [12, 22, 34, 14, 14, 62], true),
  };
  return book(sheets);
}

const COSTS = 'Costs still to enter', VALUES = 'Values still to enter';
/** The cryptoasset boxes of the UK capital gains form, one column a year, added up from the Disposals sheet so they follow what is typed there. */
function returnRows(list) {
  const years = [...new Set(list.map((d) => d.year))].sort().reverse(), at = (c) => `Disposals!$${c}$2:$${c}$${list.length + 1}`;
  const sum = (c, y, more = '') => `SUMIFS(${at(c)},${at('B')},${y}${more})`, count = (y, more = '') => `COUNTIFS(${at('B')},${y}${more})`;
  const lines = [
    ['13.1', 'Number of disposals', (y) => count(y), 'count', 'int'],
    ['13.2', 'Disposal proceeds £', (y) => sum('G', y), 'proceeds', 'money'],
    ['13.3', 'Allowable costs £', (y) => sum('H', y), 'cost', 'money'],
    ['13.4', 'Gains in the year, before losses £', (y) => sum('I', y, `,${at('I')},">0"`), 'gains', 'money'],
    ['13.5', 'Losses in the year £', (y) => `-${sum('I', y, `,${at('I')},"<0"`)}`, 'losses', 'money'],
    ['', COSTS, (y) => count(y, `,${at('H')},""`), 'noCost', 'int'],
    ['', VALUES, (y) => count(y, `,${at('G')},""`), 'noValue', 'int'],
  ];
  return [
    [{ v: 'Figures for your tax return', s: 'title' }], ['Only what this wallet did in XRPL pools. Add anything else you sold, swapped or spent.'],
    [{ v: 'Box', s: 'head' }, { v: 'Cryptoassets section', s: 'head' }, ...years.map((v) => ({ v, s: 'headNum' }))],
    ...lines.map(([box, name, f, key, s]) => [box, name, ...years.map((y, i) => { const b = boxes(list, y); return { f: f(`${col(i + 2)}$3`), v: b.shares[key] + b.coins[key], s }; })]), [],
    head('Notes'), ...RETURN_NOTES.map((n) => [n]),
  ];
}
const RETURN_NOTES = [
  `The figures aren't finished until "${COSTS}" and "${VALUES}" are both 0.`,
  'Enter what the coins cost in the Disposals sheet. The gain and these boxes then fill in.',
  'The cost of coins follows HMRC\'s order: bought the same day, then in the next 30 days, then the average of the rest you held, in every wallet and exchange.',
  'Everything of one kind that went on the same day is one disposal (Taxation of Chargeable Gains Act 1992, section 105).',
  'Box numbers are from the 2025-26 form, SA108, which takes whole pounds. Check the numbers on the form for other years.',
  'HMRC asks for your computations with the form. The Disposals sheet lists them.',
  'A record to check, not tax advice.',
];

/** Every pool join and exit in sterling. The Disposals sheet has a blank column for what the coins cost, which the ledger can't show. */
export function toTaxWorkbook(r) {
  const link = (hash) => `https://livenet.xrpl.org/transactions/${hash}`, day = (x) => serial(`${x.day}T00:00:00Z`, 'date');
  const coins = (kind) => r.rows.filter((x) => x.kind === kind).flatMap((x) => x.coins.map((c) => ({ ...x, ...c, pool: x.name, value: c.gbp })));
  const start = (x) => [day(x), x.year, x.pool, x.name, x.issuer ?? '', num(Math.abs(x.units)), num(x.value, 'money')];
  const list = disposals(r.rows), money = (v) => (v === null ? { v: '', s: 'money' } : num(v, 'money')); // a blank is there to be filled in
  return book({
    Summary: sheet([
      [{ v: 'UK pool records', s: 'title' }], ['Address', r.address], ['Read at (UTC)', when(r.at)], [],
      head('Tax year', 'Times joined', 'Coins put in £', 'Times left', 'Coins taken out £', 'Cost of shares £', 'Gain or loss £', 'Not worked out'),
      ...r.years.map((y) => [y.year, num(y.joins, 'int'), num(y.given, 'money'), num(y.exits, 'int'), num(y.proceeds, 'money'), num(y.cost, 'money'), num(y.gain, 'money'), num(y.leftOut, 'int')]), [],
      head('Pool', 'Gain worked out', 'In it now', 'Pool account'),
      ...r.pools.map((p) => [p.name, p.status === 'ok' ? 'Yes' : 'No', p.left ? 'No' : 'Yes', p.amm]), [],
      head('Notes'), ...[...r.notes, ...TAX_NOTES].map((n) => [n]),
    ], [24, 16, 18, 14, 18, 18, 16, 16]),
    'Tax return': sheet(returnRows(list), [8, 40, 16, 16, 16, 16, 16]),
    Disposals: sheet([head('Date (UK)', 'Tax year', 'What was sold', 'Issuer', 'Pool', 'Amount', 'Value £', 'What it cost £', 'Gain or loss £'),
      ...list.map((d, i) => [day(d), d.year, d.kind === 'shares' ? `${d.name} pool shares` : d.name, d.issuer ?? '', d.pools.join(', '), num(d.amount), money(d.proceeds), money(d.cost),
        { f: `IF(OR(G${i + 2}="",H${i + 2}=""),"",ROUND(G${i + 2}-H${i + 2},2))`, v: d.gain, s: 'money' }])], [12, 10, 28, 38, 28, 18, 14, 16, 16], true),
    Joins: sheet([head('Date (UK)', 'Tax year', 'Pool', 'Coin', 'Issuer', 'Amount', 'Value £', 'Coins entitled to', 'Transaction'),
      ...coins('join').map((x) => [...start(x), num(x.entitled), link(x.hash)])], [12, 10, 22, 12, 38, 18, 14, 18, 100], true),
    Exits: sheet([head('Date (UK)', 'Tax year', 'Pool', 'Pool shares', 'Coins taken out £', 'Cost of shares £', 'Gain or loss £', 'Same day', 'Next 30 days', 'Average', 'Transaction'),
      ...r.rows.filter((x) => x.kind === 'leave').map((x) => [day(x), x.year, x.name, num(-x.shares), num(x.gbp, 'money'), num(x.cost, 'money'), num(x.gain, 'money'), num(x.matched?.sameDay), num(x.matched?.within30), num(x.matched?.average), link(x.hash)])], [12, 10, 22, 20, 18, 18, 16, 18, 18, 18, 100], true),
    'Coins received': sheet([head('Date (UK)', 'Tax year', 'Pool', 'Coin', 'Issuer', 'Amount', 'Value £', 'Transaction'),
      ...coins('leave').map((x) => [...start(x), link(x.hash)])], [12, 10, 22, 12, 38, 18, 14, 100], true),
  });
}
const TAX_NOTES = [
  'Joining a pool is treated as selling the coins that go in, and leaving as selling the pool shares, as in HMRC\'s examples CRYPTO61674 and CRYPTO61680. Whether that applies depends on the facts.',
  'Pool shares are matched to the same day first, then the next 30 days, then the average cost.',
  'A gain on joining needs what the coins cost. Enter it in the Disposals sheet, and the gain and the tax return figures fill in.',
  'Coins received on leaving are new purchases at the value shown.',
  'XRP is valued at the Kraken XRP/GBP daily close and the other coin at the pool\'s own rate a few seconds after the transaction. In a pool of two ordinary tokens, one is valued through its own XRP pool.',
  'In the summary, coins taken out, cost and gain leave out anything not worked out.',
  'Covers this wallet only. Network fees are not included.',
  'A record to check, not tax advice.',
];

function book(sheets) {
  const names = Object.keys(sheets);
  const xf = (numFmt, font, extra = '', inner = '') => `<xf numFmtId="${numFmt}" fontId="${font}" fillId="0" borderId="${extra}" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"${inner ? ' applyAlignment="1">' + inner + '</xf>' : '/>'}`;
  const files = {
    '[Content_Types].xml': `${X}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${X}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${X}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': `${X}<Relationships xmlns="${NS}/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${X}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><numFmts count="4"><numFmt numFmtId="164" formatCode="#,##0.00######"/><numFmt numFmtId="165" formatCode="#,##0.00;(#,##0.00)"/><numFmt numFmtId="166" formatCode="yyyy\\-mm\\-dd\\ hh:mm:ss"/><numFmt numFmtId="167" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"/><diagonal/></border><border><left/><right/><top style="thin"/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="13">${xf(49, 0, 0)}${xf(0, 1, 1)}${xf(164, 0, 0)}${xf(165, 0, 0)}${xf(10, 0, 0)}${xf(0, 2, 0)}${xf(0, 0, 0, '<alignment wrapText="1"/>')}${xf(3, 0, 0)}${xf(3, 1, 2)}${xf(0, 1, 1, '<alignment horizontal="right"/>')}${xf(166, 0, 0, '<alignment horizontal="left"/>')}${xf(167, 0, 0, '<alignment horizontal="left"/>')}${xf(164, 1, 2)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  };
  Object.values(sheets).forEach((xml, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = xml; });
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
}
