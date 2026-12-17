// Makes two throwaway Testnet wallets (no real value) and saves them in .env, which is never shared.
import { existsSync, writeFileSync } from 'node:fs';
import { Client, Wallet } from 'xrpl';
if (existsSync('.env')) { console.log('.env already exists, so nothing was changed.'); process.exit(0); }
const client = new Client('wss://s.altnet.rippletest.net:51233');
await client.connect();
const seller = (await client.fundWallet()).wallet, buyer = (await client.fundWallet()).wallet;
writeFileSync('.env', `# XRPL TESTNET ONLY. Throwaway wallets with no real value.\nPAY_TO=${seller.address}\nPAY_NETWORK=xrpl:1\nTESTNET_BUYER_SEED=${buyer.seed}\n`, { mode: 0o600 });
console.log('Testnet seller', seller.address, '| buyer', buyer.address);
await client.disconnect();
