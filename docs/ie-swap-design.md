# Ireland swap tax: how it is worked out

The Irish page reads the same record as the US and Canada pages, a wallet's every movement with its value in US dollars, and does all the sums
in the browser, so answers and exchange files are never sent anywhere.

**Disposals.** Selling, swapping, spending or giving away a crypto-asset is a disposal for capital gains tax. Paying for something with it is
a disposal too, and the tax is worked out separately on each asset, disposal by disposal (Revenue, Tax and Duty Manual Part 02-01-03,
"Taxation of Crypto-Asset Transactions", reviewed January 2026). A gift is disposed of at its market value. Moving coins between your own
wallets is not a disposal.

**First in, first out.** Section 580 TCA 1997 matches a disposal with the shares acquired first, and section 580(4) applies the same rules to
"such assets as can be dealt in without identifying individual items" (Revenue's notes for guidance on the Act, Part 19). Fungible tokens are
such assets, so the page keeps the lots of each coin in the order they were acquired, across every wallet, exchange file and anywhere else you
said coins went that is still yours. A disposal takes from the oldest lots. When it uses more than one lot, its acquired date is "various". A coin
answered as bought earlier goes into the order on the day it was bought.

**The four-week rule.** Section 581 matches shares bought back within four weeks of a loss, but it is written for "shares and securities of
the same class". Revenue's crypto manual doesn't mention it, so the page doesn't apply it to tokens, and says so.

**The year.** Gains less losses of the year, less the annual exemption of €1,270, are taxed (TCA 1997 s. 31 and Revenue's manual). The rate is
33% for disposals up to 6 October 2026 and 31% from 7 October 2026 (Revenue, "How to calculate CGT"). In 2026 a year can have gains at both
rates, and Revenue's pages don't say which gains the losses and the exemption come off. So the page shows the tax both ways: taken off the 33%
gains first, which gives the lower figure, and off the 31% gains first, which gives the higher one. A net loss is carried forward, and the page
says how much. Losses carried from earlier years aren't added, since the page can't know them.

**When to pay.** Tax on disposals from 1 January to 30 November is due by 15 December, and on December's by 31 January. The return is due by 31
October of the following year (Revenue, "When and how do you pay and file CGT"). The page works out the tax on the disposals to 30 November on
their own, and the rest of the year's tax as December's. When December's losses bring the year's tax below what was due by 15 December, it says
so instead of showing a negative amount.

**Euro.** US dollar values are turned into euro at the ECB's euro reference rate for the day, or the last one before it, up to six days back.
Source: ECB statistics. The rates are saved as published in `src/eur-rates.json` back to January 2017 and topped up from the ECB's data API
(`GET /api/eur-rates`). Revenue asks for a reasonable effort at an appropriate valuation. A swap's value comes from its official RLUSD or USDC at
US$1, or from Kraken's XRP/USD close for the day, as on the US page. Days are Dublin days.

**Exchange files.** Kraken, Coinbase or a typed list (Date, Type, XRP, Euro, dates written 2025-05-01). Purchases join the order of lots and
sales on the exchange are disposals. Withdrawals are matched with arrivals in the wallets as on the US page, and XRP kept as a withdrawal fee is
disposed of for the exchange's service.

**What you still hold.** For each coin still held, what the remaining lots cost (the ones acquired last), what they are worth today and the gain
or loss if they were all sold now. Today's values are read from the ledger when the page opens and turned into euro at the ECB's latest rate.
It is a guide, not a tax figure.

**What it leaves out.** Trading: someone who deals in crypto-assets as a trade has income instead, which Revenue decides on the facts. Pools,
which Revenue hasn't addressed and the page treats as swaps for the pool's shares. Network fees, allowable expenses, NFTs and losses from other
years. It is a record to check with a tax adviser, not tax advice.

**Checked.** On 14 real wallets a separate program, written from the rules above with its own Dublin days and rate lookup, worked out every
disposal a second time: 10,113 in all, of which the page could fully work out 5,395. Every one matched to the cent, with the same acquired date,
and so did the year's figures for 21 tax years, including how much is due by 15 December. LibreOffice recalculated every formula in the Excel
file for three of those wallets and for a year with gains at both rates and a December loss, and all 833 gave the same results.
