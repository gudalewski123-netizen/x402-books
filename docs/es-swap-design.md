# Spain swap tax: how it is worked out

The Spanish page reads the same record as the US, Canada and Ireland pages: a wallet's every movement, with its value in US dollars. It does
all the sums in the browser, so answers and exchange files are never sent anywhere. The first-in first-out engine is shared with the Irish page
(`public/fifo.js`).

**Disposals.** Selling a crypto-asset for money, swapping it for another one, or spending it gives a gain or loss in the savings base
("renta del ahorro", Ley 35/2006 del IRPF, arts. 33 and 46.b). The tax agency's Manual práctico de Renta 2025 says so in "Compra y venta de
monedas virtuales". A swap ("permuta") is valued at the higher of the market value given and the market value received (art. 37.1.h). On the
ledger a swap has one value for both sides, so that is the value used. A gift is disposed of at its market value. Moving coins between your
own wallets is not a disposal.

**First in, first out.** The manual applies first in, first out to crypto-assets as homogeneous goods, even when they were bought and sold on
different exchanges. The page keeps the lots of each coin in the order they were acquired, across every wallet, exchange file and anywhere else
you said coins went that is still yours. A disposal takes from the oldest lots.

**Losses not counted.** Under art. 33.5(c), a loss on a gift isn't counted. A gain on a gift is.

**The one-year rule.** Art. 33.5(e) doesn't count a loss when the person acquires the same asset again within the year after the disposal. The
loss counts when those are sold. The two-month and one-year rules in 33.5(f) and (g) are for "valores o participaciones" and aren't applied.
Whether 33.5(e) reaches crypto-assets is not settled. The manual doesn't apply it to them, and no published ruling of the Dirección General de
Tributos decides it. V1613-25 applied it to foreign currency. So the page works the year out both ways. The main figures follow the manual. The
second set applies 33.5(e). Each loss takes the first acquisitions of the same coin after it, up to a year later, that no earlier loss has
taken. The part held is the loss times the share of the units bought back, and it goes onto the cost of the coins bought back, so it comes in
when they are sold. Which acquisitions there are doesn't depend on costs, and a held loss only changes costs after it. So one run through the
record in order, adding each held loss to the coins still to be acquired, gives the exact answer. When a year after a loss isn't over, the page
says more can be held.

**The year.** Gains less losses of the year form the net figure in the savings base. The tax shown is the savings scale, with the state's half
(art. 66) and the regions' half (art. 76) added together, as if these gains were the person's only savings income:

| Years | Up to €6,000 | €6,000 to €50,000 | €50,000 to €200,000 | €200,000 to €300,000 | Above €300,000 |
|---|---|---|---|---|---|
| 2016 to 2020 | 19% | 21% | 23% | 23% | 23% |
| 2021 and 2022 | 19% | 21% | 23% | 26% | 26% |
| 2023 and 2024 | 19% | 21% | 23% | 27% | 28% |
| 2025 on | 19% | 21% | 23% | 27% | 30% |

These come from the consolidated text on the BOE and its earlier versions (Ley 26/2014, Ley 11/2020, Ley 31/2022 and Ley 7/2024). The page
doesn't work out years before 2016. The scale is the same in every region, except the Basque Country and Navarre, which have their own income
tax and aren't covered. A net loss can be set against gains in the next four years, and against up to 25% of the year's interest and dividends
(art. 49). The page says how much there is to carry forward. Losses carried from earlier years aren't added, since the page can't know them.

**For the return.** The return has a section for "Ganancias y pérdidas patrimoniales derivadas de la transmisión o permuta de monedas
virtuales". It asks for each coin, and for each kind of thing it was given for, the value of transmission and the value of acquisition. The
page groups the year's disposals that way: given for another crypto-asset (swaps on the ledger), for money (sales on an exchange whose file you
added), given away, or something else you said you got. It doesn't give box numbers. The Renta 2026 return is filed from April to 30 June 2027.

**Euro.** US dollar values are turned into euro at the ECB's euro reference rate for the day, or the last one before it, up to six days back.
Source: ECB statistics. These are the same rates as the Irish page uses (`src/eur-rates.json` and `GET /api/eur-rates`). A swap's value comes
from its official RLUSD or USDC at US$1 each, or from Kraken's XRP/USD close for the day, as on the US page. Days are Madrid days.

**Exchange files.** Kraken, Coinbase or a typed list (Date, Type, XRP, Euro, dates written 2025-05-01), as on the Irish page.

**What it leaves out.** Fees: those directly tied to a purchase or sale count (art. 35), but network fees are left out. Staking and other
income, which is listed apart because it is capital income, not a gain. Pools, which the tax agency hasn't addressed and the page treats as
swaps for the pool's shares. Dealing as a business, whose profits are business income. NFTs. It is a record to check with a tax adviser, not
tax advice.

**Checked.** On 14 real wallets a separate program, written from the rules above with its own Madrid days, rate lookup and scale, worked out
every disposal a second time: 10,113 in all, of which the page could fully work out 5,395. It worked out the one-year rule a different way,
running the whole record again and again until the held losses stopped changing, which took up to 67 rounds. Every disposal matched to the cent
both ways, including the 3,033 with a held loss, and so did the net figure and the tax for all 21 tax years both ways. LibreOffice recalculated
every formula in the Excel file for three of those wallets and for a made-up wallet with gains running through every band in years with
different scales, and all 6,362 gave the same results.
