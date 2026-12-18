import express from 'express';
import { fileURLToPath } from 'node:url';
import { isValidClassicAddress } from 'xrpl';
import { scan as scanLedger, firstFunder, rpc } from './ledger.js';
import { loadPrices } from './prices.js';
import { cadRates, eurRates, inrRates, jpyRates } from './rates.js';
import { buildReport, buyerCounts } from './report.js';
import { toTaxWorkbook, toWorkbook } from './workbook.js';
import { paidRoute } from './paid.js';
import { poolReport } from './pools.js';
import { taxReport } from './tax.js';
import { heldNow, swapReport, worthOf } from './swaps.js';
import { savedBoard } from './board.js';
import { usage } from './usage.js';
import { serve, publicUrl as hostedAt } from './host.js';
import { missingPage, poolPage, robots, sitemap } from './pool-page.js';
import { frontPage } from './share.js';
import { walletProblems } from './wallet.js';
import { CLAW_FUNDERS, CLAW_WALLETS, RLUSD_CODE, RLUSD_ISSUER } from './constants.js';

const PERIODS = [7, 30, 90, 365];
const BUYERS_TO_CHECK = 40;
const CACHE_MS = 5 * 60_000;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const ABOUT = 'Clean books for one XRPL address: every x402 sale and purchase with date, other party, amount, US dollar value and transaction hash, plus buyer concentration, estimated Claw Credit share and draft monthly journal entries. Reads the newest ledger entries first, up to 6,000 or 20 seconds; "complete" says whether that covered the whole period. Query: address (required), days (7, 30, 90 or 365; default 30).';

function readAddress(address) {
  const a = typeof address === 'string' ? address.trim() : '';
  if (/^s[A-Za-z0-9]{20,}$/.test(a)) return { error: 'That looks like a wallet secret, not an address. Never paste it into any website. Addresses start with r.' };
  if (!isValidClassicAddress(a) || /^r{10}/.test(a)) return { error: 'That isn\'t a valid XRPL address. It should start with r and be 25 to 35 characters long.' };
  return { address: a };
}
function readBooks({ address, days = '30' }) {
  const a = readAddress(address);
  if (a.error) return a;
  if (!PERIODS.includes(Number(days))) return { error: `Choose a period of ${PERIODS.join(', ')} days.` };
  return { ...a, kind: 'books', days: Number(days), key: `books|${a.address}|${Number(days)}` };
}
const readWallet = (kind) => ({ address }) => {
  const a = readAddress(address);
  return a.error ? a : { ...a, kind, key: `${kind}|${a.address}` };
};
const inMoney = (read, name) => (query) => {
  const q = read(query), { money = 'gbp' } = query;
  return q.error ? q : money !== 'gbp' && money !== 'usd' ? { error: 'Money can be gbp or usd.' } : { ...q, money, key: `${money}|${q.key}`, counted: money === 'usd' ? `${['ca', 'ie', 'es', 'in', 'de', 'jp'].includes(query.page) ? query.page : 'us'}-${name}` : name };
};
const readWorth = ({ address, hashes }) => {
  const a = readAddress(address), list = typeof hashes === 'string' ? hashes.split(',') : [];
  if (a.error) return a;
  if (!list.length || list.length > 20 || !list.every((h) => /^[0-9A-F]{64}$/.test(h))) return { error: 'Give 1 to 20 transaction hashes, with commas between them.' };
  return { ...a, kind: 'worth', hashes: list, key: `worth|${a.address}|${hashes}` };
};

export function createApp({ scan = scanLedger, prices = loadPrices, rates = cadRates, euros = eurRates, rupees = inrRates, yens = jpyRates, funder = firstFunder, pools = poolReport, tax = taxReport, swaps = swapReport, worth = worthOf, held = heldNow, used = usage(), board = savedBoard(), pay = null, freeLimit = 20, trustProxy = 0, visitorHeader = null, publicUrl = null, maxFree = 4, maxAll = 10, xamanKey = null } = {}) {
  const app = express();
  if (trustProxy) app.set('trust proxy', trustProxy);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({ 'Content-Security-Policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'", 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    next();
  });

  // The host's own header beats X-Forwarded-For, which a visitor can fill in.
  const visitor = (req) => (visitorHeader && req.get(visitorHeader)) || req.ip;
  app.get('/healthz', (req, res) => res.set('Cache-Control', 'no-store').json({ ok: true, you: visitor(req) }));

  // Only browsers people use, so robots and this project's own checks aren't counted.
  const count = (req, page) => { const by = req.get('user-agent') ?? ''; if (/^Mozilla\//.test(by) && !/bot|crawl|spider|preview|headless/i.test(by)) used.opened(page); };
  app.get(['/', '/pools', '/us', '/ca', '/ie', '/es', '/in', '/de', '/jp', '/swaps', '/tax', '/payments', '/pool', '/xaman'], (req, _res, next) => { count(req, req.path); next(); });

  // The Xaman version runs inside the Xaman wallet, which gives it the wallet's address through Xaman's own script. That page alone may
  // load the script and talk to Xaman; the key it needs is Xaman's public one, which only works for this site's own Xaman app.
  const XAMAN = 'https://xumm.app https://xaman.app https://oauth2.xumm.app wss://xumm.app wss://xaman.app';
  app.get('/xaman', (_req, res, next) => { res.set('Content-Security-Policy', `default-src 'self'; script-src 'self' ${XAMAN}; connect-src 'self' ${XAMAN}; base-uri 'none'; frame-ancestors 'none'`); next(); });
  app.get('/api/xaman', (_req, res) => res.set('Cache-Control', 'no-store').json({ apiKey: xamanKey }));

  app.get('/', (req, res) => res.type('html').send(frontPage(board, req.query, publicUrl)));

  app.get('/pool', (_req, res) => res.type('html').send(poolPage(board, null, publicUrl)));
  app.get('/pool/:amm', (req, res) => { const html = poolPage(board, req.params.amm, publicUrl); if (html) count(req, '/pool'); res.status(html ? 200 : 404).type('html').send(html ?? missingPage(publicUrl)); });
  app.get('/robots.txt', (_req, res) => res.type('text').send(robots(publicUrl)));
  if (publicUrl) app.get('/sitemap.xml', (_req, res) => res.type('xml').send(sitemap(board, publicUrl)));

  // The scoreboard's first address. Links already shared keep their pool and date.
  app.get('/scoreboard', (req, res) => res.redirect(`/${new URL(req.originalUrl, 'http://x').search}`));

  const cache = new Map();
  let running = 0;
  async function build(address, days) {
    const iso = (ms) => `${new Date(ms).toISOString().slice(0, 19)}Z`;
    const to = iso(Date.now()), from = `${iso(Date.now() - days * 86_400_000).slice(0, 10)}T00:00:00Z`; // whole days
    const [found, rates] = await Promise.all([scan(address, { from }), prices()]);
    const funders = new Map();
    const queue = buyerCounts(found.entries, address).filter((b) => !CLAW_FUNDERS.has(b) && !CLAW_WALLETS.has(b)).slice(0, BUYERS_TO_CHECK);
    // A failed lookup leaves the buyer "not checked" instead of failing the whole report.
    await Promise.all(Array.from({ length: 6 }, async () => { for (let b; (b = queue.shift());) try { funders.set(b, await funder(b)); } catch { /* not checked */ } }));
    return buildReport({ address, from, to, prices: rates, funders, ...found });
  }
  const cached = (q) => { const hit = cache.get(q.key); return hit && Date.now() - hit.at < CACHE_MS ? hit.report : null; };
  function report(q) {
    const hit = cached(q);
    if (hit) return hit;
    const promise = q.kind === 'books' ? build(q.address, q.days) : prices().then((p) => (q.kind === 'worth' ? worth(q.address, q.hashes, { prices: p, money: q.money }) : q.kind === 'held' ? held(q.address, { prices: p }) : ({ tax, pools, swaps })[q.kind](q.address, { prices: p, ...(q.money ? { money: q.money } : {}) })));
    cache.set(q.key, { at: Date.now(), report: promise });
    if (cache.size > 50) cache.delete(cache.keys().next().value);
    running++;
    promise.then((r) => { if (r.complete === false && q.kind !== 'books') cache.delete(q.key); }, () => cache.delete(q.key)).finally(() => { running--; });
    return promise;
  }

  const query = (read) => (req, res, next) => {
    const q = read(req.query);
    if (q.error) return res.status(400).json({ error: q.error });
    res.locals.q = q; next();
  };
  // Counts new reports per visitor; a report already in the cache costs nothing.
  const limiter = (max) => {
    const uses = new Map();
    setInterval(() => uses.clear(), 10 * 60_000).unref();
    return (req, res, next) => {
      if (cached(res.locals.q)) return next();
      const who = visitor(req), n = (uses.get(who) ?? 0) + 1; uses.set(who, n);
      return n > max ? res.status(429).json({ error: 'That\'s a lot of reports in a short time. Try again in 10 minutes.' }) : next();
    };
  };
  const limited = limiter(freeLimit);
  // Keeps the server and the public ledger servers from being swamped. Paying agents get the last places.
  const room = (max) => (_req, res, next, note = '') => (cached(res.locals.q) || running < max ? next()
    : res.set('Retry-After', '15').status(503).json({ error: `Busy with other reports just now. Try again in a few seconds.${note}` }));
  const run = async (req, res, next, note = '') => {
    const { q } = res.locals, again = cached(q);
    try { res.locals.report = await report(q); if (!again && !['worth', 'held'].includes(q.kind) && (res.locals.report.complete !== false || q.kind === 'books')) used.made(q.counted ?? q.kind, visitor(req)); } catch (e) { console.error('report failed:', e.message); return res.status(503).json({ error: `Couldn't read the XRP Ledger just now. Try again in a minute.${note}` }); }
    next();
  };
  const free = (read, limit = limited) => [query(read), room(maxFree), limit, (req, res, next) => run(req, res, next)];
  const sold = (req, res, next, note) => room(maxAll)(req, res, () => run(req, res, next, note), note);

  app.get('/api/report', ...free(readBooks), (_req, res) => res.json(res.locals.report));
  app.get('/api/pools', ...free(readWallet('pools')), (_req, res) => res.json(res.locals.report));
  app.get('/api/swaps', ...free(inMoney(readWallet('swaps'), 'swaps'), limiter(freeLimit * 3)), (_req, res) => res.json(res.locals.report));
  app.get('/api/tax', ...free(readWallet('tax')), (_req, res) => res.json(res.locals.report));
  app.get('/api/report.xlsx', ...free(readBooks), (_req, res) => {
    const { address, days } = res.locals.q;
    res.attachment(`x402-books-${address.slice(0, 8)}-${days}d-${res.locals.report.to.slice(0, 10)}.xlsx`).type(XLSX).send(toWorkbook(res.locals.report));
  });
  app.get('/api/tax.xlsx', ...free(readWallet('tax')), (_req, res) => {
    const r = res.locals.report;
    if (!r.complete) return res.status(503).json({ error: 'This wallet is still being read. Go back to the page and run it again, then download.' });
    res.attachment(`uk-pool-records-${r.address.slice(0, 8)}-${r.at.slice(0, 10)}.xlsx`).type(XLSX).send(toTaxWorkbook(r));
  });

  // Worked out ahead of time, so these cost nothing to serve.
  const ready = (res, body) => (body ? res.set('Cache-Control', 'public, max-age=600').json(body) : res.status(404).json({ error: 'That pool isn\'t on the scoreboard.' }));
  app.get('/api/board', (_req, res) => ready(res, board.table()));
  app.get('/api/board/:amm', (req, res) => ready(res, board.pool(req.params.amm)));

  if (pay) {
    app.head('/v1/report', (_req, res) => res.status(405).set('Allow', 'GET').end()); // a HEAD reply has no body, so never sell one
    app.get('/v1/report', query(readBooks), ...paidRoute({ pay, description: ABOUT, resource: publicUrl && `${publicUrl}/v1/report`, build: sold, wanted: (res) => `${res.locals.q.address}|${res.locals.q.days}`, limit: limiter(freeLimit * 10) }));
    app.get('/.well-known/x402', (req, res) => {
      const base = publicUrl ?? `${req.protocol}://${req.get('host')}`;
      const accepts = [{ scheme: 'exact', network: pay.network, asset: pay.asset, amount: pay.price, payTo: pay.to, ...(pay.issuer ? { extra: { issuer: pay.issuer, name: 'RLUSD' } } : {}) }];
      res.json({ name: 'x402 Books', description: 'Accounting reports for x402 payments on the XRP Ledger.', x402Version: 2, network: pay.network, wallet: pay.to, resources: [{ url: `${base}/v1/report`, name: 'x402 books for an XRPL address', description: ABOUT, mimeType: 'application/json', accepts }] });
    });
  } else {
    app.get('/v1/report', (_req, res) => res.status(503).json({ error: 'The paid endpoint is not switched on.' }));
  }

  app.get('/api/worth', ...free(inMoney(readWorth, 'worth'), limiter(freeLimit * 3)), (_req, res) => res.json(res.locals.report));
  // What each wallet still holds, at today's prices, so the US and Canada pages can show the gain or loss if it were sold now.
  app.get('/api/held', ...free(readWallet('held'), limiter(freeLimit * 3)), (_req, res) => res.json(res.locals.report));
  // For exchange trades that weren't in pounds. The page reads those files itself, and asks for every day so as not to say which it needs.
  app.get('/api/xrp-prices', async (req, res) => { const p = await prices(), us = req.query.money === 'usd'; res.set('Cache-Control', 'public, max-age=600').json({ currency: us ? 'USD' : 'GBP', days: us ? p.dollars() : p.pounds() }); });

  // The Canada page turns dollar values into Canadian dollars at the Bank of Canada's rate for each day, which the CRA asks for.
  app.get('/api/cad-rates', async (_req, res) => res.set('Cache-Control', 'public, max-age=3600').json({ currency: 'CAD', per: 'USD', source: 'Bank of Canada', days: await rates() }));

  // The Irish page turns dollar values into euro at the ECB's reference rate for each day, kept as the ECB publishes it.
  app.get('/api/eur-rates', async (_req, res) => res.set('Cache-Control', 'public, max-age=3600').json({ currency: 'USD', per: 'EUR', source: 'ECB statistics', days: await euros() }));
  app.get('/api/inr-rates', async (_req, res) => res.set('Cache-Control', 'public, max-age=3600').json({ currency: 'INR', per: 'EUR', source: 'ECB statistics', days: await rupees() }));
  app.get('/api/jpy-rates', async (_req, res) => res.set('Cache-Control', 'public, max-age=3600').json({ currency: 'JPY', per: 'EUR', source: 'ECB statistics', days: await yens() }));

  // The swap pages make their Excel files themselves, so that nothing typed into them is sent anywhere.
  app.get('/zip.js', (_req, res) => res.type('js').sendFile(fileURLToPath(new URL('../node_modules/fflate/esm/browser.js', import.meta.url)), { dotfiles: 'allow' }));
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url)), { extensions: ['html'] }));
  app.use((_req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use((e, _req, res, next) => {
    if (res.headersSent) return next(e);
    const bad = e.status >= 400 && e.status < 500; if (!bad) console.error('request failed:', e.message);
    res.status(bad ? e.status : 500).json({ error: bad ? 'That address can\'t be read.' : 'Something went wrong. Try again in a minute.' });
  });
  return app;
}

/** Test network unless PAY_NETWORK is set to xrpl:0 on purpose. */
export function payConfig(env) {
  if (!env.PAY_TO) return null;
  const live = env.PAY_NETWORK === 'xrpl:0';
  if (env.PAY_NETWORK && !['xrpl:0', 'xrpl:1'].includes(env.PAY_NETWORK)) throw new Error('PAY_NETWORK must be xrpl:0 (live) or xrpl:1 (test)');
  if (!isValidClassicAddress(env.PAY_TO)) throw new Error('PAY_TO must be a public address starting with r, never a secret');
  const price = env.PAY_PRICE ?? (live ? '0.05' : '50000');
  if (live && !(Number(price) > 0 && Number(price) <= 100)) throw new Error('PAY_PRICE is in RLUSD when live, such as 0.05, and must be over 0 and no more than 100');
  return {
    to: env.PAY_TO, network: live ? 'xrpl:0' : 'xrpl:1',
    facilitatorUrl: `https://xrpl-facilitator-${live ? 'mainnet' : 'testnet'}.t54.ai`,
    ...(live ? { asset: RLUSD_CODE, issuer: RLUSD_ISSUER, price } : { asset: 'XRP', price }),
  };
}

/** With real money on, a wallet that would lose or refuse RLUSD keeps the paid endpoint off. */
async function safeToSell(pay) {
  if (pay?.network !== 'xrpl:0') return pay;
  const problems = await walletProblems(pay.to).catch((e) => { console.error('Could not check the receiving wallet:', e.message); return []; });
  for (const p of problems) console.error('PAID ENDPOINT OFF:', p);
  return problems.length ? null : pay;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env, port = Number(env.PORT ?? 4020), host = env.HOST ?? '127.0.0.1', publicUrl = hostedAt(env);
  const pay = await safeToSell(payConfig(env));
  const used = usage(); setInterval(used.write, 60 * 60_000).unref();
  const board = savedBoard();
  const renew = async () => { const ok = await board.refresh(rpc, loadPrices).then(() => true, (e) => console.error('Scoreboard not updated:', e.message)); setTimeout(renew, (ok ? 6 * 60 : 10) * 60_000).unref(); };
  const { stop } = await serve(createApp({ pay, publicUrl, used, board, trustProxy: Number(env.TRUST_PROXY ?? 0), visitorHeader: env.VISITOR_HEADER, xamanKey: env.XAMAN_API_KEY || null }), { port, host });
  console.log(`x402 Books on ${publicUrl ?? `http://localhost:${port}`} | paid endpoint: ${pay ? `on, ${pay.price} ${pay.issuer ? 'RLUSD, real money' : 'drops of test XRP'}` : 'off'}`);
  renew();
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, async () => { console.log('Stopping: finishing reports in progress.'); await stop(); used.write(); console.log('Stopped.'); });
}
