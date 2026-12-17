// REAL MONEY. Buys one report from a running copy, to prove it can be paid: npm run live:buy -- https://your-address rRECEIVINGWALLET
// Run it yourself, with a small wallet you keep for spending. It stops unless the price, currency and wallet are the
// expected ones, and pays nothing until you type PAY. The secret is kept in memory only.
import { writeFileSync } from 'node:fs';
import { isValidClassicAddress } from 'xrpl';
import { makeAsk } from '../src/ask.js';
import { MAX_RLUSD, buyReport } from '../src/buy.js';

const quit = (text, code = 2) => { console.error(text); process.exit(code); };
const base = (process.argv[2] ?? '').replace(/\/+$/, ''), payTo = process.argv[3] ?? '';
if (process.argv.slice(2).some((a) => /^s[1-9A-HJ-NP-Za-km-z]{20,40}$/.test(a))) quit('That looks like a secret. Never put it in a command: it stays in your Terminal history. Move the money to a new wallet.');
if (!/^https:\/\/[^/]+$/.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) quit('Give the address of the site first, such as https://books.example.com');
if (!isValidClassicAddress(payTo)) quit('Then give the public address you expect to be paid, which starts with r.');
if (!process.stdin.isTTY || !process.stdout.isTTY) quit('Run this yourself in a Terminal window, so your secret can be typed without showing.');

console.log(`This spends real money: at most ${MAX_RLUSD} RLUSD, once.`);
try {
  const { paid, confirmed, report, hash } = await buyReport({ base, payTo, ask: makeAsk(process.stdin, process.stdout), say: console.log });
  if (hash && paid) console.log(`See it: https://livenet.xrpl.org/transactions/${hash}`);
  if (report) { const file = `paid-report-${hash.slice(0, 8)}.json`; writeFileSync(file, JSON.stringify(report, null, 2), { flag: 'wx' }); console.log(`Saved the report as ${file}`); }
  process.exit(report && confirmed ? 0 : 1);
} catch (e) { quit(`${e.message}\nStopped. Nothing was paid, unless a reference is shown above.`, 1); }
