// Can this wallet be paid in RLUSD? npm run wallet:check -- rYourPublicAddress
import { isValidClassicAddress } from 'xrpl';
import { walletProblems } from '../src/wallet.js';
const a = process.argv[2] ?? '';
if (!isValidClassicAddress(a)) { console.error('Give your public address, which starts with r. Never type a secret here.'); process.exit(2); }
const problems = await walletProblems(a);
console.log(problems.length ? problems.join('\n') : 'Ready: this wallet can receive RLUSD.');
process.exit(problems.length ? 1 : 0);
