import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadPrices, makePrices } from '../src/prices.js';

const row = (day, close) => [Date.parse(day) / 1000, 0, 0, 0, String(close)], TODAY = '2026-12-16';
test('an official dollar is turned into pounds at that day\'s rate', () => {
  const p = makePrices([row(TODAY, 0.75)], [row(TODAY, 0.6)]); assert.equal(p.gbp('XRP', 10, TODAY).toNumber(), 6); assert.equal(p.gbp('RLUSD', 10, TODAY).toNumber(), 8); assert.equal(p.gbp('USDC', 10, '2026-12-15'), null); assert.equal(p.gbp('FUZZY', 10, TODAY), null);
});
test('days before the live feed starts come from the saved file, and the live feed wins where both have a day', () => {
  const p = makePrices([row(TODAY, 2)], [row(TODAY, 1)], { '2024-03-22': [0.6, 0.5], [TODAY]: [9, 9] }); assert.equal(p.gbp('XRP', 1, '2024-03-22').toNumber(), 0.5); assert.equal(p.usd('XRP', 1, '2024-03-22').toNumber(), 0.6); assert.equal(p.gbp('XRP', 1, TODAY).toNumber(), 1);
});
test('the saved file has dollars for every day since 2017, and pounds too since pools began', () => {
  const old = JSON.parse(readFileSync(new URL('../src/old-prices.json', import.meta.url))), days = Object.keys(old).sort();
  assert.equal(days[0], '2017-01-01'); assert.ok(days.at(-1) >= '2026-12-01'); assert.equal(days.length, (Date.parse(days.at(-1)) - Date.parse(days[0])) / 86_400_000 + 1, 'no gaps');
  for (const [d, [usd, gbp]] of Object.entries(old)) if (d < '2024-03-01') assert.ok(usd > 0.005 && usd < 3.5 && gbp === null, d); else assert.ok(usd > 0.2 && usd < 5 && usd / gbp > 1.15 && usd / gbp < 1.45, d);
});
test('a day with dollars but no pounds is left out of the pounds, not called nothing', () => {
  const p = makePrices([], [], { '2018-01-01': [2.04, null], '2024-03-22': [0.6, 0.5] }); assert.equal(p.usd('XRP', 1, '2018-01-01').toNumber(), 2.04); assert.equal(p.gbp('XRP', 1, '2018-01-01'), null); assert.equal(p.gbp('RLUSD', 1, '2018-01-01'), null); assert.deepEqual(p.pounds(), { '2024-03-22': 0.5 });
});
test('one price feed failing doesn\'t take the other down, and it is asked again next time', async () => {
  let down = true; const asked = [], feed = async (url) => { const pair = url.match(/pair=(\w+)/)[1]; asked.push(pair); if (pair === 'XRPGBP' && down) throw new Error('no'); return { json: async () => ({ result: { last: 1, [pair]: [row('2030-01-01', pair === 'XRPUSD' ? 2 : 1)] } }) }; };
  const first = await loadPrices(feed); assert.equal(first.usd('XRP', 1, '2030-01-01').toNumber(), 2); assert.equal(first.gbp('XRP', 1, '2030-01-01'), null); assert.ok(first.gbp('XRP', 1, '2024-03-22'), 'saved days still work');
  down = false; const second = await loadPrices(feed); assert.equal(second.gbp('XRP', 1, '2030-01-01').toNumber(), 1); assert.deepEqual(asked, ['XRPUSD', 'XRPGBP', 'XRPGBP']);
});
