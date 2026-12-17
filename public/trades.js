// Reads the XRP trades in a file from an exchange, or in a list someone typed. Runs in the page, so the file is never sent anywhere.
import { ukDay } from './tax-form.js';

export const COLUMNS = 'Date, Type, XRP, Pounds';
const penny = (v) => Math.round(v * 100) / 100, tiny = (v) => Math.round(v * 1e8) / 1e8;
const number = (s) => { const t = String(s ?? '').replace(/[£$€,\s]/g, ''); return t === '' || !Number.isFinite(Number(t)) ? null : Number(t); };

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

/** A day written 2025-05-01 or 01/05/2025, with or without a time. `utc` means the time is UTC, so the day here can differ. */
function dayOf(text, utc) {
  const m = /^(\d{4})-(\d\d)-(\d\d)|^(\d\d?)\/(\d\d?)\/(\d{4})/.exec(text ?? ''); if (!m) return null;
  const [y, mo, d] = m[1] ? [m[1], m[2], m[3]] : [m[6], m[5].padStart(2, '0'), m[4].padStart(2, '0')], date = `${y}-${mo}-${d}`, at = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== date) return null; // such as 31 February
  const time = /[T ](\d\d?):(\d\d)/.exec(text.slice(m[0].length));
  return utc && time ? ukDay(`${date}T${time[1].padStart(2, '0')}:${time[2]}:00Z`) : date;
}

const asset = (s) => { const a = s.toUpperCase().replace(/\..*$/, ''); return /^[XZ][A-Z]{3}$/.test(a) ? a.slice(1) : a; }; // Kraken writes XXRP and ZGBP
function pairOf(s) {
  const p = s.toUpperCase(); if (p.includes('/')) return p.split('/').map(asset);
  const m = /^X?XRP(.+)$/.exec(p); if (m) return ['XRP', asset(m[1])];
  return /XRP$/.test(p) ? [p.replace(/X?XRP$/, ''), 'XRP'] : [p, ''];
}

// Each layout: how to know it from its headings, and how to read it. `add(id, day, units, pounds or null, fee)`; null pounds means the day's price.
const LAYOUTS = [
  { name: 'Kraken', has: ['ordertxid', 'pair', 'time', 'type', 'cost', 'fee', 'vol'], read(rows, add, skip) {
    for (const r of rows) {
      const [base, quote] = pairOf(r.pair), sign = { buy: 1, sell: -1 }[r.type.toLowerCase()], day = dayOf(r.time, true), cost = number(r.cost), fee = number(r.fee) ?? 0, vol = number(r.vol);
      if (base !== 'XRP' && quote !== 'XRP') skip.others++; else if (number(r.margin)) skip.margin++;
      else if (!sign || !day || !(cost >= 0) || !(vol > 0)) skip.unsure++;
      else if (base !== 'XRP') add(r.txid, day, -sign * cost - fee, null); // XRP was the money
      else if (quote === 'GBP') add(r.txid, day, sign * vol, sign > 0 ? cost + fee : cost, sign > 0 ? 0 : fee); else add(r.txid, day, sign * vol, null);
    }
  } },
  { name: 'Kraken', has: ['refid', 'time', 'type', 'asset', 'amount', 'fee'], read(rows, add, skip) {
    const byRef = new Map(); for (const r of rows) byRef.set(r.refid, [...byRef.get(r.refid) ?? [], r]);
    for (const [ref, list] of byRef) {
      const types = list.map((r) => r.type.toLowerCase()), sum = (name, k) => list.filter((r) => asset(r.asset) === name).reduce((t, r) => t + (number(r[k]) ?? NaN), 0), has = (name) => list.some((r) => asset(r.asset) === name);
      if (types.some((t) => /margin|rollover|settled/.test(t))) { skip.margin++; continue; }
      if (types.every((t) => /^(deposit|withdrawal|transfer)$/.test(t))) continue;
      if (!has('XRP')) { skip.others++; continue; }
      const units = sum('XRP', 'amount') - sum('XRP', 'fee'), day = dayOf(list[0].time, true);
      const kinds = new Set(list.map((r) => asset(r.asset)).filter((a) => a !== 'KFEE')); // a sweep of several coins has one price for them all
      if (!types.every((t) => /^(trade|spend|receive)$/.test(t)) || kinds.size > 2 || list.length < 2 || !day || !units) { skip.unsure++; continue; }
      if (has('GBP')) { const paid = Math.abs(sum('GBP', 'amount')), fee = sum('GBP', 'fee'); if (Number.isNaN(paid + fee)) skip.unsure++; else add(ref, day, units, units > 0 ? paid + fee : paid, units > 0 ? 0 : fee); } else add(ref, day, units, null);
    }
  } },
  { name: 'Coinbase', has: ['timestamp', 'transaction type', 'asset', 'quantity transacted', 'subtotal', 'notes'], read(rows, add, skip) {
    const once = new Set();
    for (const r of rows) {
      const k = (start) => r[Object.keys(r).find((n) => n.startsWith(start))], type = r['transaction type'].toLowerCase(), day = dayOf(r.timestamp, true), sub = number(r.subtotal), fee = Math.abs(number(k('fees')) ?? 0), inPounds = (k('price currency') ?? k('spot price currency')) === 'GBP';
      const total = number(k('total')); let sign = /buy$/.test(type) ? 1 : /sell$/.test(type) ? -1 : 0, n = Math.abs(number(r['quantity transacted']) ?? 0), cost = -1;
      if (type === 'convert') {
        const m = /converted ([\d.,]+) (\S+) to ([\d.,]+) (\S+)/i.exec(r.notes); if (!m) { if (r.asset === 'XRP') skip.unsure++; else skip.others++; continue; }
        if (m[2] !== 'XRP' && m[4] !== 'XRP') { skip.others++; continue; }
        const both = `${r.timestamp} ${r.notes}`; if (once.has(both)) continue; // a file can have one row for each coin
        once.add(both); sign = m[4] === 'XRP' ? 1 : -1; n = number(sign > 0 ? m[3] : m[1]) ?? 0;
      } else if (r.asset !== 'XRP') { skip.others++; continue; }
      if (/^(send|receive|deposit|withdrawal|.*transfer.*)$/.test(type)) continue;
      if (!sign || !day || !n || sub === null) { skip.unsure++; continue; }
      cost = sign > 0 ? Math.abs(total ?? Math.abs(sub) + fee) : Math.abs(sub);
      add(r.id ?? null, day, sign * n, inPounds ? cost : null, sign < 0 && type !== 'convert' ? fee : 0, Object.values(r).join('|'));
    }
  } },
  { name: 'Your list', has: ['date', 'type', 'xrp', 'pounds'], read(rows, add, skip) {
    for (const r of rows) {
      const sign = /^(buy|bought)$/i.test(r.type) ? 1 : /^(sell|sold)$/i.test(r.type) ? -1 : 0, day = dayOf(r.date, false), n = number(r.xrp), paid = number(r.pounds), fee = number(r.fee) ?? 0;
      if (!sign || !day || !(n > 0) || !(paid >= 0) || paid === null || fee < 0) skip.unsure++; else add(null, day, sign * n, sign > 0 ? paid + fee : paid, sign > 0 ? 0 : fee, Object.values(r).join('|'));
    }
  } },
];

/**
 * @param priceOn what one XRP was worth in pounds on a day, or null. Used for trades that weren't in pounds.
 * @returns { name, trades: [{ id, day, units (minus for sold), gbp, fee }], atDayPrice, others, margin, unsure }. What was paid includes the fee.
 * What was received doesn't have it taken off, and `fee` says what it was. The last three count rows left out.
 */
export function readTrades(text, priceOn) {
  const all = cells(text), simple = (r) => r.map((c) => c.toLowerCase()); let found = null;
  for (let i = 0; i < Math.min(all.length, 20) && !found; i++) { const names = simple(all[i]), layout = LAYOUTS.find((l) => l.has.every((h) => names.includes(h))); if (layout) found = { layout, names, rows: all.slice(i + 1) }; }
  if (!found) throw new Error(`That file isn't one this page knows. It reads Kraken's trades or ledger export, Coinbase's transaction history, or a list saved as CSV with the headings ${COLUMNS}.`);
  const trades = [], skip = { others: 0, margin: 0, unsure: 0 }, times = new Map(); let atDayPrice = 0;
  const add = (id, day, units, gbp, fee = 0, row = '') => {
    if (gbp === null) { atDayPrice++; const each = priceOn(day); gbp = each === null ? null : Math.abs(units) * each; }
    const n = (times.get(row) ?? 0) + 1; if (!id) times.set(row, n); // the same row twice in one file is two trades
    trades.push({ id: `${found.layout.name} ${id ?? `${row} #${n}`}`, day, units: tiny(units), gbp: gbp === null ? null : penny(gbp), fee: penny(fee) });
  };
  found.layout.read(found.rows.map((r) => Object.fromEntries(found.names.map((n, i) => [n, r[i] ?? '']))), add, skip);
  return { name: found.layout.name, trades: trades.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)), atDayPrice, ...skip };
}
