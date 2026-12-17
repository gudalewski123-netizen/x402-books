export const X402_TAG = 804681468; // SourceTag the x402 facilitator puts on every payment
export const RLUSD_CODE = '524C555344000000000000000000000000000000';
export const RLUSD_ISSUER = 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De';
// Dollar tokens, matched on code AND issuer, because anyone can issue a token called RLUSD.
export const DOLLARS = new Map([
  [`${RLUSD_CODE}.${RLUSD_ISSUER}`, 'RLUSD'], // Ripple
  ['5553444300000000000000000000000000000000.rGm7WCVp9gb4jZHWTEtGUr4dd74z2XuWhE', 'USDC'], // Circle
]);

// Wallets behind Claw Credit, worked out on 2026-12-16 by tracing who first funded each wallet the
// XRPL AI Hub labels "Claw Credit". New funding wallets will be missed until this list is updated.
export const CLAW_FUNDERS = new Set([
  'rBtttd61FExHC68vsZ8dqmS3DfjFEceA1A', 'rfQ9EcLkU6WnNmkS3EwUkFeXeN47Rk8Cvi', 'rarG6FaeYhnzSKSS5EEPofo4gFsPn2bZKk',
  'rNU4eAowPuixS5ZCWaRL72UUeKgxcKExpK', 'rhWj9gaovwu2hZxYW7p388P8GRbuXFLQkK', 'rBNFYYfddmaZpW8CeS3b5f6d1tjNC8Vrv4',
]);
// Labelled wallets that were funded some other way, so they are listed by address.
export const CLAW_WALLETS = new Set([
  'r3UbYiMa9PsPTtUuYsYZ1sLp7SH9tA2nrf',
  'r3zgdeoq3WRykoSLpMWKUyPK89po41Sfdm',
  'r9Y5VSB2v8wWbg89gE7N4aPC1bibKWthG9',
  'rCijtXtg83VB3ZduxPjY6thfyKLUrttaq',
  'rGecepe2yzt4LTGg4t2vKhKzTr4JuQByY2',
  'rJ2o1GPahu2W4DYMyQWCzWiYZWANDW7GzW',
  'rPQYDMsTA6bvEj8TSL6HEpAoDbTzEKh6cT',
  'rUY6QvosDnP83WMKRcyj96kC3qCSttVoyz',
  'rfUA1vWoFkwGeYKuZozYtAb5rbTSzfNhd4',
  'rhHRfjbeDL4b9pibkQeSCJ8xFf5Vyy4tEk',
  'rnHPUT273c6tRJ4va782thQ6AJLc2LBHX5',
  'rshN2pdwpoi6ufTsJKtkwt9CaUg8SNfQtU',
  'rwzdiK9T5PWVFx5jBTNAF9B1FLFuxVhBL7',
  'rPR7LYMJeVE68HEgJwpwVnxiSDUGRBaAUo',
]);
