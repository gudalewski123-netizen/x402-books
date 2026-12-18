# Germany swap tax: how it is worked out

The German page reads the same record as the other swap pages: a wallet's every movement, with its value in US dollars. It does all the sums
in the browser, so answers and exchange files are never sent anywhere. The first-in first-out engine is shared with the Irish, Spanish and
Indian pages (`public/fifo.js`). Germany turns on its wallet-by-wallet mode, which the others leave off.

**The charge.** A crypto-asset held privately is an "other asset" (anderes Wirtschaftsgut), and its sale is a private sale (privates
Veräußerungsgeschäft) if it was held for a year or less (§ 22 Nr. 2 and § 23 Abs. 1 Satz 1 Nr. 2 EStG; BFH, 14 February 2023, IX R 3/22, as
the Federal Ministry of Finance's letter of 6 March 2025, IV C 1 - S 2256/00042/064/043, says at Rz. 53). Coins held longer are sold tax free.
For currency and payment tokens the period isn't stretched to ten years by earning income from them (Rz. 63). The law was read on
gesetze-im-internet.de. The ministry's own site wasn't answering while this was built, so the letter was read in the copy a tax publisher
(Deubner) put out; the page links to the ministry's address for it.

**Swaps.** Swapping crypto-assets for euro, for goods or services, or for other crypto-assets is a sale, and the coins received are bought
(Rz. 54). The year starts again for them (Rz. 55). A swap's sale price is what the coins received were worth, or else what the coins given
were worth (Rz. 58), and that is also the cost of the coins received (Rz. 59). On the ledger a swap has one value for both sides, so that is
the value used.

**The year.** The year a coin is held for ends on the same date a year after the day it was got, and a sale on that day is still within it
(§ 108 AO with §§ 187(1) and 188(2) BGB). A coin got on 29 February is held for more than a year from 1 March the year after (§ 188(3) BGB).
Days are German days (Europe/Berlin); the letter takes the times the wallet records (Rz. 55).

**Which coins a sale uses.** The letter starts from the coins actually sold. Where that can't be told, as with coins of one kind, the coins of
one kind got first count as sold first for the year, the value is the average cost, and first in, first out may be used for the value too, to
keep it simple (Rz. 61). The page uses first in, first out for both. This is done wallet by wallet (Rz. 62): each XRPL address and each
exchange file is a wallet of its own, with its own order. Coins sent between a person's own wallets take their days and costs with them, the
oldest first, and go into the receiving wallet's order by the day they were bought. Coins said to be still yours somewhere the page doesn't
see do the same, and come back with their days. A method chosen for a wallet has to be kept until all its coins of that kind are gone
(Rz. 62), and the page always uses the same one.

**A sale from both sides of the year.** One sale can take coins held for more than a year and coins held for less. The page splits it by
how many coins come from each: each part gets that share of the sale price, and the cost of its own lots. Only the part held for a year or
less is taxed, and it is the part that goes in the statement for Anlage SO.

**The limit and losses.** A year's gains and losses from private sales are set against each other, and the total is tax free if it is less
than €1,000 (§ 23 Abs. 3 Satz 5 EStG; €600 up to 2023, Rz. 53). It is a limit, not an allowance: at €1,000 or more, all of it is taxed, at the
person's own income tax rate, which the page can't know. The limit counts all of a person's private sales, not just these, and each spouse has
their own. A loss can only be set against private sales: it goes back to the year before and then forward (§ 23 Abs. 3 Sätze 7 und 8 EStG
with § 10d). The page shows the loss to carry but doesn't carry it, since it doesn't know the other years' figures.

**Gifts.** A sale is a transfer for something in return (Rz. 54), so a gift isn't one, and the page lists gifts apart. Coins received as a
gift take over the giver's day of buying (§ 23 Abs. 1 Satz 3 EStG), so the question about coins that arrived asks for that day and what they
cost the giver.

**Income.** Staking rewards are other income under § 22 Nr. 3 EStG (Rz. 48), and the coins are bought at their value then. Such income is
tax free if it comes to less than €256 in the year, with any other such income (§ 22 Nr. 3 Satz 2). An airdrop for which nothing was done may
be a gift instead (Rz. 74), and one for which something was done is income (Rz. 70 to 73, 75). The page has one answer, "income that day",
for these, lists them apart with the €256 limit, and says to ask a tax adviser.

**Euro and prices.** Values are US dollar values turned into euro at the ECB's reference rate for the day, or the last day before it. Source:
ECB statistics. A swap's XRP is valued at Kraken's XRP/USD close for the day, and RLUSD and USDC at US$1. The letter accepts a trading
platform's price, naming Kraken, and a daily closing price applied the same way throughout (Rz. 43 and 91).

**The return.** Anlage SO for 2025 has a section for crypto-assets for the first time: line 45 asks whether any were sold, lines 46 to 51
take one sale with its days, sale price, cost and costs of selling, and line 59 takes further sales "laut gesonderter Aufstellung", a
separate statement. The Excel file's "Anlage SO" sheet for each year is that statement: each taxed part of a sale with the crypto-asset, the
days bought (first and last, when it took several lots) and sold, the sale price, the cost, the costs of selling and the gain or loss, with the
year's total, the limit, the taxable figure and any loss as formulas. Lines 14 and 15 take staking and similar income. Before 2025 crypto-
assets went with other assets.

**What isn't done.** Network fees are left out, though fees for a sale can come off it (Rz. 59). Average cost isn't offered. Pools aren't
dealt with in the letter, so joining or leaving one is treated as a swap for its shares, and the page says to ask an adviser. Trading often
enough to be a business (Rz. 52) is outside it. Losses from other years aren't brought in.

**Checked.** A separate program, written from the rules above with its own German days, its own year-end dates, its own euro lookup and its
own wallet-by-wallet lots, worked out every sale again on 18 saved sets of real wallets, 26 wallets in all, four of the sets with several
wallets and hundreds of transfers between them: 18,009 sales, of which the page could fully work out 13,130. Every one matched to the cent on
its taxed and untaxed parts, their days and their amounts, all 25 years agreed on the total, the taxable figure, the loss and the untaxed
gain, and the coins still held matched by day and cost. It uses the page's limits for rounding, without which it kept a few scraps of a
transfer between a person's own wallets as sales. Two figures planted wrong in a copy were both caught. LibreOffice recalculated every formula
in the Excel files of four of those sets, 6,443 in all, and got the same results, and a total planted wrong was caught. The Irish, Spanish and
Indian figures for the 18 sets are byte for byte what they were before the engine gained its wallet-by-wallet mode.
