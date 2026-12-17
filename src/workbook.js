import { zipSync, strToU8 } from 'fflate';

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
    // Text is always an inline string, so nothing from the ledger can become a formula.
    return typeof o.v === 'number' ? `<c ${at}><v>${o.v}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${esc(o.v)}</t></is></c>`;
  };
  const pane = freeze ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
  return `${X}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>${pane}<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((r, n) => `<row r="${n + 1}">${r.map((c, i) => cell(c, n, i)).join('')}</row>`).join('')}</sheetData><pageSetup orientation="landscape" fitToHeight="0"/></worksheet>`;
}

const NUMERIC = new Set(['Payments', 'Amount', 'US dollars', 'Debit', 'Credit']);
const head = (...names) => names.map((v) => ({ v, s: NUMERIC.has(v) ? 'headNum' : 'head' }));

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
  const names = Object.keys(sheets);
  const xf = (numFmt, font, extra = '', inner = '') => `<xf numFmtId="${numFmt}" fontId="${font}" fillId="0" borderId="${extra}" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"${inner ? ' applyAlignment="1">' + inner + '</xf>' : '/>'}`;
  const files = {
    '[Content_Types].xml': `${X}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${X}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${X}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${X}<Relationships xmlns="${NS}/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${X}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><numFmts count="4"><numFmt numFmtId="164" formatCode="#,##0.00######"/><numFmt numFmtId="165" formatCode="#,##0.00;(#,##0.00)"/><numFmt numFmtId="166" formatCode="yyyy\\-mm\\-dd\\ hh:mm:ss"/><numFmt numFmtId="167" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"/><diagonal/></border><border><left/><right/><top style="thin"/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="13">${xf(49, 0, 0)}${xf(0, 1, 1)}${xf(164, 0, 0)}${xf(165, 0, 0)}${xf(10, 0, 0)}${xf(0, 2, 0)}${xf(0, 0, 0, '<alignment wrapText="1"/>')}${xf(3, 0, 0)}${xf(3, 1, 2)}${xf(0, 1, 1, '<alignment horizontal="right"/>')}${xf(166, 0, 0, '<alignment horizontal="left"/>')}${xf(167, 0, 0, '<alignment horizontal="left"/>')}${xf(164, 1, 2)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  };
  Object.values(sheets).forEach((xml, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = xml; });
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
}
