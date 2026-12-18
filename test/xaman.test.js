import test from 'node:test';
import assert from 'node:assert/strict';
import { PAGES, addressIn, browserLink, guessPage, inXaman, leaves, themeOf } from '../public/xaman-core.js';

const ME = 'rKTcqJMXSSjH7vExdA6825u4sojV2DboLo';

test('every page the Xaman version offers is a swap tax page that exists, once', () => {
  assert.deepEqual(PAGES.map((p) => p.page), ['us', 'ca', 'swaps', 'tax', 'ie', 'es', 'in', 'de', 'jp']);
  for (const p of PAGES) assert.ok(p.label && p.money, p.page);
});

test('the country is guessed from the currency and language chosen in Xaman, and not guessed when they could mean several', () => {
  const g = (currency, locale) => guessPage({ currency, locale });
  assert.equal(g('JPY', 'en'), 'jp'); assert.equal(g('INR', 'en'), 'in'); assert.equal(g('CAD', 'fr'), 'ca'); assert.equal(g('GBP', 'en'), 'swaps');
  assert.equal(g('USD', 'en-US'), 'us'); assert.equal(g('EUR', 'de-DE'), 'de'); assert.equal(g('EUR', 'es'), 'es'); assert.equal(g('EUR', 'en-IE'), 'ie');
  assert.equal(g('EUR', 'nl'), null, 'the euro alone could be any of three pages'); assert.equal(g('CHF', 'fr'), null);
  assert.equal(g(undefined, 'ja'), 'jp'); assert.equal(g(undefined, 'en-GB'), 'swaps'); assert.equal(g('usd', 'EN_us'), 'us');
  assert.equal(guessPage({}), null); assert.equal(guessPage(undefined), null);
});

test('the page knows it is in Xaman from the token Xaman opens it with, or from Xaman\'s own browser', () => {
  assert.equal(inXaman('?xAppToken=abc&xAppStyle=DARK', 'Mozilla/5.0'), true);
  assert.equal(inXaman('', 'Mozilla/5.0 xumm/xapp:2.8'), true);
  assert.equal(inXaman('?other=1', 'Mozilla/5.0 Safari'), false);
});

test('Xaman\'s light theme stays light and its dark, moonlight and royal themes are dark', () => {
  assert.deepEqual(['LIGHT', 'DARK', 'MOONLIGHT', 'ROYAL', 'light', undefined, 'odd'].map(themeOf), ['light', 'dark', 'dark', 'dark', 'light', null, null]);
});

test('links to other sites leave Xaman for the phone\'s browser, and the site\'s own links stay', () => {
  const at = 'https://x402-books.example';
  assert.equal(leaves('https://www.nta.go.jp/x.pdf', at), true); assert.equal(leaves('https://livenet.xrpl.org/accounts/r1', at), true);
  assert.equal(leaves(`${at}/jp`, at), false); assert.equal(leaves('blob:https://x402-books.example/123', at), false);
  assert.equal(leaves('mailto:someone@example.com', at), false); assert.equal(leaves('javascript:void 0', at), false); assert.equal(leaves('', at), false);
});

test('the browser copy of a report carries the address after a #, which never reaches the server, and only for a known page', () => {
  assert.equal(browserLink('https://x402-books.example', 'jp', ME), `https://x402-books.example/jp#${ME}`);
  assert.throws(() => browserLink('https://x402-books.example', 'evil', ME)); assert.throws(() => browserLink('https://x402-books.example', 'jp', 'not an address'));
});

test('a page opened with an address after its # reads it, and nothing else that could be there', () => {
  assert.equal(addressIn(`#${ME}`), ME); assert.equal(addressIn(`#${ME}x`), null); assert.equal(addressIn('#sEdTM1uX8pu2do5XvTnutH6HsouMaM2'), null);
  assert.equal(addressIn(''), null); assert.equal(addressIn('#pool=rabc'), null);
});
