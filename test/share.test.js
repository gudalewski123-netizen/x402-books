import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBoard } from '../src/board.js';
import { frontPage } from '../src/share.js';
import { makePrices } from '../src/prices.js';
import { withServer, BUYER } from './helpers.js';

const A = 'rhWTXC2m2gGGA9WozUaoMm6kLAVPb1tcS3', LAST = Date.parse('2026-12-14'), DAY = 86_400_000, dates = [4, 3, 2, 1, 0].map((n) => new Date(LAST - n * 7 * DAY).toISOString().slice(0, 10));
const prices = makePrices(Array.from({ length: 60 }, (_, i) => [(LAST + (3 - i) * DAY) / 1000, 0, 0, 0, '1']));
// Each share's growth doubles at the end, and the price never moves. From the third Monday on, the pool had already grown by a quarter.
const board = (currency = 'ABC', pools) => makeBoard({ dates, pools: pools ?? [{ amm: A, coin: { currency, issuer: BUYER }, points: [[20000, 20000, 20000], [20000, 20000, 20000], [20000, 20000, 16000], [20000, 20000, 16000], [20000, 20000, 10000]] }] }, prices);
const tag = (html, name) => html.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)">`))?.[1];
const page = (u, q = '') => fetch(`${u}/${q}`).then((r) => r.text());

test('a shared link to a pool says what $1,000 became, from the date in the link', async () => {
  await withServer({ board: board(), publicUrl: 'https://x.example' }, async (u) => {
    const a = await page(u, `?pool=${A}&from=2026-11-16`); assert.equal(tag(a, 'og:title'), '$1,000 in the XRP/ABC pool became $2,000'); assert.equal(tag(a, 'og:description'), 'Put in on 16 November 2026 and read on 14 December 2026. Held as the same two coins, it became $1,000.');
    assert.equal(tag(await page(u, `?pool=${A}&from=2026-11-25`), 'og:title'), '$1,000 in the XRP/ABC pool became $1,600', 'the first reading on or after the date');
    assert.equal(tag(await page(u, `?pool=${A}&from=2099-01-01`), 'og:title'), '$1,000 in the XRP/ABC pool became $1,600', 'a date past the end uses the last start there is');
    assert.equal(tag(await page(u, `?pool=${A}`), 'og:title'), '$1,000 in the XRP/ABC pool became $2,000', 'no date means the longest period on the scoreboard, up to a year');
    assert.equal(tag(a, 'og:image'), 'https://x.example/preview.png'); assert.equal(tag(a, 'twitter:card'), 'summary_large_image'); assert.match(a, /scoreboard\.js/);
  });
});
test('any other link gets the ordinary words', async () => {
  await withServer({ board: board() }, async (u) => {
    for (const q of ['', '?pool=nope', `?pool=${A}&pool=${A}`, '?pool[a]=1', '?from=2026-11-16']) assert.equal(tag(await page(u, q), 'og:title'), 'Did XRPL pools beat holding?', q);
    const r = await fetch(`${u}/`); assert.equal(tag(await r.text(), 'og:image'), undefined, 'no picture without a public address'); assert.match(r.headers.get('content-type'), /text\/html/); assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  });
});
test('a coin name can\'t break out of the page', async () => {
  const currency = Buffer.from('"><script>&').toString('hex').padEnd(40, '0').toUpperCase();
  await withServer({ board: board(currency) }, async (u) => { const html = await page(u, `?pool=${A}`); assert.ok(!html.includes('"><script>&')); assert.match(tag(html, 'og:title'), /became \$2,000$/); });
  // Even if a name reached the page uncleaned, every character that means something in HTML is written as a number.
  const raw = board(), given = { table: raw.table, pool: (amm) => ({ ...raw.pool(amm), name: '"><b>&$1' }) };
  assert.equal(tag(frontPage(given, { pool: A }, null), 'og:title'), '$1,000 in the XRP/&#34;&#62;&#60;b&#62;&#38;$1 pool became $2,000');
});
test('a link to a pool with only one reading gets the ordinary words', async () => {
  await withServer({ board: board('ABC', [{ amm: A, coin: { currency: 'ABC', issuer: BUYER }, points: [null, null, null, null, [20000, 20000, 20000]] }]) }, async (u) => assert.equal(tag(await page(u, `?pool=${A}`), 'og:title'), 'Did XRPL pools beat holding?'));
});
test('the preview picture is there', async () => { await withServer({ board: board() }, async (u) => { const r = await fetch(`${u}/preview.png`); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); }); });
