# Canada swap tax: how it is worked out

The Canada page reads the same record as the US page, a wallet's every movement with its value in US dollars, and does all the sums in the
browser, so answers and exchange files are never sent anywhere.

**Dispositions.** Trading one crypto-asset for another, selling it, spending it or giving it away is a disposition (CRA, Guide for crypto-asset
users, "Crypto-asset dispositions"). Proceeds are what was received, at its fair market value. A gift is disposed of at what it was worth
(T4037, "Other transfers of property"). Moving coins between your own wallets is not a disposition.

**Average cost.** Identical properties are one group, and their adjusted cost base is the average cost of each, worked out again at each
purchase. A disposition doesn't change the average (T4037, "Identical properties"; Income Tax Act s. 47). So the page keeps one pool for each
coin across every wallet, every exchange file and anywhere else you said coins went that is still yours. A coin answered as bought earlier joins
the pool on the day it was bought, at noon in Toronto.

**The 30-day rule.** A loss is a superficial loss when you, or someone affiliated with you, acquired the same property in the 30 days before or
after the disposition and still held it 30 days after. It can't be deducted, and is added to the adjusted cost base of the property that replaced
it (T4037, chapter 5; the CRA's "Capital losses and deductions" page). The CRA's pages don't say what happens when fewer units were bought back
than sold. The page uses the usual reading: the part not allowed is the loss times the least of what was sold, what was acquired in the 61 days
and what was held at the end, over what was sold. That amount goes onto the pool once enough of the replacement coins are held. Because it changes
later costs, the page works the year out again until nothing changes. The page only sees your own wallets and files, not a spouse's or a company's.
When the 30 days after a loss aren't over yet, the line is marked, since what is allowed can still change.

**Canadian dollars.** Amounts in another currency are converted at the Bank of Canada exchange rate in effect on the day of the transaction
(Schedule 3 instructions, "Foreign currencies"). The page uses the Bank's daily USD/CAD average for the day, or the last business day before it,
up to six days back. Days are Toronto days. A swap's US dollar value comes from its official RLUSD or USDC at US$1, or from Kraken's XRP/USD
close for the day, as on the US page.

**For the return.** Crypto-assets go on Schedule 3, line 7: proceeds on line 15200 and the gain or loss on line 15301 (CRA, "Completing
Schedule 3"). The gain or loss shown leaves out the losses not allowed. Half of a net capital gain is taxable (the inclusion rate is 50%; the
increase announced in 2024 was not proceeded with, as confirmed in Budget 2025). The half shown is right only if the person sold nothing else.

**Exchange files.** Kraken, Coinbase or a typed list (Date, Type, XRP, Dollars, in Canadian dollars, dates written 2025-05-01). Purchases join
the pool. Sales on the exchange are dispositions, because in Canada nobody reports them for you. Withdrawals are matched with arrivals in the
wallets as on the US page, and XRP kept as a withdrawal fee is disposed of for the exchange's service.

**What you still hold.** For each coin still held, the pool's adjusted cost base, what the coins are worth today, and the gain or loss if
they were all sold now. Today's values are read from the ledger when the page opens: XRP at Kraken's latest XRP/USD price, RLUSD and USDC
at US$1, other tokens through their XRP pool, pool shares at their part of what the pool holds, all turned into Canadian dollars at the Bank
of Canada's latest rate. It is a guide, not a tax figure. A coin whose cost isn't known yet, or that has no price today, is listed but left
out of the totals.

**What it leaves out.** Business income: someone who trades often or as a business may have business income instead (CRA guide, "Business
income or capital gain"). Pools, which the CRA hasn't addressed and the page treats as swaps for the pool's shares. Network fees, outlays and
expenses, NFTs, provincial details, and losses carried from other years. It is a record to check with a tax professional, not tax advice.

**Checked.** On 14 real wallets, every disposition the page worked out (more than 10,000, about 2,800 with a loss not allowed) was worked out a
second time by a separate program written from the rules above, with its own Toronto days and rate lookup. All matched to the cent.
