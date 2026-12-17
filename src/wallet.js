import { rpc } from './ledger.js';
import { RLUSD_CODE, RLUSD_ISSUER } from './constants.js';

/** Reasons this wallet can't safely be paid in RLUSD on the live ledger, in plain words. Empty means it can. */
export async function walletProblems(address, call = rpc) {
  const ask = async (method, extra) => {
    const r = await call(method, { account: address, ledger_index: 'validated', api_version: 2, ...extra });
    if (r.error && r.error !== 'actNotFound') throw new Error(r.error);
    return r;
  };
  const info = await ask('account_info');
  if (info.error) return ['This wallet has not been activated yet. Send it a little XRP first.'];
  const { requireDestinationTag, depositAuth } = info.account_flags ?? {};
  const problems = [];
  if (requireDestinationTag) problems.push('This wallet needs a destination tag, so it probably belongs to an exchange. Payments could be lost. Use a wallet you hold yourself.');
  if (depositAuth) problems.push('This wallet blocks payments from people it has not approved (deposit authorization is on).');
  const line = (await ask('account_lines', { peer: RLUSD_ISSUER })).lines?.find((l) => l.currency === RLUSD_CODE && l.account === RLUSD_ISSUER);
  if (!line) problems.push('This wallet has no trust line to RLUSD, so it cannot receive it. Add RLUSD in your wallet app.');
  else if (Number(line.limit) <= Number(line.balance)) problems.push('This wallet\'s RLUSD trust line is at its limit. Raise the limit in your wallet app.');
  else if (line.freeze_peer) problems.push('The issuer has frozen RLUSD in this wallet.');
  return problems;
}
