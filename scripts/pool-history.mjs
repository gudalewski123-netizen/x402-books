// Saves each listed pool's coins and shares as every Monday began (UTC) in src/pool-history.json. It only reads the public ledger.
//   node scripts/pool-history.mjs found.json     found.json is a list of pool addresses to add to those already saved
// Run it again at any time: it only asks for what isn't saved yet, and it saves as it goes.
import { readFileSync, writeFileSync } from 'node:fs';
import { Client } from 'xrpl';
import { ledgerAt, stateAt } from '../src/board.js';
import { readPool } from '../src/pools.js';

const FIRST = Date.parse('2024-04-01'), WEEK = 7 * 86_400_000, FILE = new URL('../src/pool-history.json', import.meta.url), EACH_SERVER = 4;
const load = (f, other) => { try { return JSON.parse(readFileSync(f)); } catch (e) { if (e.code === 'ENOENT' && other) return other; throw e; } };
const old = load(FILE, { dates: [], pools: [] }), dates = [];
for (let t = FIRST; t <= Date.now(); t += WEEK) dates.push(new Date(t).toISOString().slice(0, 10));
const kept = new Map(old.pools.map((p) => [p.amm, p])), all = [...new Set([...kept.keys(), ...(process.argv[2] ? load(process.argv[2]) : [])])];

const servers = await Promise.all(['wss://s1.ripple.com', 'wss://s2.ripple.com'].map(async (u) => { const c = new Client(u, { timeout: 30_000 }); await c.connect(); return c; }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Public servers say slowDown when asked too fast, so every refusal is followed by a longer wait.
const caller = (first) => async (command, p) => {
  let error;
  for (let i = 0; i < 12; i++) {
    const c = servers[(first + i) % servers.length];
    try { if (!c.isConnected()) await c.connect(); return (await c.request({ command, ...p })).result; } catch (e) { error = e.data?.error ?? e.message; }
    if (error === 'actNotFound' || error === 'actMalformed') return { error };
    await wait(Math.min(1000 * 2 ** i, 30_000));
  }
  return { error };
};
const call = caller(0), ledgers = [];
for (const d of dates) ledgers.push(await ledgerAt(call, d));
console.log(dates.length, 'Mondays,', all.length, 'pools');

const short = (s) => s && s.map((v) => Number(v.toPrecision(8)));
const save = () => writeFileSync(FILE, `{"dates":${JSON.stringify(dates)},"pools":[\n${[...kept.values()].sort((a, b) => (a.amm < b.amm ? -1 : 1)).map((p) => JSON.stringify(p)).join(',\n')}\n]}\n`);
const todo = all.filter((a) => (kept.get(a)?.points.length ?? 0) < dates.length), left = [];
let done = 0;
await Promise.all(Array.from({ length: EACH_SERVER * servers.length }, async (_, n) => {
  const ask = caller(n);
  for (let amm; (amm = todo.shift());) {
    const had = kept.get(amm), points = had ? [...old.dates.map((d, i) => [d, had.points[i]]).filter(([d]) => dates.includes(d)).map(([, s]) => s)] : [];
    let coin = had?.coin;
    try {
      const look = async (m, p) => { const r = await ask(m, p); if (r.amm && !coin) coin = readPool(r.amm).coins.find((c) => c.issuer); return r; };
      for (let i = points.length; i < dates.length; i++) points.push(short(await stateAt(look, amm, ledgers[i])));
      if (points.some(Boolean)) kept.set(amm, { amm, coin, points }); else left.push([amm, 'no readings']);
    } catch (e) { left.push([amm, e.message]); }
    if (++done % 10 === 0) { save(); console.log(done, 'done,', todo.length, 'to go'); }
  }
}));
save();
console.log(kept.size, 'pools saved. Not saved:', left.length ? left : 'none');
await Promise.all(servers.map((c) => c.disconnect()));
