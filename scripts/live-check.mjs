// Checks a running copy from the outside: npm run live:check -- https://your-address
// Never pays for anything. Exits with an error if any check fails.
import { walletProblems } from '../src/wallet.js';
import { RLUSD_CODE, RLUSD_ISSUER } from '../src/constants.js';

const base = (process.argv[2] ?? '').replace(/\/+$/, '');
if (!/^https?:\/\/[^/]+$/.test(base)) { console.error('Give the address to check, such as https://books.example.com'); process.exit(2); }
const local = /^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(base);
const MERCHANT = 'rnFHPGmgTLSg7hjzfr8wiHaTdTh3PijrZZ';
const asks = `address=${MERCHANT}&days=365`;
let failed = 0;
const say = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${text}`); };
const get = (path, init) => fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(60_000), ...init });
const step = async (name, fn) => { try { await fn(); } catch (e) { say(false, `${name}: ${e.cause?.code ?? e.message}`); } };

await step('Reach the app', async () => {
  say(base.startsWith('https://') || local, 'Uses https');
  const r = await get('/healthz'); say(r.status === 200, `Health check answers (${r.status})`);
  const fake = '203.0.113.77', tricked = (await (await get('/healthz', { headers: { 'X-Real-IP': fake, 'X-Forwarded-For': fake } })).json()).you;
  const { you } = await r.json();
  say(tricked !== fake, `A visitor can't fake their address${tricked === fake ? ': the free limit can be dodged' : ''}`);
  say(local || !/^(::ffff:)?(10\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|127\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|f[cd])/i.test(you), `Visitors are told apart (it sees this computer as ${/:/.test(you) ? 'an IPv6 address' : you.replace(/\d+$/, 'x')})`);
});
await step('Page', async () => {
  const r = await get('/'); say(r.status === 200 && /<title>Did XRPL pools beat holding/.test(await r.text()), 'Front page loads');
  say(/default-src 'self'/.test(r.headers.get('content-security-policy') ?? ''), 'Page security headers are set');
  for (const p of ['/.env', '/package.json', '/src/server.js']) { const s = (await get(p)).status; if (s !== 404) say(false, `${p} must not be public (${s})`); }
});
await step('Payments report', async () => {
  say((await get('/payments')).status === 200, 'Payments page loads');
  const t = Date.now(), r = await get(`/api/report?${asks}`), b = await r.json();
  say(r.status === 200 && b.summary?.sales.count > 0, `Reads the live ledger: ${b.summary ? `${b.summary.sales.count} sales in ${((Date.now() - t) / 1000).toFixed(1)}s` : b.error}`);
  const x = Buffer.from(await (await get(`/api/report.xlsx?${asks}`)).arrayBuffer()); say(x.subarray(0, 2).toString() === 'PK', 'Excel file downloads');
});
await step('Pool report', async () => {
  say((await get('/pools')).status === 200, 'Pools page loads');
  const r = await get(`/api/pools?address=${MERCHANT}`), b = await r.json(); say(r.status === 200 && Array.isArray(b.pools), `Reads pools from the live ledger${b.error ? `: ${b.error}` : ''}`);
});
await step('UK swap tax', async () => {
  say((await get('/swaps')).status === 200, 'Swap tax page loads');
  for (const f of ['swaps.js', 'gains.js', 'join.js', 'trades.js', 'matching.js', 'sheets.js', 'swap-workbook.js', 'tax-words.js', 'zip.js', 'swaps-example.json']) say((await get(`/${f}`)).status === 200, `${f} loads`);
  const r = await get(`/api/swaps?address=${MERCHANT}`), b = await r.json(); say(r.status === 200 && Array.isArray(b.events), `Reads swaps from the live ledger${b.error ? `: ${b.error}` : ''}`);
  const { days } = await (await get('/api/xrp-prices')).json(); say(Object.keys(days ?? {}).length > 900, `Has XRP prices for ${Object.keys(days ?? {}).length} days`);
});
await step('Canada swap tax', async () => {
  say((await get('/ca')).status === 200, 'Canada swap tax page loads');
  for (const f of ['ca.js', 'ca-gains.js', 'ca-workbook.js']) say((await get(`/${f}`)).status === 200, `${f} loads`);
  const { days, source } = await (await get('/api/cad-rates')).json(), n = Object.keys(days ?? {}).length, last = Object.keys(days ?? {}).at(-1) ?? '';
  const h = await get(`/api/held?address=${MERCHANT}`), held = await h.json(); say(h.status === 200 && Array.isArray(held.coins) && held.coins.some((c) => c.name === 'XRP' && c.usd > 0), `Values what a wallet holds today${held.error ? `: ${held.error}` : ''}`);
  say(source === 'Bank of Canada' && n > 2400 && Date.now() - Date.parse(last) < 10 * 86400e3, `Has Bank of Canada rates for ${n} days, to ${last}`);
});
await step('Ireland swap tax', async () => {
  say((await get('/ie')).status === 200, 'Ireland swap tax page loads');
  for (const f of ['ie.js', 'ie-gains.js', 'ie-workbook.js']) say((await get(`/${f}`)).status === 200, `${f} loads`);
  const { days, source } = await (await get('/api/eur-rates')).json(), n = Object.keys(days ?? {}).length, last = Object.keys(days ?? {}).at(-1) ?? '';
  say(source === 'ECB statistics' && n > 2400 && Date.now() - Date.parse(last) < 10 * 86400e3, `Has ECB euro rates for ${n} days, to ${last}`);
});
await step('Spain swap tax', async () => {
  say((await get('/es')).status === 200, 'Spain swap tax page loads');
  for (const f of ['es.js', 'es-gains.js', 'es-workbook.js', 'fifo.js']) say((await get(`/${f}`)).status === 200, `${f} loads`);
});
await step('India swap tax', async () => {
  say((await get('/in')).status === 200, 'India swap tax page loads');
  for (const f of ['in.js', 'in-gains.js', 'in-workbook.js']) say((await get(`/${f}`)).status === 200, `${f} loads`);
  const { days, source, currency } = await (await get('/api/inr-rates')).json(), n = Object.keys(days ?? {}).length, last = Object.keys(days ?? {}).at(-1) ?? '';
  say(source === 'ECB statistics' && currency === 'INR' && n > 2400 && Date.now() - Date.parse(last) < 10 * 86400e3, `Has ECB rupee rates for ${n} days, to ${last}`);
});
await step('Germany swap tax', async () => {
  say((await get('/de')).status === 200, 'Germany swap tax page loads');
  for (const f of ['de.js', 'de-gains.js', 'de-workbook.js']) say((await get(`/${f}`)).status === 200, `${f} loads`);
});
await step('Japan swap tax', async () => {
  say((await get('/jp')).status === 200, 'Japan swap tax page loads');
  for (const f of ['jp.js', 'jp-gains.js', 'jp-workbook.js']) say((await get(`/${f}`)).status === 200, `${f} loads`);
  const { days, source, currency } = await (await get('/api/jpy-rates')).json(), n = Object.keys(days ?? {}).length, last = Object.keys(days ?? {}).at(-1) ?? '';
  say(source === 'ECB statistics' && currency === 'JPY' && n > 2400 && Date.now() - Date.parse(last) < 10 * 86400e3, `Has ECB yen rates for ${n} days, to ${last}`);
});
await step('Xaman version', async () => {
  const r = await get('/xaman'), csp = r.headers.get('content-security-policy') ?? '';
  say(r.status === 200 && /script-src 'self' https:\/\/xumm\.app/.test(csp), 'Xaman version loads, and may use Xaman\'s script');
  for (const f of ['xaman.js', 'xaman-core.js', 'xaman-theme.js', 'privacy', 'terms']) say((await get(`/${f}`)).status === 200, `${f} loads`);
  const { apiKey } = await (await get('/api/xaman')).json();
  if (!apiKey) console.log('--    Xaman key not set: the Xaman version says it isn\'t set up. Set XAMAN_API_KEY once the Xaman app exists.');
  else say(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(apiKey), 'Xaman key is set and looks like one');
});
await step('US swap tax', async () => {
  say((await get('/us')).status === 200, 'US swap tax page loads');
  for (const f of ['us.js', 'us-gains.js', 'us-workbook.js', 'us-example.json']) say((await get(`/${f}`)).status === 200, `${f} loads`);
  const r = await get(`/api/swaps?address=${MERCHANT}&money=usd`), b = await r.json(); say(r.status === 200 && b.money === 'usd', `Reads swaps in dollars${b.error ? `: ${b.error}` : ''}`);
});
await step('UK tax records', async () => {
  say((await get('/tax')).status === 200, 'Tax page loads'); say((await get('/tax-form.js')).status === 200, 'Tax return figures load');
  const r = await get(`/api/tax?address=${MERCHANT}`), b = await r.json(); say(r.status === 200 && Array.isArray(b.rows), `Reads joins and exits from the live ledger${b.error ? `: ${b.error}` : ''}`);
});
await step('Pool scoreboard', async () => {
  const old = await get('/scoreboard?pool=x'); say(old.status === 302 && old.headers.get('location') === '/?pool=x', 'The scoreboard\'s old address still works');
  const b = await (await get('/api/board')).json(), year = b.periods.find((p) => p.weeks === 52), hours = (Date.now() - Date.parse(b.at)) / 3600_000; say(year.counted > 50, `Compares ${year.counted} pools over a year, ${year.ahead} of them ahead of holding`);
  say(hours < 13, `Read from the ledger ${hours < 1 ? 'in the last hour' : `${Math.round(hours)} hours ago`}`);
  const own = await (await get(`/pool/${year.rows[0].amm}`)).text(); say(/<h1>Did the XRP\//.test(own) && /\$1,000 became \$/.test(own), 'A pool has a page of its own');
  const robots = await (await get('/robots.txt')).text(), map = await get('/sitemap.xml'); say(/^User-agent: \*/.test(robots), 'Search engines are told what to read');
  if (base.startsWith('https:')) { const listed = [...(await map.text()).matchAll(/<loc>([^<]*)/g)].map((m) => m[1]); say(robots.includes(`${base}/sitemap.xml`) && listed.length > 80 && listed.every((l) => l.startsWith(`${base}/`)), `Lists ${listed.length} pages for search engines`); }
  const p = await (await get(`/api/board/${year.rows[0].amm}`)).json(); say(p.points.length > 50, 'One pool\'s history loads');
  say(b.past?.tests > 100 && b.past.now.length > 50, `Compares past fees on ${b.past?.tests} Mondays`);
  const shared = await (await get(`/?pool=${year.rows[0].amm}&from=${year.from}`)).text(); say(/og:title" content="\$1,000 in the XRP/.test(shared), 'A shared link says what the pool did');
  if (base.startsWith('https:')) { const picture = shared.match(/og:image" content="([^"]*)"/)?.[1]; say(picture && (await fetch(picture)).headers.get('content-type') === 'image/png', 'A shared link has a picture'); }
});
await step('Paid report', async () => {
  const r = await get(`/v1/report?${asks}`), b = await r.json();
  if (r.status === 503 && /not switched on/.test(b.error)) return console.log('--    Paid endpoint is off. Set PAY_TO and PAY_NETWORK when you are ready, and look in the logs if you already have.');
  say(r.status === 402, `Asks agents to pay (${r.status})`);
  const a = b.accepts[0], live = a.network === 'xrpl:0';
  console.log(`--    ${live ? 'REAL MONEY' : 'Test money only'}: ${live ? `${a.amount} RLUSD` : `${Number(a.amount) / 1e6} test XRP`} per report, paid to ${a.payTo}`);
  if (live) {
    say(a.asset === RLUSD_CODE && a.extra?.issuer === RLUSD_ISSUER, 'Priced in official RLUSD');
    const problems = await walletProblems(a.payTo); say(!problems.length, `Receiving wallet can take RLUSD${problems.length ? `: ${problems.join(' ')}` : ''}`);
  }
  const kinds = (await (await fetch(`https://xrpl-facilitator-${live ? 'mainnet' : 'testnet'}.t54.ai/supported`, { signal: AbortSignal.timeout(15_000) })).json()).kinds;
  say(kinds.some((k) => k.network === a.network && k.scheme === a.scheme), 'The payment service supports this network');
  say(local || b.resource.url.startsWith(`${base}/v1/report`), `Quotes name the right address (${b.resource.url.split('?')[0]})`);
  const w = await (await get('/.well-known/x402')).json(); say(w.wallet === a.payTo && w.resources[0].accepts[0].amount === a.amount, 'Listing file matches the quote');
  say((await get(`/v1/report?${asks}`, { method: 'HEAD' })).status === 405, 'A request that could not carry a report is refused');
  say((await get(`/v1/report/?${asks}`)).status === 402 && (await get(`/v1/report?${asks}`, { headers: { 'PAYMENT-SIGNATURE': 'x' } })).status === 400, 'No free reports by changing the path or faking a payment');
});
console.log(failed ? `\n${failed} check${failed > 1 ? 's' : ''} failed.` : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
