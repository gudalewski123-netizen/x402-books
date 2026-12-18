import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBoard } from '../src/board.js';
import { poolPage } from '../src/pool-page.js';
import { makePrices } from '../src/prices.js';
import { usage } from '../src/usage.js';
import { withServer, BUYER, ME } from './helpers.js';

const A = 'rhWTXC2m2gGGA9WozUaoMm6kLAVPb1tcS3', SMALL = 'rM7cHVPfhe9yxQNk2kDNBEQqoQmMcQGPWE', GONE = 'r9zeQhjj3scQFDRriCJpMjDtW6eWjWnp6M', NEW = 'rQBeAghWHEwWvKShryBSa5yR3VRX9oyQ5T', LAST = Date.parse('2026-12-14'), DAY = 86_400_000, SITE = 'https://x.example';
const dates = Array.from({ length: 14 }, (_, i) => new Date(LAST - (13 - i) * 7 * DAY).toISOString().slice(0, 10)), coin = (currency) => ({ currency, issuer: BUYER });
const prices = makePrices(Array.from({ length: 130 }, (_, i) => [(LAST + (3 - i) * DAY) / 1000, 0, 0, 0, '2'])), fill = (f) => dates.map((_, i) => f(i));
// A: grew by a quarter 13 weeks ago to now, with the token falling to a quarter of its price in the last week, so it ended level. SMALL never held 10,000 XRP. GONE closed. NEW has one reading.
const board = (name = 'ABC') => makeBoard({ dates, pools: [
  { amm: A, coin: coin(name), points: fill((i) => (i < 13 ? [40000, 40000, 40000] : [20000, 80000, 32000])) }, { amm: SMALL, coin: coin('SML'), points: fill((i) => [500, 500, i < 5 ? 500 : 400]) },
  { amm: GONE, coin: coin('GON'), points: fill((i) => (i < 12 ? [30000, 30000, 30000] : null)) }, { amm: NEW, coin: coin('NEW'), points: fill((i) => (i < 13 ? null : [50000, 1, 1])) } ] }, prices);
const get = async (u, path) => { const r = await fetch(u + path, { redirect: 'manual' }); return { status: r.status, type: r.headers.get('content-type'), text: await r.text() }; };
const words = (html) => html.replace(/<head>.*<\/head>/s, '').replace(/<[^>]*>/g, ' ').replace(/&#39;/g, '\'').replace(/\s+/g, ' ');

test('a pool\'s page says what happened in plain words that need no scripts', async () => {
  await withServer({ board: board(), publicUrl: SITE }, async (u) => {
    const { status, type, text } = await get(u, `/pool/${A}`), w = words(text); assert.equal(status, 200); assert.match(type, /text\/html/); assert.ok(!text.includes('<script'));
    assert.match(text, /<title>XRP\/ABC pool: did it beat holding\? x402 Books<\/title>/); assert.match(text, /<h1>Did the XRP\/ABC pool beat holding\?<\/h1>/);
    assert.ok(w.includes('Over the past 3 months it came out about level. $1,000 became $625 in the pool, against $625 held as the same two coins and $1,000 kept in XRP.'), w);
    assert.ok(w.includes('4 weeks +25.0% -20.0% 0.0% $625.00 $625.00')); assert.ok(w.includes('3 months +25.0% -20.0% 0.0%')); assert.ok(w.includes('20,000 XRP'));
    assert.ok(text.includes(`<link rel="canonical" href="${SITE}/pool/${A}">`)); assert.ok(text.includes(`href="/?pool=${A}&#38;from=2026-09-14"`)); assert.ok(text.includes(`https://livenet.xrpl.org/accounts/${BUYER}`)); assert.ok(!text.includes('noindex'));
    assert.match(text, /<meta name="description" content="Over the past 3 months it came out about level\./); assert.match(text, /og:image" content="https:\/\/x\.example\/preview\.png"/);
  });
});
test('it says plainly which way a pool went', () => {
  const at = (shares) => words(poolPage(makeBoard({ dates, pools: [{ amm: A, coin: coin('ABC'), points: fill((i) => [40000, 40000, i < 13 ? 40000 : shares]) }] }, prices), A, SITE));
  assert.ok(at(32000).includes('Over the past 3 months, yes. $1,000 became $1,250')); assert.ok(at(50000).includes('Over the past 3 months, no. $1,000 became $800'));
});
test('a pool younger than a period isn\'t given a result for it, and its size is in dollars too', () => {
  const w = words(poolPage(makeBoard({ dates, pools: [{ amm: A, coin: coin('ABC'), points: fill((i) => (i < 6 ? null : [40000, 40000, 40000])) }] }, prices), A, SITE));
  assert.ok(!w.includes('3 months +') && !w.includes('3 months 0.0%'), w); assert.ok(w.includes('4 weeks 0.0%')); assert.ok(w.includes('Since 26 October 2026 0.0%')); assert.ok(w.includes('It holds 40,000 XRP and a matching value of ABC, worth about $160,000 together.'));
});
test('a small pool\'s page works but asks not to be listed, and a closed one says it closed', async () => {
  await withServer({ board: board(), publicUrl: SITE }, async (u) => {
    assert.ok((await get(u, `/pool/${SMALL}`)).text.includes('<meta name="robots" content="noindex">'));
    const { text } = await get(u, `/pool/${GONE}`); assert.ok(words(text).includes('This pool has closed. The last reading was on 30 November 2026.')); assert.ok(!words(text).includes('It holds')); assert.equal(board().table().list.find((p) => p.amm === GONE).holds, null); assert.ok(words(text).includes('Over the 11 weeks to then it came out about level.'), words(text));
  });
});
test('a pool it doesn\'t know, or has read only once, gets a page saying so', async () => {
  await withServer({ board: board() }, async (u) => { for (const p of [ME, NEW, 'x%3Cb%3E']) { const r = await get(u, `/pool/${p}`); assert.equal(r.status, 404, p); assert.ok(!r.text.includes('<b>')); assert.match(words(r.text), /isn't on the scoreboard/); } });
});
test('an address that can\'t be read is refused without showing how the site is built', async () => { await withServer({ board: board() }, async (u) => { const r = await get(u, '/pool/%E0%A4%A'); assert.equal(r.status, 400); assert.deepEqual(JSON.parse(r.text), { error: 'That address can\'t be read.' }); }); });
test('every page of the list links to a page that exists', async () => {
  await withServer({ board: board() }, async (u) => {
    const { status, text } = await get(u, '/pool'), links = [...text.matchAll(/href="\/pool\/(\w+)"/g)].map((m) => m[1]); assert.equal(status, 200); assert.deepEqual(links, [A, SMALL, GONE]); for (const l of links) assert.equal((await get(u, `/pool/${l}`)).status, 200);
    for (const [, to] of text.match(/<nav[^>]*>.*<\/nav>/)[0].matchAll(/href="([^"]*)"/g)) assert.equal((await get(u, to)).status, 200, to);
    assert.ok((await get(u, '/')).text.includes('href="pool"'), 'the front page leads to it');
  });
});
test('search engines get a list of the pages worth listing', async () => {
  await withServer({ board: board(), publicUrl: SITE }, async (u) => {
    const map = await get(u, '/sitemap.xml'); assert.match(map.type, /xml/); assert.deepEqual([...map.text.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]), [`${SITE}/`, `${SITE}/pool`, `${SITE}/pools`, `${SITE}/us`, `${SITE}/ca`, `${SITE}/ie`, `${SITE}/es`, `${SITE}/in`, `${SITE}/de`, `${SITE}/jp`, `${SITE}/swaps`, `${SITE}/tax`, `${SITE}/payments`, `${SITE}/pool/${A}`, `${SITE}/pool/${GONE}`]);
    const robots = await get(u, '/robots.txt'); assert.match(robots.type, /text\/plain/); assert.equal(robots.text, `User-agent: *\nDisallow: /api/\nDisallow: /v1/\nSitemap: ${SITE}/sitemap.xml\n`);
  });
  await withServer({ board: board() }, async (u) => { assert.equal((await get(u, '/sitemap.xml')).status, 404); assert.ok(!(await get(u, '/robots.txt')).text.includes('Sitemap')); });
});
test('the front page has its headline result in the words a search engine reads, and only the plain address is listed', async () => {
  await withServer({ board: board(), publicUrl: SITE }, async (u) => {
    const plain = (await get(u, '/')).text; assert.ok(words(plain).includes('Over the past 3 months, 0 of 1 large XRP pools did.')); assert.ok(plain.includes(`<link rel="canonical" href="${SITE}/">`)); assert.ok(!plain.includes('noindex'));
    const one = (await get(u, `/?pool=${A}`)).text; assert.ok(one.includes('noindex')); assert.ok(!one.includes('canonical'));
  });
});
test('a coin name can\'t put markup on a page', () => {
  const b = board(), bad = { table: () => { const t = b.table(); return { ...t, list: t.list.map((p) => ({ ...p, name: '<img src=x>"\'' })) }; }, pool: (amm) => ({ ...b.pool(amm), name: '<img src=x>"\'' }) };
  for (const html of [poolPage(bad, A, SITE), poolPage(bad, null, SITE)]) { assert.ok(!html.includes('<img')); assert.ok(html.includes('&#60;img src=x&#62;&#34;&#39;')); }
});
test('pools with the same name can be told apart in a search result', () => {
  const two = makeBoard({ dates, pools: [[A, BUYER], [SMALL, ME]].map(([amm, issuer]) => ({ amm, coin: { currency: 'ABC', issuer }, points: fill(() => [40000, 40000, 40000]) })) }, prices); assert.match(poolPage(two, A, SITE), new RegExp(`<title>XRP/ABC pool \\(issuer ${BUYER.slice(0, 6)}…${BUYER.slice(-4)}\\)`));
});
test('opening pool pages is counted without saying which pool', async () => {
  const lines = [], used = usage((l) => lines.push(l), () => '2026-12-17'), person = { headers: { 'User-Agent': 'Mozilla/5.0 Safari/605' } };
  await withServer({ board: board(), used }, async (u) => { await fetch(`${u}/pool/${A}`, person); await fetch(`${u}/pool`, person); await fetch(`${u}/pool/${A}`); await fetch(`${u}/pool/${ME}`, person); }); used.write(); assert.match(lines[0], /"\/pool":2/); assert.ok(!lines[0].includes(A));
});
