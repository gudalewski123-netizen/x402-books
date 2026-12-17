# How the UK swap tax records are worked out

**Why.** For UK Capital Gains Tax, swapping one token for another sells the first and buys the second. Someone who trades on the XRP
Ledger can have hundreds of these, and tax software needs a price for every token, which it may not have for XRPL ones. On
the ledger each swap shows both sides, so a token swapped for XRP carries its own price.

**What it does.** Paste an address. It reads the wallet's whole history and follows every coin through swaps, pools and
transfers. It gives the gain or loss on each coin by UK tax year, the figures for the tax return, and an Excel file.

**What it has to ask.** The ledger can't show two things, so the page asks:
- what coins that arrived from somewhere else had cost
- whether coins that left were sold, spent or given away, or only moved to another wallet of yours

Nothing is worked out for a coin until its questions are answered. A token bought and sold in the wallet needs no answers. The sums and
the Excel file are made in the page, so the answers are never sent to the server.

**The rules it follows.**
- A swap is a disposal of one token and a purchase of the other
  ([CRYPTO22257](https://www.gov.uk/hmrc-internal-manuals/cryptoassets-manual/crypto22257)).
- Coins sold are matched to the same day, then the next 30 days, then the average cost
  ([CRYPTO22200](https://www.gov.uk/hmrc-internal-manuals/cryptoassets-manual/crypto22200); Taxation of Chargeable Gains Act 1992, sections
  104, 105 and 106A).
- Moving coins between your own wallets is not a disposal. Spending them or giving them away is
  ([CRYPTO22100](https://www.gov.uk/hmrc-internal-manuals/cryptoassets-manual/crypto22100)).
- Pool joins and exits are treated as on the [pool page](uk-tax-design.md).

**What each answer does.**

| Answer | Effect |
|---|---|
| Bought that day, or a gift or reward | A purchase that day, at that day's price |
| Bought earlier, and I paid… | The amount is spread over the coins and goes into the average. It isn't matched to the day they arrived |
| Already mine, coming back | Nothing |
| Still mine, in another wallet or exchange | Nothing. The coins stay in the average |
| Sold, spent or given away that day | A sale at that day's price |
| Sold or spent, and I got… | A sale that day for the amount typed, spread over the coins |

If one account's transfers of one coin came to under £1, they aren't asked about. They count as bought or sold that day.

**Values.** A swap is worth what its XRP was worth at Kraken's XRP/GBP close for the day. With no XRP in it, official RLUSD or USDC is turned into
pounds. A swap between two other tokens is valued through whichever had the deeper XRP pool when that ledger closed. Both sides
get the same value.

**When it won't work out a coin.**
- What came in less what went out doesn't equal what the wallet holds.
- A swap has no price. Prices start in March 2024.
- More was sold than the record shows being bought.

**Not covered.** Other wallets and exchanges, even though HMRC's average covers all of a coin you hold anywhere. Gains on NFTs. Income Tax
on rewards and airdrops. Network fees. Wallets that issue tokens. It is a record to check with an accountant, not tax advice.

**Limits.** Wallets with more than 15,000 transactions are turned away. Reading stops after about 25 seconds and carries on when asked again.

**How it was checked.** The tests include HMRC's example of swapping one token for another, to the pound. On 17
December 2026 a separate program in another language read 17 active wallets from a different server and worked everything out
again: 16,944 transactions, 16,971 amounts, 14,638 values in pounds and 1,479 gains, with no differences. Values that didn't
involve XRP were taken as given. Gains on pool shares were also compared with the pool page, and 17 of 18 were the same to the penny. The other
differed by a penny, from rounding.
