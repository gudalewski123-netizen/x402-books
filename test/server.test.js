import test from 'node:test';
import assert from 'node:assert/strict';
import { Quotes } from '../src/paid.js';
import { makePrices } from '../src/prices.js';
import { withServer, sign, pay, PAID, ME, BUYER } from './helpers.js';

test('people get the report and the workbook free', () => withServer({}, async (u, calls) => {
  const r = await (await fetch(`${u}/api/report?address=${ME}&days=30`)).json();
  assert.equal(r.summary.sales.usd, '2');
  const x = await fetch(`${u}/api/report.xlsx?address=${ME}&days=30`);
  assert.match(x.headers.get('content-disposition'), /x402-books-rnFHPGmg.*\.xlsx/);
  assert.equal(Buffer.from(await x.arrayBuffer()).subarray(0, 2).toString(), 'PK');
  assert.equal(calls.scan, 1, 'the download reuses the report on screen');
}));

test('bad input gets a plain error', () => withServer({}, async (u) => {
  for (const q of ['address=hello', 'address=', `address=${ME}x`, 'address=rrrrrrrrrrrrrrrrrrrrrhoLvTq', `address=${ME}&days=9999`]) {
    const res = await fetch(`${u}/api/report?${q}`); assert.equal(res.status, 400, q); assert.ok((await res.json()).error);
  }
}));

test('a wallet secret typed in the address box is refused and not echoed', () => withServer({}, async (u) => {
  const res = await fetch(`${u}/api/report?address=sEdTM1uX8pu2do5XvTnutH6HsouMaM2`); const t = await res.text();
  assert.equal(res.status, 400); assert.match(t, /secret/i); assert.doesNotMatch(t, /sEdTM1/);
}));

test('free use is limited', () => withServer({ freeLimit: 1 }, async (u) => {
  assert.equal((await fetch(`${u}/api/report?address=${ME}&days=7`)).status, 200);
  assert.equal((await fetch(`${u}/api/report?address=${ME}&days=90`)).status, 429);
}));

test('an agent is quoted a price, pays once and gets the report', () => withServer({}, async (u, calls) => {
  const quote = await fetch(`${u}/v1/report?address=${ME}&days=30`);
  assert.equal(quote.status, 402); assert.ok(quote.headers.get('payment-required'));
  assert.equal((await quote.json()).accepts[0].extra.sourceTag, 804681468, 'the facilitator rejects payments without the x402 tag');
  assert.equal(calls.scan, 0, 'no work before payment is offered');
  const res = await pay(`${u}/v1/report?address=${ME}&days=30`);
  assert.equal(res.status, 200); assert.equal((await res.json()).summary.sales.usd, '2'); assert.equal(calls.settle, 1);
}));

test('an agent is never charged for a bad address or a failed report', async () => {
  await withServer({}, async (u, calls) => {
    assert.equal((await fetch(`${u}/v1/report?address=nope`)).status, 400);
    assert.equal((await fetch(`${u}/v1/report?address=nope`, { headers: { 'PAYMENT-SIGNATURE': 'x' } })).status, 400);
    assert.equal(calls.settle, 0);
  });
  await withServer({ scan: async () => { throw new Error('ledger down'); } }, async (u, calls) => {
    const res = await pay(`${u}/v1/report?address=${ME}&days=30`);
    assert.equal(res.status, 503); assert.match((await res.json()).error, /not charged/i); assert.equal(calls.settle, 0);
  });
});

test('the paid endpoint stays off until a receiving address is set', () => withServer({ pay: null }, async (u) => {
  assert.equal((await fetch(`${u}/v1/report?address=${ME}`)).status, 503);
  assert.equal((await fetch(`${u}/.well-known/x402`)).status, 404);
}));

test('the listing file names the service, network and price', () => withServer({}, async (u) => {
  const w = await (await fetch(`${u}/.well-known/x402`)).json();
  assert.equal(w.x402Version, 2); assert.ok(w.name && w.resources[0].name && w.resources[0].description);
  assert.equal(w.resources[0].accepts[0].network, 'xrpl:1'); assert.equal(w.resources[0].accepts[0].amount, '50000');
}));

test('changing the path does not get a report for free', () => withServer({}, async (u, calls) => {
  for (const path of ['/v1/report/', '/V1/Report', '/v1//report', '/v1/report']) {
    const free = await fetch(`${u}${path}?address=${ME}&days=30`, { headers: { 'PAYMENT-SIGNATURE': 'x' } });
    assert.notEqual(free.status, 200, path); assert.doesNotMatch(await free.text(), /summary/);
  }
  for (const path of ['/v1/report/', '/V1/Report']) assert.equal((await fetch(`${u}${path}?address=${ME}&days=30`)).status, 402, path);
  assert.equal(calls.settle, 0);
}));

test('a HEAD request is refused, never charged', () => withServer({}, async (u, calls) => {
  const res = await fetch(PAID(u), { method: 'HEAD', headers: await sign(PAID(u)) });
  assert.equal(res.status, 405); assert.equal(calls.settle, 0);
}));

test('an agent that gives up while the report is being built is not charged, and can try again', async () => {
  let release; const slow = new Promise((r) => { release = r; });
  const found = { entries: [], complete: true, scannedTo: null };
  await withServer({ scan: async () => { await slow; return found; } }, async (u, calls) => {
    const headers = await sign(PAID(u));
    await assert.rejects(fetch(PAID(u), { headers, signal: AbortSignal.timeout(150) }));
    await new Promise((r) => setTimeout(r, 50)); release(); await new Promise((r) => setTimeout(r, 50));
    assert.equal(calls.settle, 0);
    assert.equal((await fetch(PAID(u), { headers })).status, 200); assert.equal(calls.settle, 1);
  });
});

test('a paid report can be collected again with the same signature, but only that report', () => withServer({}, async (u, calls) => {
  const headers = await sign(PAID(u));
  for (let i = 0; i < 3; i++) { const r = await fetch(PAID(u), { headers }); assert.equal(r.status, 200); assert.ok(r.headers.get('payment-response')); }
  assert.equal((await fetch(PAID(u, BUYER), { headers })).status, 409);
  assert.equal(calls.settle, 1);
}));

test('one payment used three times at once buys one report', () => withServer({ settle: async () => { await new Promise((r) => setTimeout(r, 60)); return { success: true, transaction: 'F'.repeat(64), network: 'xrpl:1', payer: ME }; } }, async (u, calls) => {
  const headers = await sign(PAID(u));
  const got = await Promise.all([ME, BUYER, 'rUYSFUdjarWfdGdY5ZWmCKQVmjcC57HHYe'].map((a) => fetch(PAID(u, a), { headers }).then((r) => r.status)));
  assert.deepEqual(got.sort(), [200, 409, 409]); assert.equal(calls.settle, 1);
  const again = await sign(PAID(u));
  const same = await Promise.all([1, 2, 3].map(() => fetch(PAID(u), { headers: again }).then((r) => r.status)));
  assert.deepEqual(same.sort(), [200, 409, 409]); assert.equal(calls.settle, 2, 'charged once more, not three times');
}));

test('when the payment service\'s reply is lost, the ledger decides', async () => {
  const lost = async () => { throw new Error('socket hang up'); };
  await withServer({ settle: lost, landed: async () => true }, async (u) => {
    const r = await pay(PAID(u)); assert.equal(r.status, 200);
    assert.match(JSON.parse(Buffer.from(r.headers.get('payment-response'), 'base64')).transaction, /^[A-F0-9]{64}$/);
  });
  let there = false;
  await withServer({ settle: lost, landed: async () => there }, async (u) => {
    const headers = await sign(PAID(u));
    const first = await fetch(PAID(u), { headers }); assert.equal(first.status, 503); assert.match((await first.json()).error, /same signature/i);
    there = true; assert.equal((await fetch(PAID(u), { headers })).status, 200);
  });
});

test('a refused payment gets no report', () => withServer({ settle: async () => ({ success: false, errorReason: 'insufficient_funds' }) }, async (u) => {
  const r = await pay(PAID(u)); assert.equal(r.status, 402); assert.doesNotMatch(await r.text(), /summary/);
}));

test('paying agents are not held to the free limit', () => withServer({ freeLimit: 1 }, async (u) => {
  await fetch(`${u}/api/report?address=${ME}&days=7`); assert.equal((await fetch(`${u}/api/report?address=${ME}&days=90`)).status, 429);
  assert.equal((await pay(PAID(u))).status, 200);
}));

test('behind a proxy each visitor has their own limit, and links use https', () => withServer({ freeLimit: 1, trustProxy: 1 }, async (u) => {
  const from = (ip, days) => fetch(`${u}/api/report?address=${ME}&days=${days}`, { headers: { 'X-Forwarded-For': ip } }).then((r) => r.status);
  assert.equal(await from('203.0.113.1', 7), 200); assert.equal(await from('203.0.113.1', 90), 429); assert.equal(await from('203.0.113.2', 90), 200);
  const w = await (await fetch(`${u}/.well-known/x402`, { headers: { 'X-Forwarded-Proto': 'https' } })).json();
  assert.match(w.resources[0].url, /^https:/);
}));

test('unpaid price quotes cannot fill the memory', () => {
  const q = new Quotes(100);
  for (let i = 0; i < 1000; i++) q.put(`i${i}`, [i], { ttlSeconds: 900 });
  assert.equal(q.size, 100); assert.deepEqual(q.get('i999'), [999]); assert.equal(q.get('i0'), undefined);
  q.put('old', [1], { ttlSeconds: -1 }); assert.equal(q.get('old'), undefined);
});

const onePool = { address: ME, pools: [], totals: { counted: 0 }, notes: [] };
test('the pool report is free, remembered for a while, and kept apart from the books for the same address', async () => {
  let made = 0; await withServer({ pools: async (a) => { made++; assert.equal(a, ME); return onePool; } }, async (u, calls) => {
    for (let i = 0; i < 3; i++) assert.deepEqual(await (await fetch(`${u}/api/pools?address=${ME}`)).json(), onePool);
    assert.equal(made, 1); assert.equal(calls.scan, 0);
    assert.ok((await (await fetch(`${u}/api/report?address=${ME}&days=30`)).json()).summary);
  });
});
test('the pool report refuses a secret and a bad address before reading anything', async () => {
  await withServer({ pools: async () => assert.fail('should not be read') }, async (u) => {
    for (const [a, why] of [['sEdTM1uX8pu2do5XvTnutH6HsouMaM2', /secret/], ['hello', /valid XRPL address/], ['', /valid XRPL address/]]) {
      const r = await fetch(`${u}/api/pools?address=${a}`); assert.equal(r.status, 400); const { error } = await r.json(); assert.match(error, why); if (a) assert.ok(!error.includes(a));
    }
  });
});
test('pool reports and books share one free limit', async () => {
  await withServer({ freeLimit: 2, pools: async () => onePool }, async (u) => {
    assert.equal((await fetch(`${u}/api/pools?address=${ME}`)).status, 200); assert.equal((await fetch(`${u}/api/report?address=${ME}&days=7`)).status, 200);
    assert.equal((await fetch(`${u}/api/pools?address=${BUYER}`)).status, 429);
  });
});
test('a ledger that does not answer gives a plain message, and the next try starts afresh', async () => {
  let n = 0; await withServer({ pools: async () => { if (!n++) throw new Error('noNetwork'); return onePool; } }, async (u) => {
    const r = await fetch(`${u}/api/pools?address=${ME}`); assert.equal(r.status, 503); assert.match((await r.json()).error, /Couldn't read/); assert.equal((await fetch(`${u}/api/pools?address=${ME}`)).status, 200);
  });
});
test('the pools page loads at a tidy address', async () => { await withServer({}, async (u) => { const r = await fetch(`${u}/pools`); assert.equal(r.status, 200); assert.match(await r.text(), /<title>Pool earnings/); }); });
test('an unfinished pool report is not kept, so trying again really tries again', async () => {
  let n = 0; await withServer({ pools: async () => ({ ...onePool, complete: ++n > 1 }) }, async (u) => {
    const get = async () => (await (await fetch(`${u}/api/pools?address=${ME}`)).json()).complete;
    assert.equal(await get(), false); assert.equal(await get(), true); assert.equal(await get(), true); assert.equal(n, 2);
  });
});

// --- the UK tax records
const records = { address: ME, at: '2026-12-16T12:00:00Z', years: [], rows: [], pools: [], notes: [], complete: true };
test('tax records come as a page, as data and as an Excel file, from one reading', async () => {
  let made = 0; await withServer({ tax: async () => { made++; return records; } }, async (u) => {
    assert.match(await (await fetch(`${u}/tax`)).text(), /<title>UK tax records/); assert.deepEqual(await (await fetch(`${u}/api/tax?address=${ME}`)).json(), records);
    const x = await fetch(`${u}/api/tax.xlsx?address=${ME}`); assert.match(x.headers.get('content-disposition'), /uk-pool-records-rnFHPGmg-2026-12-16\.xlsx/); assert.equal(Buffer.from(await x.arrayBuffer()).subarray(0, 2).toString(), 'PK'); assert.equal(made, 1);
  });
});
test('unfinished tax records are never kept or put in an Excel file', async () => {
  let made = 0; await withServer({ tax: async () => { made++; return { ...records, complete: false, readTo: '2025-06-02' }; } }, async (u) => {
    for (let i = 0; i < 2; i++) assert.equal((await (await fetch(`${u}/api/tax?address=${ME}`)).json()).readTo, '2025-06-02'); assert.equal(made, 2);
    const x = await fetch(`${u}/api/tax.xlsx?address=${ME}`); assert.equal(x.status, 503); assert.match((await x.json()).error, /still being read/);
  });
});
test('tax records refuse a wallet secret', async () => { await withServer({ tax: async () => assert.fail('should not be read') }, async (u) => { const r = await fetch(`${u}/api/tax?address=sEdTM1uX8pu2do5XvTnutH6HsouMaM2`); assert.equal(r.status, 400); assert.match((await r.json()).error, /secret/); }); });

// --- the UK swap records
const swapped = { address: ME, at: '2026-12-17T12:00:00Z', coins: [], events: [], fees: 0, notes: [], complete: true };
test('swap records come as a page and as data, with what the page needs to make its own Excel file', async () => {
  let made = 0; await withServer({ swaps: async () => { made++; return swapped; } }, async (u) => {
    assert.match(await (await fetch(`${u}/swaps`)).text(), /<title>UK tax on XRPL token swaps/);
    for (let i = 0; i < 2; i++) assert.deepEqual(await (await fetch(`${u}/api/swaps?address=${ME}`)).json(), swapped); assert.equal(made, 1);
    const zip = await fetch(`${u}/zip.js`); assert.equal(zip.status, 200); assert.match(zip.headers.get('content-type'), /javascript/); assert.match(await zip.text(), /zipSync/);
  });
});
test('unfinished swap records are never kept', async () => {
  let made = 0; await withServer({ swaps: async () => { made++; return { ...swapped, complete: false, read: 400 }; } }, async (u) => { for (let i = 0; i < 2; i++) assert.equal((await (await fetch(`${u}/api/swaps?address=${ME}`)).json()).read, 400); assert.equal(made, 2); });
});
test('swap records refuse a wallet secret', async () => { await withServer({ swaps: async () => assert.fail('should not be read') }, async (u) => { const r = await fetch(`${u}/api/swaps?address=sEdTM1uX8pu2do5XvTnutH6HsouMaM2`); assert.equal(r.status, 400); }); });
test('reading several wallets in a row isn\'t stopped by the limit for one report', () => withServer({ freeLimit: 1, swaps: async (address) => ({ ...swapped, address, complete: false, read: 1 }) }, async (u) => {
  const go = async () => (await fetch(`${u}/api/swaps?address=${ME}`)).status; assert.deepEqual([await go(), await go(), await go(), await go()], [200, 200, 200, 429]);
}));
test('the page can ask for every day\'s XRP price, without saying which days it wants', () => withServer({ prices: async () => makePrices([], [[Date.parse('2026-12-16') / 1000, 0, 0, 0, '1.5']], { '2018-01-01': [2.04, null], '2024-03-01': [0.6, 0.475] }) }, async (u) => {
  assert.deepEqual(await (await fetch(`${u}/api/xrp-prices`)).json(), { currency: 'GBP', days: { '2024-03-01': 0.475, '2026-12-16': 1.5 } });
  assert.deepEqual(await (await fetch(`${u}/api/xrp-prices?money=usd`)).json(), { currency: 'USD', days: { '2018-01-01': 2.04, '2024-03-01': 0.6 } });
}));
test('the Canada page gets the Bank of Canada\'s rates', () => withServer({ rates: async () => ({ '2026-12-16': 1.447 }) }, async (u) => {
  const r = await fetch(`${u}/api/cad-rates`); assert.match(r.headers.get('cache-control'), /max-age/); assert.deepEqual(await r.json(), { currency: 'CAD', per: 'USD', source: 'Bank of Canada', days: { '2026-12-16': 1.447 } });
  assert.equal((await fetch(`${u}/ca`)).status, 200);
}));
test('the Indian page gets the ECB\'s rupee rates, as published', () => withServer({ rupees: async () => ({ '2026-12-16': 99.5 }) }, async (u) => {
  const r = await fetch(`${u}/api/inr-rates`); assert.match(r.headers.get('cache-control'), /max-age/); assert.deepEqual(await r.json(), { currency: 'INR', per: 'EUR', source: 'ECB statistics', days: { '2026-12-16': 99.5 } });
}));
test('the Japanese page gets the ECB\'s yen rates, as published', () => withServer({ yens: async () => ({ '2026-12-16': 182.5 }) }, async (u) => {
  const r = await fetch(`${u}/api/jpy-rates`); assert.match(r.headers.get('cache-control'), /max-age/); assert.deepEqual(await r.json(), { currency: 'JPY', per: 'EUR', source: 'ECB statistics', days: { '2026-12-16': 182.5 } });
  assert.equal((await fetch(`${u}/jp`)).status, 200);
}));
test('the Irish page gets the ECB\'s euro rates, as published', () => withServer({ euros: async () => ({ '2026-12-16': 1.0733 }) }, async (u) => {
  const r = await fetch(`${u}/api/eur-rates`); assert.match(r.headers.get('cache-control'), /max-age/); assert.deepEqual(await r.json(), { currency: 'USD', per: 'EUR', source: 'ECB statistics', days: { '2026-12-16': 1.0733 } });
}));
test('prices a few transactions by their hashes, and nothing else', () => withServer({ worth: async (address, hashes) => ({ address, worth: { [hashes[0]]: [hashes.length] } }) }, async (u) => {
  const H = 'A'.repeat(64), get = (q) => fetch(`${u}/api/worth?address=${ME}&hashes=${q}`); assert.deepEqual(await (await get(`${H},${'B'.repeat(64)}`)).json(), { address: ME, worth: { [H]: [2] } });
  for (const q of ['', 'x', `${H},x`, Array(21).fill(H).join(',')]) assert.equal((await get(q)).status, 400);
}));

test('what a wallet holds now, at today\'s prices, for the US and Canada pages', () => withServer({ held: async (address) => ({ address, coins: [{ name: 'XRP', issuer: null, kind: 'coins', units: 5, usd: 2 }] }) }, async (u) => {
  assert.deepEqual(await (await fetch(`${u}/api/held?address=${ME}`)).json(), { address: ME, coins: [{ name: 'XRP', issuer: null, kind: 'coins', units: 5, usd: 2 }] });
  assert.equal((await fetch(`${u}/api/held?address=sEdTM1uX8pu2do5XvTnutH6HsouMaM2`)).status, 400);
}));

// --- the US swap records
test('the US page has its own records in dollars, kept apart from the UK ones', async () => {
  const asked = []; await withServer({ swaps: async (address, o) => { asked.push(o.money); return { ...swapped, ...(o.money === 'usd' ? { money: 'usd' } : {}) }; }, worth: async (address, hashes, o) => ({ address, worth: { [hashes[0]]: [o.money] } }) }, async (u) => {
    assert.match(await (await fetch(`${u}/us`)).text(), /<title>US tax on XRPL token swaps/);
    const get = async (q) => (await fetch(`${u}/api/${q}`)).json(), H = 'A'.repeat(64);
    assert.equal((await get(`swaps?address=${ME}&money=usd`)).money, 'usd'); assert.equal((await get(`swaps?address=${ME}`)).money, undefined); await get(`swaps?address=${ME}&money=usd`); assert.deepEqual(asked, ['usd', 'gbp']);
    assert.deepEqual((await get(`worth?address=${ME}&hashes=${H}&money=usd`)).worth, { [H]: ['usd'] }); assert.deepEqual((await get(`worth?address=${ME}&hashes=${H}`)).worth, { [H]: ['gbp'] });
    for (const q of ['money=eur', 'money=usd&money=gbp', 'money=constructor']) assert.equal((await fetch(`${u}/api/swaps?address=${ME}&${q}`)).status, 400, q);
  });
});
test('the Xaman version gets the public Xaman key, and may load Xaman\'s own script there and nowhere else', () => withServer({ xamanKey: '11111111-2222-4333-8444-555555555555' }, async (u) => {
  assert.deepEqual(await (await fetch(`${u}/api/xaman`)).json(), { apiKey: '11111111-2222-4333-8444-555555555555' });
  const x = await fetch(`${u}/xaman`); assert.equal(x.status, 200); const csp = x.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self' https:\/\/xumm\.app/); assert.match(csp, /connect-src 'self' https:\/\/xumm\.app/); assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch((await fetch(`${u}/jp`)).headers.get('content-security-policy'), /xumm/);
  for (const p of ['/privacy', '/terms']) assert.equal((await fetch(`${u}${p}`)).status, 200, p);
}));
test('without a Xaman key the Xaman version says it isn\'t set up, rather than failing', () => withServer({ xamanKey: null }, async (u) => {
  assert.deepEqual(await (await fetch(`${u}/api/xaman`)).json(), { apiKey: null });
}));
