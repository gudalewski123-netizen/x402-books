import test from 'node:test';
import assert from 'node:assert/strict';
import { point, between, worth } from '../public/pool-math.js';
import { ticks } from '../public/charts.js';

const near = (a, b, d = 1e-9) => assert.ok(Math.abs(a - b) < d, `${a} is not ${b}`);
test('a price that quarters with no fees leaves the pool 20% behind holding, and 25% in fees exactly makes that up', () => {
  const a = point(100, 100, 100), b = between(a, point(50, 200, 100)); near(b.fees, 0); near(b.moves, -0.2); near(b.versus, -0.2);
  const c = between(a, point(50, 200, 80)); near(c.fees, 0.25); near(c.moves, -0.2); near(c.versus, 0);
});
test('it makes no difference whether the token rose or fell', () => { const a = point(100, 100, 100); near(between(a, point(200, 50, 100)).moves, between(a, point(50, 200, 100)).moves); });
// $1,000 is 500 XRP and 500 tokens when both are $1. Later XRP is $2 and a token is a quarter of an XRP, 50 cents. The pool's 500 shares of
// coins have become 250 XRP and 1,000 tokens: $500 + $500. Held, they are 500 XRP and 500 tokens: $1,000 + $250. All XRP: $2,000.
test('what $1,000 became, worked out by hand', () => {
  const w = worth(1000, point(100, 100, 100), 1, point(50, 200, 100), 2); near(w.pool, 1000); near(w.held, 1250); near(w.xrp, 2000);
});
test('the dollars agree with the percentages', () => {
  const a = point(1234.5, 98765, 4321), b = point(777, 150000, 4000), w = worth(1000, a, 0.6, b, 2.2); near(w.pool / w.held - 1, between(a, b).versus);
});
test('chart scales use round numbers that cover the data', () => {
  assert.deepEqual(ticks(396.92, 1054), [200, 400, 600, 800, 1000, 1200]); assert.deepEqual(ticks(1000, 1000), [1000, 1000.2].slice(0, 1)); assert.deepEqual(ticks(-0.3, 0.1), [-0.3, -0.2, -0.1, 0, 0.1]);
  for (const [a, b] of [[0.0001, 0.0009], [3, 98765], [999.9, 1000.1]]) { const t = ticks(a, b); assert.ok(t[0] <= a && t.at(-1) >= b && t.length < 9, t.join()); }
});
