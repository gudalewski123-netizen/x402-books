// Writes Excel files. Used by the server, and by the swaps page, so that what someone types there never leaves their computer.
import { boxes } from './tax-form.js';

const esc = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const col = (i) => String.fromCharCode(65 + i);
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'http://schemas.openxmlformats.org';
// style ids, in the order they appear in styles.xml
const S = { text: 0, head: 1, amount: 2, money: 3, percent: 4, title: 5, wrap: 6, int: 7, total: 8, headNum: 9, dateTime: 10, date: 11, totalAmount: 12, usDate: 13, totalMoney: 14 };

export const num = (v, s = 'amount') => (v === null || v === undefined || v === '' ? '' : { v: Number(v), s });
export const when = (iso) => iso.slice(0, 19).replace('T', ' ');
// Excel counts days from 1899-12-30, so these sort and filter as real dates.
export const serial = (iso, s) => ({ v: Date.parse(iso) / 86_400_000 + 25_569, s });

export function sheet(rows, widths, freeze) {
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
export const head = (...names) => names.map((v) => ({ v, s: NUMERIC.has(v) || /[£$₹]/.test(v) ? 'headNum' : 'head' }));

const COSTS = 'Costs still to enter', VALUES = 'Values still to enter';
/** The cryptoasset boxes of the UK capital gains form, one column a year, added up from the Disposals sheet so they follow what is typed there. */
export function returnRows(list, covers = 'Only what this wallet did in XRPL pools. Add anything else you sold, swapped or spent.') {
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
    [{ v: 'Figures for your tax return', s: 'title' }], [covers],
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

/** Puts sheets into one Excel file. `zip` is fflate's zipSync, handed in because the server and the page load it from different places. */
export function book(sheets, zip) {
  const names = Object.keys(sheets);
  const xf = (numFmt, font, extra = '', inner = '') => `<xf numFmtId="${numFmt}" fontId="${font}" fillId="0" borderId="${extra}" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"${inner ? ' applyAlignment="1">' + inner + '</xf>' : '/>'}`;
  const files = {
    '[Content_Types].xml': `${X}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${X}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${X}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': `${X}<Relationships xmlns="${NS}/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${X}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><numFmts count="5"><numFmt numFmtId="164" formatCode="#,##0.00######"/><numFmt numFmtId="165" formatCode="#,##0.00;(#,##0.00)"/><numFmt numFmtId="166" formatCode="yyyy\\-mm\\-dd\\ hh:mm:ss"/><numFmt numFmtId="167" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="168" formatCode="mm/dd/yyyy"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"/><diagonal/></border><border><left/><right/><top style="thin"/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="15">${xf(49, 0, 0)}${xf(0, 1, 1)}${xf(164, 0, 0)}${xf(165, 0, 0)}${xf(10, 0, 0)}${xf(0, 2, 0)}${xf(0, 0, 0, '<alignment wrapText="1"/>')}${xf(3, 0, 0)}${xf(3, 1, 2)}${xf(0, 1, 1, '<alignment horizontal="right"/>')}${xf(166, 0, 0, '<alignment horizontal="left"/>')}${xf(167, 0, 0, '<alignment horizontal="left"/>')}${xf(164, 1, 2)}${xf(168, 0, 0, '<alignment horizontal="left"/>')}${xf(165, 1, 2)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  };
  Object.values(sheets).forEach((xml, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = xml; });
  return zip(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new TextEncoder().encode(v)])));
}
