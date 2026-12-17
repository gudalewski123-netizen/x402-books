// Acts as an AI agent: asks for a report, pays the quoted price on XRPL Testnet, gets the report back.
import { Client, Wallet } from 'xrpl';
import { x402Fetch } from 'x402-xrpl';
const wallet = Wallet.fromSeed(process.env.TESTNET_BUYER_SEED);
const address = process.argv[2] ?? 'rnFHPGmgTLSg7hjzfr8wiHaTdTh3PijrZZ';
const base = process.env.BOOKS_URL ?? 'http://localhost:4020';
const url = `${base}/v1/report?address=${address}&days=365`;
const client = new Client('wss://s.altnet.rippletest.net:51233'); await client.connect();
const balance = async (a) => (await client.getXrpBalance(a));
const seller = process.env.PAY_TO;
const quote = await fetch(url); const q = await quote.json();
console.log('1. Asked:', quote.status, quote.status === 402 ? `price ${Number(q.accepts[0].amount) / 1e6} XRP on ${q.accepts[0].network}` : q);
const before = [await balance(wallet.address), await balance(seller)];
const t = Date.now();
const res = await x402Fetch({ wallet, network: 'xrpl:1' })(url); const body = await res.json();
console.log('2. Paid and got:', res.status, `in ${((Date.now() - t) / 1000).toFixed(1)}s`, res.ok ? `${body.summary.sales.count} sales worth $${body.summary.sales.usd}` : body);
const receipt = res.headers.get('payment-response'); if (receipt) console.log('3. Receipt:', JSON.parse(Buffer.from(receipt, 'base64').toString()));
const after = [await balance(wallet.address), await balance(seller)];
console.log('4. Buyer', before[0], '->', after[0], '| seller', before[1], '->', after[1]);
// Keep the exact signed request, then send it again: the report should come back without a second charge.
let signed; const keep = (input, init) => { const h = new Headers(init?.headers); if (h.get('payment-signature')) signed = h.get('payment-signature'); return fetch(input, init); };
const once = await x402Fetch({ wallet, network: 'xrpl:1', fetchImpl: keep })(url); await once.json();
const paidOnce = await balance(wallet.address);
const again = signed ? await fetch(url, { headers: { 'PAYMENT-SIGNATURE': signed } }) : null;
console.log('5. Same payment sent again:', again?.status ?? 'signature not captured', '| charged again:', (await balance(wallet.address)) !== paidOnce);
const bad = await x402Fetch({ wallet, network: 'xrpl:1' })(`${base}/v1/report?address=nope`);
console.log('6. Bad address:', bad.status, (await bad.json()).error, '| buyer still has', await balance(wallet.address));
await client.disconnect();
