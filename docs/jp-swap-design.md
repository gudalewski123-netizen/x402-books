# Japan swap tax: how it is worked out

The Japanese page reads the same record as the other swap pages: a wallet's every movement, with its value in US dollars. It does all the
sums in the browser, so answers and exchange files are never sent anywhere. The shared engine (`public/fifo.js`) gives the sales and the
purchases in the order they happened; the page then values them by average cost, Japan's way, in `public/jp-gains.js`. The engine now
hands each purchase's cost on with it, which the other pages don't read.

The rules are from the National Tax Agency's own pages: its FAQ on crypto-assets (December 2025), its calculation sheets for crypto-assets,
and tax answers No.1524 and No.1900.

**The charge.** Selling a crypto-asset for yen, spending it, or swapping it for another crypto-asset gives income: what it was sold for, or
what was received for it, less what it cost (FAQ 1-1 to 1-3, 2-2). For most people it is miscellaneous income (雑所得), added to their other
income and taxed at their own rate with resident tax. A swap has one value for both sides on the ledger, so that is the value used.

**Average cost.** Each kind of coin has one cost per coin, wherever it is held (Income Tax Act s. 48-2, Order s. 119-2). The total average
method (総平均法) applies unless the person told the tax office they chose the moving average method (移動平均法), by the due date of the
return for the year they first got crypto-assets (FAQ 2-4 and 2-5). The page offers both and starts on the total average.

- By the total average method a coin's cost for the year is what was held at the start of the year and what was bought in it, over how many
  coins that was. Every sale in the year costs that much a coin, and what is left at the end is carried to the next year at it.
- By the moving average method the cost per coin is worked out again after each purchase. After each sale what is left is valued at it,
  rounded up to a yen as on the agency's sheet (but never above what was held), and the sale cost the rest.

The FAQ's own example gives a cost of 3,106,000 yen by the total average and 3,080,200 yen by the moving average; both are tests.

**The calculation sheet.** The agency's sheet works coin by coin: (A) held at the start and (B) its value, (C) bought and (D) what it cost,
(E) the average, (F) sold and (G) what it cost, (H) held at the end and (I) its value. A coin's income is what it was sold for, rounded down
to a yen, less what it cost, rounded up. The page and the Excel file follow it: each purchase and each year's value carried forward go in to
the sen, as the sheet shows them, so the sheet's own formulas give the same figures as the page. The Excel file has a "Calculation" sheet
for each year with those columns as formulas.

**Losses.** Coins are set against each other within the year, being one kind of income, and a crypto loss comes off other miscellaneous
income of the same year. A loss in all can't be set against salary or other income and isn't carried to another year (FAQ 2-11), so the page
shows it as nil.

**Who files.** Someone paid a salary by one employer, whose other income comes to ¥200,000 or less, needn't file a return for it (tax
answer No.1900), though resident tax still applies. The page says on which side of ¥200,000 the year falls, from this wallet alone.

**Gifts and income.** Giving coins away counts as selling them at what they were worth (Income Tax Act s. 40, FAQ 2-10). Coins received as a
gift cost what they were worth then (FAQ 1-5), so the page asks for them as bought that day; gift tax may be due. Staking rewards and
airdrops are miscellaneous income at their value when received, and that is then what they cost (FAQ 1-5 and 1-7).

**Yen and prices.** Values are US dollar values turned into yen at the ECB's reference rates for the day, or the last day before it: its
dollars for a euro over its yen for a euro. Source: ECB statistics. These are close to, but not the same as, the TTM rate Japanese banks
publish. Days are Japanese days (Asia/Tokyo) and the year is the calendar year. A swap's XRP is valued at Kraken's XRP/USD close for the
day, and RLUSD and USDC at US$1.

**What isn't done.** Network fees are left out, though fees for a sale can count as expenses (FAQ 2-3). Pools aren't dealt with in the FAQ,
so joining or leaving one is treated as a swap for its shares, and the page says to ask a tax accountant. Sales over ¥3 million a year can
make it business income (FAQ 2-2), which is taxed differently; the page says so. A law passed in 2026 moves sales of some crypto-assets,
through exchanges registered in Japan, to a separate 20% tax from January of the year after a change to the Financial Instruments and
Exchange Act takes effect, expected to be 2028. Swaps on the ledger may stay as they are; the page says to check before filing for those
years.

**Checked.** A separate program, written from the rules above with its own Japanese days, its own yen lookup and its own averages for both
methods, worked out every sale again on 18 saved sets of real wallets, 26 wallets in all: 18,009 sales by each method, of which the page
could fully work out 13,130. Every sale's cost and proceeds matched to the sen, and all 33 coin-years agreed on what was held, bought and
sold, the proceeds, the cost, the value carried forward and the income, by both methods. A cost and an income planted wrong in a copy were
both caught. LibreOffice recalculated every formula in the Excel files of four of those sets by both methods, 1,736 in all, and got the same
results, and an income planted wrong was caught. The page itself, given two of those wallets through its own form, showed the same totals.
