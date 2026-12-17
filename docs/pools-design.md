# How pool earnings are worked out

**Why.** People who fund XRPL pools see a fee rate, not whether they came out ahead. This answers one question: would holding
the same coins have been better?

**What it does.** Paste an address. For each pool the wallet is in now: fees earned, what price moves cost, and the
difference against holding the same coins. Below that, the coins that went in, came out and are there now.

**How it is worked out**
- Each wallet's share record names the last transaction that changed it, and that transaction names the one before. Follow that
  back to when the share was last zero. On 60 random positions this solved 57, in 2 to 3 seconds each as a rule.
- *Difference* = (coins in the pool now + coins taken out) less (coins put in), all at today's prices. This part is exact.
- *Fees* = the growth in the pool's √(coin A × coin B) per share since the wallet joined, at average cost. Trading can't change
  that number without fees. Bids for the pool's discount slot raise it too, so they count as fees.
- *Price moves* = difference less fees. It includes the cost of joining or leaving with one coin.
- Dollars: XRP at the Kraken daily close, the other coin at the pool's own rate. With no XRP in the pool, one side must be
  official RLUSD or USDC. Otherwise coins are shown without dollars.
- Every figure is rounded once to cents, and rows and totals add up.

**When it says it can't tell.** Shares that arrived or left other than by joining or leaving the pool, more than 60 changes, or
a ledger server that didn't answer in time. Those pools show today's value and are left out of the totals.

**How it was checked.** `scripts/check-pools.py` is a separate version in Python. It reads the wallet's whole history instead of
the chain. Before launch, the same method gave the same figures for all 102 real positions compared. Another 17 had too much
history to check that way.

**What to expect.** About one real pool in seven in a sample of 40 wallets had no XRP or official dollar in it, so it has no dollar
figures. Wallets in dozens of pools can run out of time. The biggest pools are read first, and asking again carries on from there.

**The example on the page** is $1,000 put into each of three real pools 90 days before launch, not anyone's wallet.

**Not covered yet.** Pools already left, Excel, and tax (joining or leaving can count as selling the coins).

**Approaches.** (1) Follow the share record's own chain; picked. (2) Read the wallet's whole history: 13 of 60 wallets were too
busy to finish in 40 seconds. (3) Use a pool data site: less code, but no way to check its figures.
