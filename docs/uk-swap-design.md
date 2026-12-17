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

**Several wallets and exchanges.** HMRC's average covers all of a coin someone holds, wherever it is. So the page can put together up to
10 wallets and the XRP trades from exchange files.
- Coins sent between those wallets cancel out. They are neither a sale nor a question. If one transaction touched several of them, only what went
  outside counts.
- A token that only arrived in one wallet gets a price if another of the wallets sold some. The page asks the server for that by transaction.
- Exchange files are read in the page and never sent. It reads Kraken's trades and ledger exports, Coinbase's transaction history, and a
  CSV list with the headings Date, Type, XRP, Pounds and, if wanted, Fee. Only XRP is read.
- A fee for buying is part of the cost. A fee for selling is an allowable cost. A trade not in pounds uses that day's XRP price.
- Margin trades, and rows it can't read, are left out and counted on the page.
- XRP that came from an exchange in one of the files has to be answered "Already mine", or its purchase counts twice. The page says so.

The server is asked for each wallet separately, so it isn't told that they belong together, though one visitor asking for several gives a hint.
Answers are kept only if you tick a box, and then only in your browser.

**Values.** A swap is worth what its XRP was worth at Kraken's XRP/GBP close for the day. With no XRP in it, official RLUSD or USDC is turned into
pounds. A swap between two other tokens is valued through whichever had the deeper XRP pool when that ledger closed. Both sides
get the same value.

**When it won't work out a coin.**
- What came in less what went out doesn't equal what the wallet holds.
- A swap has no price. Prices start in March 2024.
- More was sold than the record shows being bought.

**Not covered.** Wallets and exchanges you don't add, and coins other than XRP on an exchange. Gains on NFTs. Income Tax
on rewards and airdrops. Network fees. Wallets that issue tokens. It is a record to check with an accountant, not tax advice.

**Limits.** Wallets with more than 15,000 transactions are turned away. Reading stops after about 25 seconds and carries on when asked again.

**How it was checked.** The tests include HMRC's example of swapping one token for another, to the pound. On 17
December 2026 a separate program in another language read 17 active wallets from a different server and worked everything out
again: 16,944 transactions, 16,971 amounts, 14,638 values in pounds and 1,479 gains, with no differences. Values that didn't
involve XRP were taken as given. Gains on pool shares were also compared with the pool page, and 17 of 18 were the same to the penny. The other
differed by a penny, from rounding.

Four groups of real wallets that send coins to each other were put together and checked the same way: 21,520 transactions, with 692 that
only moved coins between the wallets, and 1,613 gains. There were no differences.

The exchange layouts come from Kraken's help pages and from the column names other open tools use. They haven't been tried on a real export, so check
the number of trades and the amounts the page shows against the exchange.
