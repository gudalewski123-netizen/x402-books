# How the UK pool tax records are worked out

**Why.** For UK Capital Gains Tax, joining or leaving a pool can count as selling something. The sums need the date, the amounts and
the sterling value of every join and exit, including pools left long ago. That is slow to gather by hand.

**What it does.** Paste an address. For every time the wallet joined or left an XRPL pool: the date, UK tax year, coins, sterling
values and transaction. For each exit it also works out the gain on the pool shares. There is an Excel file for an accountant.

**The treatment it follows.** HMRC's current guidance for an exchange of tokens for pool tokens, as in its examples
[CRYPTO61674](https://www.gov.uk/hmrc-internal-manuals/cryptoassets-manual/crypto61674) and
[CRYPTO61680](https://www.gov.uk/hmrc-internal-manuals/cryptoassets-manual/crypto61680).
- *Joining* sells the coins that go in, for what they are worth that day. The gain needs what those coins cost, which the ledger
  doesn't show, so the Excel file has a column for it.
- *Leaving* sells pool shares for the value of the coins that come out. Their cost is what went in, using the usual matching rules:
  the same day first, then shares bought in the next 30 days, then the average cost (Taxation of Chargeable Gains Act 1992,
  sections 104, 105 and 106A).
- Whether this treatment applies depends on the facts, including who owns the coins while they are in the pool.

**For the tax return.** The page and the Excel file give the figures for boxes 13.1 to 13.5 of the 2025-26 capital gains pages
([SA108](https://www.gov.uk/government/publications/self-assessment-capital-gains-summary-sa108)): number of disposals, proceeds,
costs, gains and losses.
- The form wants gains and losses apart, so they are added up one disposal at a time instead of netted off.
- Everything of one kind disposed of on the same day is one disposal (section 105(1)(a), which section 104(3) extends to tokens). Putting
  XRP into two pools on one day is one disposal of XRP. Two exits from one pool on one day are one disposal of its shares.
- Coins put in have no cost on the ledger, so nothing is shown for their cost, gain or loss. Once a cost is typed into the Excel
  file's Disposals sheet, its Tax return sheet adds up the boxes and counts what is still missing.
- The page shows the last tax year that has ended. Box numbers are shown for 2025/26 only, because that is the form they were read from.
- The figures cover one wallet's pool activity. Everything else sold, swapped or spent that year has to be added.

**From 6 April 2027.** A [draft law](https://www.gov.uk/government/publications/cryptoasset-loans-and-liquidity-pools) would change
this. Joins and exits from that date are listed but not worked out. Under the draft, the number of coins each join entitled the
wallet to will matter, so the Excel file records it now.

**Values.** XRP at the Kraken XRP/GBP daily close, the other coin at the pool's own rate when that ledger closed, a few seconds after
the transaction. With no XRP in
the pool, official RLUSD or USDC is turned into pounds. In a pool of two ordinary tokens, the one whose own XRP pool held more XRP at
that moment is valued through it. Closes before Kraken's 720-day window are in `src/old-prices.json`, built from its
public trades. Tax days and years use UK time, so 23:30 UTC on 5 April in summer time is already the new tax year.

**When it won't work out a gain.** Every change in a wallet's pool shares must follow on from the last, from zero to what it holds now.
If shares were also sent, traded or bid in the pool's auction, they don't, and it says so instead of giving a wrong figure.

**Not covered.** Other wallets, exchanges, network fees, and whether a return is income instead of a gain. It is a record to check with
an accountant, not tax advice.

**Limits.** Reading stops after 25 seconds and carries on when asked again. A wallet with more than 1,000 joins and exits is too many.
