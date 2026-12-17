# How the US swap tax records are worked out

**Why.** For US federal tax, swapping one token for another sells the first and buys the second. Each sale needs a line on Form 8949 with
the day the coins were bought, the day they were sold, what they fetched and what they cost. No broker reports swaps made on the XRP
Ledger, so that list is up to the person who made them. On the ledger each swap shows both sides, so a token swapped for XRP carries its own price.

**What it does.** Paste an address. It reads the wallet's whole history and follows every coin through swaps, pools and transfers. It gives
the gain or loss on every sale, short-term and long-term apart, with totals by tax year and an Excel file in the form's own columns.

**What it has to ask.** The ledger can't show two things, so the page asks:
- what coins that arrived from somewhere else had cost, and when they were bought
- whether coins that left were sold, spent or given away, or only moved to an account of yours

Nothing is worked out for a coin until its questions are answered. The sums and the Excel file are made in the page, so the answers are
never sent to the server.

**The rules it follows.**
- A swap is a sale of one token and a purchase of the other, at fair market value in dollars when it happened
  ([IRS questions and answers](https://www.irs.gov/individuals/international-taxpayers/frequently-asked-questions-on-digital-asset-transactions)).
- A sale uses the coins acquired first in that wallet. The day they were moved in doesn't matter, only the day they were acquired.
  This is Treasury Regulation 1.1012-1(j)(1), in [Internal Revenue Bulletin 2024-31](https://www.irs.gov/irb/2024-31_IRB). The tests include the regulation's own
  Example 2.
- Someone can choose other coins, but only if their own records named them by the time of the sale (1.1012-1(j)(2)). The page can't know that, so it never does.
- The holding period starts the day after buying and includes the day of sale. More than a year is long-term.
- Moving coins between your own wallets isn't a sale. They keep their cost and date.
- One line can cover coins bought on several days, marked VARIOUS, as long as short-term and long-term are kept apart. A list in the
  form's columns can be attached to the return ([Form 8949 instructions](https://www.irs.gov/instructions/i8949), column (b) and Exception 2).
- From 2025, sales no broker reported go under box I or L. Those lead to lines 3 and 10 of Schedule D. Earlier years use boxes C and F.

**What each answer does.**

| Answer | Effect |
|---|---|
| Bought that day | Bought that day, at that day's price |
| Income that day, like an airdrop or pay | The same, and it's added to the income listed for the year |
| Bought earlier, or a gift to me… | The amount is spread over the coins, and the day typed is when they were bought. It needs both |
| Came back from my own account | They take the cost and day of coins you sent to accounts of your own, earliest first |
| Still mine, in another wallet or exchange | Not a sale. They leave the wallet with their cost and day |
| Sold or spent that day | A sale at that day's price |
| Sold or spent, and I got… | A sale for the amount typed, spread over the coins |
| Given away | Not a sale. The earliest coins leave the wallet |

Up to 40 arrivals from one account can be answered one by one, since each may have been bought on a different day. If one account's
transfers of one coin came to under $1, they aren't asked about. They count as bought or sold that day.

**Several wallets.** The page can read up to 10. Each keeps its own queue of coins. If one transaction touched several of them, what moved
between them isn't a sale, and only the rest counts. What a token's issuer keeps of a transfer counts as a small sale.

**Choices where the rules aren't clear.**
- *Pools.* The page treats joining as a swap for the pool's shares, and leaving as a swap back. The IRS hasn't said whether that's
  right. [Notice 2024-57](https://www.irs.gov/pub/irs-drop/n-24-57.pdf) only excuses brokers from reporting such transactions, and says nothing
  about their tax is to be read into it. The page says to ask a tax professional.
- *What counts as one wallet.* The regulation talks about units not held by a broker, and its examples and
  [Revenue Procedure 2024-28](https://www.irs.gov/pub/irs-drop/rp-24-28.pdf) go wallet by wallet. The page takes each address as a wallet.
- *Before 2025.* Many people counted all their wallets together. The page goes wallet by wallet throughout. Someone who changed over on 1 January
  2025 may have split their costs differently, and the page says so.

**Values.** Official RLUSD and USDC count as $1. Otherwise a swap is worth what its XRP was worth at Kraken's XRP/USD close for the day. The rule
asks for the value when the swap happened, so the day's close is an approximation. A swap between two other tokens is valued through
whichever had the deeper XRP pool when that ledger closed. Before March 2024, closes are Bitstamp's, back to January 2017.
On the 1,006 days checked in both, the two were 0.02% apart at the middle and 0.18% at most. Days are New York days.

**Exchange files.** An account at an exchange is one more place coins are held, so its coins go earliest bought first too, unless you told
the exchange to use others (Treas. Reg. 1.1012-1(j)(3)). The page reads Kraken's ledger or trades export, Coinbase's transaction history, or a list
with the headings Date, Type, XRP, Dollars. Purchases are lots, at their cost with fees. Sales on the exchange use up its earliest coins but aren't
listed, because they belong on the forms the exchange sends. Each XRP withdrawal is matched with an arrival in one of the wallets: the same amount,
with or without the exchange's fee, the arrival up to an hour before (a day, for a list with no times) or three days after, nearest first, and only
to the wallet a Coinbase send names. A matched withdrawal moves its lots into the wallet, so the arrival isn't asked about. Deposits are matched
with departures the same way. XRP the exchange keeps as a withdrawal fee is a sale of that XRP for its service (Treas. Reg. 1.1001-7, Example 2),
so it is a line of its own. When the file's coins can't cover a withdrawal and its fee, they were bought before the file begins, so the match is
dropped and the arrival is asked about as before.

**Busy wallets.** A bot can swap two tokens that never had an XRP pool thousands of times, and looking for a pool on each swap took most of an
hour. Before looking on every trade, the page now looks at a dozen points spread over a token's trades. If none of them had a pool, the token has
no price. A pool that lived only between those points would be missed, which leaves the token not worked out, never wrong.

**What you still hold.** For each coin still in the wallets: the cost of the lots left after the sales above, what they are worth today, and
the gain or loss if they were all sold now. Lots held more than a year on that day are long-term (26 U.S.C. 1222). Today's values are read from the
ledger when the page opens: XRP at Kraken's latest XRP/USD price, RLUSD and USDC at $1, other tokens through their XRP pool, and pool shares at
their part of what the pool holds. It is a guide, not a tax figure. A coin whose cost isn't known yet, or that has no price today, is listed but left
out of the totals. Checked on a real wallet against a separate reading of the ledger, which valued pool shares by a different formula: every balance
and price agreed.

**When it won't work out a coin.**
- What came in less what went out doesn't equal what the wallet holds.
- Something it needs has no price.
- More was sold than the record shows the wallet held.
- The wallet issues its own tokens, or has more than 15,000 transactions.

**What it leaves out.** Network fees, sales on exchanges, gains on NFTs, the wash sale rule for tokenized stocks, the special rule for gifts worth less
than they cost, state tax, and losses carried over from earlier years. It is a record to check with a tax professional, not tax advice.
