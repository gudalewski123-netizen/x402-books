// Reads the XRP trades in a file from an exchange, or in a list someone typed, in pounds for the UK page, or in dollars, euro or rupees for the
// others, which also want withdrawals and deposits. Runs in the page, so the file is never sent anywhere.
import { ukDay } from './tax-form.js';

export const COLUMNS = 'Date, Type, XRP, Pounds', US_COLUMNS = 'Date, Type, XRP, Dollars', EU_COLUMNS = 'Date, Type, XRP, Euro', IN_COLUMNS = 'Date, Type, XRP, Rupees', JP_COLUMNS = 'Date, Type, XRP, Yen';
const moneyColumn = (m) => ({ EUR: 'euro', INR: 'rupees', JPY: 'yen' })[m.cur] ?? 'dollars';
const penny = (v) => Math.round(v * 100) / 100, tiny = (v) => Math.round(v * 1e8) / 1e8;
const number = (s) => { const t = String(s ?? '').replace(/[£$€₹¥￥,\s]/g, ''); return t === '' || !Number.isFinite(Number(t)) ? null : Number(t); };

function cells(text) {
  const t = text.replace(/^﻿/, ''), first = t.slice(0, 4000), mark = [',', ';', '\t'].map((m) => [m, first.split(m).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c !== '"') cell += c; else if (t[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true; else if (c === mark) { rows.at(-1).push(cell.trim()); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.trim()); cell = ''; rows.push([]); } else cell += c;
  }
  rows.at(-1).push(cell.trim());
  return rows.filter((r) => r.some(Boolean));
}

/** A day written 2025-05-01, or 01/05/2025 in the UK and 05/01/2025 in the US, and the time after it if there is one. */
function dateOf(text, us) {
  const m = /^(\d{4})-(\d\d)-(\d\d)|^(\d\d?)\/(\d\d?)\/(\d{4})/.exec(text ?? ''); if (!m) return null;
  const [first, second] = us ? [m[4], m[5]] : [m[5], m[4]], [y, mo, d] = m[1] ? [m[1], m[2], m[3]] : [m[6], first?.padStart(2, '0'), second?.padStart(2, '0')], date = `${y}-${mo}-${d}`, at = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== date) return null; // such as 31 February
  const time = /[T ](\d\d?):(\d\d)(?::(\d\d))?/.exec(text.slice(m[0].length));
  return { date, time: time && `${time[1].padStart(2, '0')}:${time[2]}:${time[3] ?? '00'}` };
}
/** The UK day. `utc` means the time is UTC, so the day here can differ. */
function dayOf(text, utc) { const d = dateOf(text, false); return d && (utc && d.time ? ukDay(`${d.date}T${d.time}Z`) : d.date); }
/** The moment, in UTC. Without a time it is noon in New York, and `loose` says it could be any time that day. */
function stampOf(text, utc) { const d = dateOf(text, true); return d && (utc && d.time ? { at: `${d.date}T${d.time}Z`, loose: false } : { at: `${d.date}T17:00:00Z`, loose: true }); }
const ADDRESS = /\b(r[1-9A-HJ-NP-Za-km-z]{24,34})\b/;

const asset = (s) => { const a = s.toUpperCase().replace(/\..*$/, ''); return /^[XZ][A-Z]{3}$/.test(a) ? a.slice(1) : a; }; // Kraken writes XXRP and ZGBP
function pairOf(s) {
  const p = s.toUpperCase(); if (p.includes('/')) return p.split('/').map(asset);
  const m = /^X?XRP(.+)$/.exec(p); if (m) return ['XRP', asset(m[1])];
  return /XRP$/.test(p) ? [p.replace(/X?XRP$/, ''), 'XRP'] : [p, ''];
}

// Each layout: how to know it from its headings, and how to read it. `add(id, day, units, money or null, fee)`; null money means the day's price.
// `m` is the mode: its currency, `when` for a day or a moment, `moved(kind, id, when, units, fee, to)` for XRP withdrawn or deposited, and `us`.
const layouts = (m) => [
  { name: 'Kraken', has: ['ordertxid', 'pair', 'time', 'type', 'cost', 'fee', 'vol'], read(rows, add, skip) {
    for (const r of rows) {
      const [base, quote] = pairOf(r.pair), sign = { buy: 1, sell: -1 }[r.type.toLowerCase()], day = m.when(r.time, true), cost = number(r.cost), fee = number(r.fee) ?? 0, vol = number(r.vol);
      if (base !== 'XRP' && quote !== 'XRP') skip.others++; else if (number(r.margin)) skip.margin++;
      else if (!sign || !day || !(cost >= 0) || !(vol > 0)) skip.unsure++;
      else if (base !== 'XRP') add(r.txid, day, -sign * cost - fee, null); // XRP was the money
      else if (quote === m.cur) add(r.txid, day, sign * vol, sign > 0 ? cost + fee : cost, sign > 0 ? 0 : fee); else add(r.txid, day, sign * vol, null);
    }
  } },
  { name: 'Kraken', has: ['refid', 'time', 'type', 'asset', 'amount', 'fee'], read(rows, add, skip) {
    const byRef = new Map(); for (const r of rows) byRef.set(r.refid, [...byRef.get(r.refid) ?? [], r]);
    for (const [ref, list] of byRef) {
      const types = list.map((r) => r.type.toLowerCase()), sum = (name, k) => list.filter((r) => asset(r.asset) === name).reduce((t, r) => t + (number(r[k]) ?? NaN), 0), has = (name) => list.some((r) => asset(r.asset) === name);
      if (types.some((t) => /margin|rollover|settled/.test(t))) { skip.margin++; continue; }
      if (types.every((t) => /^(deposit|withdrawal|transfer)$/.test(t))) {
        for (const r of list) { const n = number(r.amount), when = m.when(r.time, true); if (asset(r.asset) === 'XRP' && /^(deposit|withdrawal)$/.test(r.type.toLowerCase()) && n && when) m.moved(n < 0 ? 'out' : 'in', ref, when, Math.abs(n), number(r.fee) ?? 0); }
        continue;
      }
      if (!has('XRP')) { skip.others++; continue; }
      const units = sum('XRP', 'amount') - sum('XRP', 'fee'), day = m.when(list[0].time, true);
      const kinds = new Set(list.map((r) => asset(r.asset)).filter((a) => a !== 'KFEE')); // a sweep of several coins has one price for them all
      if (!types.every((t) => /^(trade|spend|receive)$/.test(t)) || kinds.size > 2 || list.length < 2 || !day || !units) { skip.unsure++; continue; }
      if (has(m.cur)) { const paid = Math.abs(sum(m.cur, 'amount')), fee = sum(m.cur, 'fee'); if (Number.isNaN(paid + fee)) skip.unsure++; else add(ref, day, units, units > 0 ? paid + fee : paid, units > 0 ? 0 : fee); } else add(ref, day, units, null);
    }
  } },
  { name: 'Coinbase', has: ['timestamp', 'transaction type', 'asset', 'quantity transacted', 'subtotal', 'notes'], read(rows, add, skip) {
    const once = new Set();
    for (const r of rows) {
      const k = (start) => r[Object.keys(r).find((n) => n.startsWith(start))], type = r['transaction type'].toLowerCase(), day = m.when(r.timestamp, true), sub = number(r.subtotal), fee = Math.abs(number(k('fees')) ?? 0), inPounds = (k('price currency') ?? k('spot price currency')) === m.cur;
      const total = number(k('total')); let sign = /buy$/.test(type) || (m.us && /income|reward/.test(type)) ? 1 : /sell$/.test(type) ? -1 : 0, n = Math.abs(number(r['quantity transacted']) ?? 0), cost = -1;
      if (type === 'convert') {
        const m = /converted ([\d.,]+) (\S+) to ([\d.,]+) (\S+)/i.exec(r.notes); if (!m) { if (r.asset === 'XRP') skip.unsure++; else skip.others++; continue; }
        if (m[2] !== 'XRP' && m[4] !== 'XRP') { skip.others++; continue; }
        const both = `${r.timestamp} ${r.notes}`; if (once.has(both)) continue; // a file can have one row for each coin
        once.add(both); sign = m[4] === 'XRP' ? 1 : -1; n = number(sign > 0 ? m[3] : m[1]) ?? 0;
      } else if (r.asset !== 'XRP') { skip.others++; continue; }
      if (/^(send|receive|deposit|withdrawal|.*transfer.*)$/.test(type)) { if (/^(send|receive|deposit|withdrawal)$/.test(type) && n && day) m.moved(/^(send|withdrawal)$/.test(type) ? 'out' : 'in', r.id ?? null, day, n, 0, ADDRESS.exec(r.notes ?? '')?.[1], Object.values(r).join('|')); continue; }
      if (!sign || !day || !n || sub === null) { skip.unsure++; continue; }
      cost = sign > 0 ? Math.abs(total ?? Math.abs(sub) + fee) : Math.abs(sub);
      add(r.id ?? null, day, sign * n, inPounds ? cost : null, sign < 0 && type !== 'convert' ? fee : 0, Object.values(r).join('|'));
    }
  } },
  { name: 'Your list', only: 'uk', has: ['date', 'type', 'xrp', 'pounds'], read(rows, add, skip) {
    for (const r of rows) {
      const sign = /^(buy|bought)$/i.test(r.type) ? 1 : /^(sell|sold)$/i.test(r.type) ? -1 : 0, day = dayOf(r.date, false), n = number(r.xrp), paid = number(r.pounds), fee = number(r.fee) ?? 0;
      if (!sign || !day || !(n > 0) || !(paid >= 0) || paid === null || fee < 0) skip.unsure++; else add(null, day, sign * n, sign > 0 ? paid + fee : paid, sign > 0 ? 0 : fee, Object.values(r).join('|'));
    }
  } },
  { name: 'Your list', only: 'us', has: ['date', 'type', 'xrp', moneyColumn(m)], read(rows, add, skip) {
    for (const r of rows) {
      const type = r.type.toLowerCase(), sign = /^(buy|bought)$/.test(type) ? 1 : /^(sell|sold)$/.test(type) ? -1 : 0, moved = /^(withdrawal|withdraw|withdrawn|sent|send)$/.test(type) ? 'out' : /^(deposit|deposited|received|receive)$/.test(type) ? 'in' : null;
      const when = m.when(r.date, false), n = number(r.xrp), paid = number(r[moneyColumn(m)]), fee = number(r.fee) ?? 0, row = Object.values(r).join('|');
      if (!when || !(n > 0) || fee < 0 || (!moved && (!sign || paid === null || !(paid >= 0)))) skip.unsure++;
      else if (moved) m.moved(moved, null, when, n, fee, ADDRESS.exec(r.to ?? '')?.[1], row); else add(null, when, sign * n, sign > 0 ? paid + fee : paid, sign > 0 ? 0 : fee, row);
    }
  } },
];

function read(text, mode, start) {
  const all = cells(text), simple = (r) => r.map((c) => c.toLowerCase()), list = layouts(mode).filter((l) => !l.only || l.only === (mode.us ? 'us' : 'uk')); let found = null;
  for (let i = 0; i < Math.min(all.length, 20) && !found; i++) { const names = simple(all[i]), layout = list.find((l) => l.has.every((h) => names.includes(h))); if (layout) found = { layout, names, rows: all.slice(i + 1) }; }
  if (!found) throw new Error(`That file isn't one this page knows. It reads Kraken's trades or ledger export, Coinbase's transaction history, or a list saved as CSV with the headings ${mode.us ? ({ EUR: EU_COLUMNS, INR: IN_COLUMNS, JPY: JP_COLUMNS })[mode.cur] ?? US_COLUMNS : COLUMNS}.`);
  const skip = { others: 0, margin: 0, unsure: 0 }, times = new Map();
  const id = (given, row) => { if (given) return `${found.layout.name} ${given}`; const n = (times.get(row) ?? 0) + 1; times.set(row, n); return `${found.layout.name} ${row} #${n}`; }; // the same row twice in one file is two
  start(found.layout.name, id);
  found.layout.read(found.rows.map((r) => Object.fromEntries(found.names.map((n, i) => [n, r[i] ?? '']))), mode.add, skip);
  return { name: found.layout.name, ...skip };
}

/**
 * @param priceOn what one XRP was worth in pounds on a day, or null. Used for trades that weren't in pounds.
 * @returns { name, trades: [{ id, day, units (minus for sold), gbp, fee }], atDayPrice, others, margin, unsure }. What was paid includes the fee.
 * What was received doesn't have it taken off, and `fee` says what it was. The last three count rows left out.
 */
export function readTrades(text, priceOn) {
  const trades = []; let atDayPrice = 0, named;
  const add = (given, day, units, gbp, fee = 0, row = '') => {
    if (gbp === null) { atDayPrice++; const each = priceOn(day); gbp = each === null ? null : Math.abs(units) * each; }
    trades.push({ id: named(given, row), day, units: tiny(units), gbp: gbp === null ? null : penny(gbp), fee: penny(fee) });
  };
  const r = read(text, { cur: 'GBP', when: dayOf, moved: () => {}, add }, (_name, id) => { named = id; });
  return { ...r, trades: trades.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)), atDayPrice };
}

/**
 * The US page's reading: every XRP purchase, sale, withdrawal and deposit, in dollars and to the second where the file gives the time.
 * @param priceOn what one XRP was worth in dollars on a UTC day, or null
 * @param cur the money: USD, CAD for the Canada page, EUR for the Irish, Spanish and German ones, where a typed list has a Euro column, INR
 *   for the Indian one, where it has a Rupees column, or JPY for the Japanese one, where it has a Yen column. All but USD and CAD only take
 *   days written 2025-05-01 in a typed list
 * @returns { name, rows: [{ id, at, loose, kind: 'buy' | 'sell' | 'out' | 'in', units, usd, fee, feeUsd, to }], atDayPrice, others, margin, unsure }.
 * A purchase's dollars include its fee and a sale's have it taken off. `fee` is XRP an exchange kept from a withdrawal, and `feeUsd` its value.
 */
export function readUsMoves(text, priceOn, { cur = 'USD', iso = false } = {}) {
  const rows = []; let atDayPrice = 0, named;
  const value = (units, stamp) => { const each = priceOn(stamp.at.slice(0, 10)); return each === null ? null : penny(units * each); };
  const add = (given, stamp, units, usd, fee = 0, row = '') => {
    if (usd === null) atDayPrice++;
    const n = Math.abs(units), money = usd === null ? value(n, stamp) : penny(units < 0 ? usd - fee : usd);
    rows.push({ id: named(given, row), ...stamp, kind: units > 0 ? 'buy' : 'sell', units: tiny(n), usd: money, fee: 0, feeUsd: 0 });
  };
  const moved = (kind, given, stamp, units, fee = 0, to = undefined, row = '') => rows.push({ id: named(given, row), ...stamp, kind, units: tiny(units), usd: null, fee: tiny(fee), feeUsd: fee ? value(fee, stamp) : 0, ...(to ? { to } : {}) });
  const when = iso ? (s, utc) => (utc || /^\d{4}-/.test(s ?? '') ? stampOf(s, utc) : null) : stampOf;
  const r = read(text, { cur, when, moved, add, us: true }, (_name, id) => { named = id; });
  return { ...r, rows: rows.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)), atDayPrice };
}
