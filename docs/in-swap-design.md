# India swap tax: how it is worked out

The Indian page reads the same record as the US, Canada, Ireland and Spain pages: a wallet's every movement, with its value in US dollars. It
does all the sums in the browser, so answers and exchange files are never sent anywhere. The first-in first-out engine is shared with the Irish
and Spanish pages (`public/fifo.js`).

**The charge.** Income from the transfer of a virtual digital asset is taxed at 30%. For transfers from April 1, 2022 to March 31, 2026 that is
section 115BBH of the Income-tax Act, 1961, put in by section 28 of the Finance Act, 2022. From April 1, 2026 it is section 194(1), Table: Sl.
No. 4, of the Income-tax Act, 2025. Both texts were read in the Gazette of India. A crypto-asset on a distributed ledger is a virtual digital
asset (1961 Act s. 2(47A); 2025 Act s. 2(111)(d)). "Transfer" has its capital gains meaning, which includes a sale and an exchange, whether the
asset is a capital asset or not (115BBH(3); 194(2)(n) with s. 2(109)). So swapping one coin for another is a transfer, and so is selling or
spending it. A swap is valued at what was received for it. On the ledger a swap has one value for both sides, so that is the value used.

**A loss counts as nil.** Only the cost of acquisition comes off. No other expense or allowance, and no loss, is set off in working out the
income, and a loss from a transfer can't be set off against any other income or carried forward (115BBH(2); the same words in column E of the
2025 Act's table). The notified ITR-2 form for assessment year 2026-27 says it the same way: Schedule VDA has a row for every transfer, its
income column is "enter nil in case of loss", and its total is the "Sum of all Positive Incomes", which goes to item C2 of Schedule CG. So
the page works out each transfer by itself and adds up only the gains. Losses are shown, as counting for nothing.

**Which coins a transfer uses.** The law doesn't say. The page uses first in, first out across every wallet, exchange file and anywhere else you
said coins went that is still yours, as the other pages do. It is the usual way, and the page says to use the same way every year. When one
transfer takes coins acquired on different days, it is still one transfer and one row. Its date of acquisition is the first of those days, and
the Transfers sheet of the Excel file shows that it was several.

**Gifts.** Section 47(iii) of the 1961 Act and section 70(1)(b) of the 2025 Act say a transfer of a capital asset by an individual under a gift
isn't a transfer for capital gains. The page treats a gift you make as not taxed, and lists it apart. Schedule VDA's cost column says that for
coins you received as a gift, the cost is the amount you were taxed on when you got them, or else what they cost the person who gave them. The
question about coins that arrived asks for that.

**The year.** Tax years run from April 1 to March 31, on Indian days (Asia/Kolkata). The page labels them 2025-26 and so on. Up to 2025-26 that
is the previous year, with the assessment year after it. From 2026-27 the 2025 Act calls it the tax year. The tax shown is 30% of the income,
and the 4% Health and Education Cess on that (Finance Act, 2026, s. 2 for assessment year 2026-27 and s. 3 for tax year 2026-27; the cess has been 4% since 2018). Surcharge applies when
total income is over ₹50 lakh and depends on the person's other income, so it isn't worked out. Tax deducted at source on transfers (1961 Act
s. 194S; 2025 Act s. 393(1), Table: Sl. No. 8(vi)) counts towards what is owed. Before April 2022 crypto-assets were taxed under the general
rules, and those years show their transfers but no tax.

**Rupees.** US dollar values are turned into rupees with the ECB's reference rates for the day, or the last one before it, up to six days back:
its US dollars for one euro over its rupees for one euro. Source: ECB statistics. The two series are saved in `src/eur-rates.json` and
`src/inr-rates.json` as published, topped up from the ECB's data feed, and served at `GET /api/eur-rates` and `GET /api/inr-rates`. The page
works out the cross rate. India hasn't said which rate to use for a crypto-asset valued in dollars. A swap's value comes from its official
RLUSD or USDC at US$1 each, or from Kraken's XRP/USD close for the day, as on the US page. Coins worth under ₹100 from or to one account aren't
asked about.

**Exchange files.** Kraken, Coinbase or a typed list (Date, Type, XRP, Rupees, dates written 2025-05-01). Indian exchanges' own exports aren't
read yet, so a typed list is the way to add them.

**What it leaves out.** Network fees. Airdrops, staking and other income, which are taxed apart and listed apart. Pools, which the Income Tax
Department hasn't addressed and the page treats as swaps for the pool's shares. NFTs. Who should deduct tax at source on a swap on the ledger,
where there is no exchange to do it. It is a record to check with a tax adviser, not tax advice.

**Checked.** On 14 real wallets a separate program, written from the rules above with its own Indian days, April-to-March years, rupee
lookup from the two ECB series, and tax and cess, worked out every transfer a second time: 10,113 in all, of which the page could fully work
out 5,395. Every one matched to the paisa on consideration, cost, gain and income, and all 21 tax years agreed on income, losses, tax and
cess. The one difference was a date of acquisition: rounding had left 0.00000002 of a token from an earlier lot, which the separate program
kept as a lot and the page treats as nothing, so the page gives the day of the lot the coins really came from. LibreOffice recalculated every
formula in the Excel files of four of those wallets, 6,504 in all, and got the same results. The Irish and Spanish figures for all 18 saved
wallets are byte for byte what they were before the engine was shared with this page.

**Sources.** Income-tax Act, 2025 (No. 30 of 2025), Gazette of India, https://egazette.gov.in/WriteReadData/2025/265620.pdf. Finance Act, 2022,
https://egazette.gov.in/WriteReadData/2022/234693.pdf. Finance Act, 2026, https://egazette.gov.in/WriteReadData/2026/271439.pdf. ITR-2 for
assessment year 2026-27, Notification No. 46/2026, https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-04/Notification%20No.46_2026.pdf.
