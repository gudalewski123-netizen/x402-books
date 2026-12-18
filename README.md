# x402 Books

A pool scoreboard and six free reports for the XRP Ledger. There is no sign-up, and nothing here ever needs a wallet secret.

**[Pool scoreboard](https://x402-books-production.up.railway.app)** shows which pools beat holding, and what $1,000 became from any
date. No wallet needed.
**[Pool earnings](https://x402-books-production.up.railway.app/pools)** shows whether funding a pool beat holding the same coins.
**[US swap tax](https://x402-books-production.up.railway.app/us)** works out the gain or loss on every token a wallet swapped, laid out like Form 8949.
**[Canada swap tax](https://x402-books-production.up.railway.app/ca)** does it in Canadian dollars at average cost, with the 30-day superficial loss rule, for Schedule 3.
**[Ireland swap tax](https://x402-books-production.up.railway.app/ie)** does it in euro, first in first out, with the €1,270 exemption and the tax due by 15 December and 31 January.
**[Spain swap tax](https://x402-books-production.up.railway.app/es)** does it in euro for the Renta, first in first out, with the savings scale and the lines for the section on virtual currencies.
**[India swap tax](https://x402-books-production.up.railway.app/in)** does it in rupees for the 30% tax on virtual digital assets, first in first out, with a loss counted as nil and every transfer laid out for Schedule VDA.
**[Germany swap tax](https://x402-books-production.up.railway.app/de)** does it in euro under the one-year rule, first in first out wallet by wallet, with the €1,000 limit, the statement for Anlage SO, and when the coins still held become tax free.
**[Japan swap tax](https://x402-books-production.up.railway.app/jp)** does it in yen as miscellaneous income, by the total or the moving average as on the tax agency's calculation sheet, with the ¥200,000 rule for filing.
**[UK swap tax](https://x402-books-production.up.railway.app/swaps)** does the same in sterling, with figures for the UK tax return.
**[UK pool tax](https://x402-books-production.up.railway.app/tax)** lists every time a wallet joined or left a pool, in sterling, with figures for the tax return.
**[x402 payments](https://x402-books-production.up.railway.app/payments)** turns an address's x402 payments into books.

![The pool earnings report, showing fees earned, price moves and the result against holding](docs/pool-earnings.png)

## Pool scoreboard

![The pool scoreboard, showing what $1,000 became in one pool and how every large pool did against holding](docs/pool-scoreboard.png)

Pick a pool and a date to see what $1,000 became in the pool, held as the same two coins, or kept in XRP. Below that, the XRP pools that
were large when the period began, with the fees it earned, what price moves cost and the result against holding.

Pools that collapsed are included. Leaving them out would make pools look better than they were.

It also asks whether past fees say anything about what comes next: on 116 Mondays, the pools with the highest past fees went on to beat
holding 62% of the time over the next three months, and the lowest 16%.

[Every pool](https://x402-books-production.up.railway.app/pool) has a page of its own, such as
[XRP/RLUSD](https://x402-books-production.up.railway.app/pool/rhWTXC2m2gGGA9WozUaoMm6kLAVPb1tcS3). They are plain HTML, so they work without scripts and search engines can read them.

[How it is worked out](docs/scoreboard-design.md) covers the method, how the pools were found and what it can't tell.

**Check it yourself.** This works out results picked at random a second way, with other servers, other ledger calls and Coinbase prices:

```bash
python3 scripts/check-scoreboard.py https://x402-books-production.up.railway.app
```

The same figures as JSON: `GET /api/board`, and `GET /api/board/POOL` for one pool's weekly history.

## Pool earnings

A pool's fee rate doesn't tell you whether you came out ahead, because a pool sells whichever coin is rising. For each pool a
wallet is in now, the report shows:

- the fees it earned
- what price moves cost
- the difference against holding the same coins
- the coins that went in, came out and are there now

It reads everything from the ledger itself, not from a data provider. [How it is worked out](docs/pools-design.md) covers the
method and what it can't tell.

**Check the figures yourself.** `scripts/check-pools.py` works them out a second way, in another language and from different
ledger data. It agreed on all 102 real positions compared before launch.

```bash
python3 scripts/check-pools.py rADDRESS https://x402-books-production.up.railway.app
```

The same report as JSON: `GET /api/pools?address=r...`

## US swap tax

For US federal tax, swapping one token for another sells the first, and each sale needs its own line on Form 8949. This reads a wallet's whole
history and works out every line: when the coins were bought and sold, proceeds, cost, and whether the gain is short-term or long-term. The
Excel file uses the form's own columns.

Each sale uses the coins acquired first in that wallet, which is the default since 2025. For coins that came from or went somewhere else, the page
asks what they were. Add your exchange's file (Kraken or Coinbase, or a list of your own) and XRP you withdrew from it brings what it cost there and
when you bought it, so those questions go. The sums are done in the page, so your answers and files are never sent anywhere.

[How it is worked out](docs/us-swap-design.md) covers the method, the questions, and where the rules aren't settled, such as pools.

Below the sales, **What you still hold** shows what the coins still in the wallets cost, what they are worth today, and the gain or loss if
they were sold now, short-term and long-term apart. Today's values come from `GET /api/held?address=r...`: XRP at Kraken's latest price,
RLUSD and USDC at $1, other tokens through their XRP pool, and pool shares at their part of what the pool holds.

The same movements as JSON: `GET /api/swaps?address=r...&money=usd`.

## Canada swap tax

For Canadian tax, swapping one token for another disposes of the first. Every coin of one kind is one pool, wherever it is held, at its average
cost (the adjusted cost base). A loss isn't allowed when the same coin was bought in the 30 days before or after and was still held 30 days
after (a superficial loss), and the amount goes onto the cost of the coins held. The page gives the year's proceeds, gain or loss and taxable
half for Schedule 3, line 7, and the Excel file lists every disposition.

Dollar values from the ledger are turned into Canadian dollars at the Bank of Canada's daily rate, which the CRA asks for. The rates are saved in
`src/cad-rates.json` back to January 2017 and topped up from the Bank's feed (`GET /api/cad-rates`). Exchange files work as on the US page, in
Canadian dollars, and the exchange's own sales are included, since nobody reports them for you.

The page also shows what is still held, at its adjusted cost base and at today's value in Canadian dollars, with the gain or loss if it were
sold now.

[How it is worked out](docs/ca-swap-design.md) covers the method and where the rules aren't settled.

## Ireland swap tax

For Irish capital gains tax, a swap disposes of the first token. A disposal uses the coins of that kind acquired first, wherever they are held
(section 580, which reaches assets dealt in without identifying the individual items). The four-week rule is written for shares, so it isn't
applied. The page gives the year's gains, losses, the €1,270 exemption and the tax, at 33% before 7 October 2026 and 31% from then. When a year
has both rates it shows a range, because Revenue's pages don't say which gains losses come off. It splits the tax into what is due by 15
December, on disposals to 30 November, and by 31 January, on December's, and the Excel file lists every disposal with its acquired date.

Dollar values from the ledger are turned into euro at the ECB's daily reference rate (Source: ECB statistics). The rates are saved in
`src/eur-rates.json` back to January 2017 and topped up from the ECB's data API (`GET /api/eur-rates`). Exchange files work as on the US page,
with a typed list in euro. The page also shows what is still held, at cost and at today's value in euro.

[How it is worked out](docs/ie-swap-design.md) covers the method and where the rules aren't settled.

## Spain swap tax

For the Spanish Renta, selling, swapping or spending a crypto-asset gives a gain or loss in the savings base. A disposal uses the coins of that
kind acquired first, wherever they are held, as the tax agency's manual says. The page gives the year's gains, losses and net figure, the tax on
the savings scale of that year as if these were the only savings income, and the loss to carry forward for four years. It groups the year's
disposals by coin and by what they were given for, the way the return's section on virtual currencies asks for them. A loss on a gift isn't
counted. Whether the rule that holds a loss when the same asset is bought back within a year (art. 33.5.e) reaches crypto-assets isn't
settled, so the page gives the figures both ways. The Excel file has the year's sums and the tax as formulas.

The euro rates are the ECB's, as on the Irish page. Days are Madrid days. The Basque Country and Navarre aren't covered.

[How it is worked out](docs/es-swap-design.md) covers the method and where the rules aren't settled.

## India swap tax

India taxes the income from each transfer of a virtual digital asset at 30%, under section 115BBH of the Income-tax Act, 1961 for transfers
from April 2022, and section 194(1) (Table: Sl. No. 4) of the Income-tax Act, 2025 from April 2026. Swapping one coin for another is a
transfer. Only the cost of acquisition comes off, and a loss counts as nil: it can't be set off against any other income, even another
transfer's gain, or carried forward. The page gives each tax year's income, the 30% tax and the 4% cess, and lays out every transfer the way
Schedule VDA of the return asks, with its date of acquisition, date of transfer, cost and consideration. The law doesn't say which coins a
transfer uses, so the ones acquired first go first, wherever they are held. A gift a person makes isn't taxed as a transfer, so gifts are
listed apart. Surcharge depends on the person's other income, so it isn't worked out.

Rupees come from the ECB's reference rates: its dollars for a euro over its rupees for a euro. Days are Indian days, and tax years run from
April to March.

[How it is worked out](docs/in-swap-design.md) covers the method and where the rules aren't settled.

## Germany swap tax

Germany taxes a sale or swap of a crypto-asset as a private sale only if the coins were held for a year or less (§ 23 Abs. 1 Satz 1 Nr. 2
EStG). A swap sells the one coin and buys the other, so the year starts again. A year's gains and losses on coins held for a year or less
are set against each other, and the total is tax free if it is under €1,000 (€600 up to 2023); otherwise all of it is taxed at the person's
own rate. As the Federal Ministry of Finance's letter of 6 March 2025 says, each wallet's coins go first in, first out, by themselves, so the
page keeps each wallet and exchange apart, and coins sent between a person's own wallets take their days of buying with them. A sale that
takes coins held over a year and coins held for less is split between them. The page gives each year's figures, the separate statement for
Anlage SO with every taxed sale, and when the coins still held become tax free. A gift isn't a sale. Staking income is listed apart, with
its own €256 limit.

The euro rates are the ECB's, as on the Irish page. Days are German days.

[How it is worked out](docs/de-swap-design.md) covers the method and where the rules aren't settled.

## Japan swap tax

Japan taxes the income from selling, spending or swapping a crypto-asset as miscellaneous income (雑所得), at the person's own rate, as the
National Tax Agency's FAQ on crypto-assets says. Each kind of coin has one average cost wherever it is held: the total average method
unless the person chose the moving average, and the page does both. It follows the agency's calculation sheet coin by coin, rounding each
coin's sales down and its costs up to a yen, and the Excel file has that sheet for each year with its sums as formulas. A loss in all counts
as nil and isn't carried forward. The page says on which side of ¥200,000 the year falls, the limit below which a salaried person needn't
file, and gives a gift as sold at its value. Staking income is listed apart.

The yen rates come from the ECB, as its dollars for a euro over its yen for a euro. Days are Japanese days.

[How it is worked out](docs/jp-swap-design.md) covers the method, the coming 20% tax and what isn't done.

## UK swap tax

For UK Capital Gains Tax, swapping one token for another counts as selling it. This reads a wallet's whole history and works out the gain or
loss on each coin, matched in HMRC's order, with the figures for the tax return and an Excel file.

A token bought and sold in the wallet needs nothing from you. For coins that came from or went somewhere else, the page asks what they
were. You can add your other wallets and your exchange's XRP trades, because HMRC averages a coin's cost across everywhere you hold it. The
sums are done in the page, so your answers and files are never sent anywhere.

[How it is worked out](docs/uk-swap-design.md) covers the method, the questions and what it leaves out.

The same movements as JSON: `GET /api/swaps?address=r...`. When `complete` is false, ask again and it carries on. `GET /api/xrp-prices` gives XRP's
close in pounds for each day.

## UK pool tax

For UK Capital Gains Tax, joining or leaving a pool can count as selling something. For every join and exit, including pools left
long ago, this gives the date, tax year, coins, sterling values and transaction, with an Excel file for an accountant. It also works
out the gain on the pool shares, matched in HMRC's order.

It follows HMRC's published examples, and the tests check it against six of them.
[How it is worked out](docs/uk-tax-design.md) covers the method, what it leaves out, and the change planned for April 2027.

The same records as JSON: `GET /api/tax?address=r...`. When `complete` is false, ask again and it carries on.

## In the Xaman wallet

[/xaman](https://x402-books-production.up.railway.app/xaman) is the site as an app inside Xaman, the XRP Ledger wallet. Xaman tells it
which wallet opened it, so there is no address to copy: the person taps their country and gets the same report as on the site. It needs a
Xaman developer account and its public key in `XAMAN_API_KEY`; until then it says it isn't set up. [docs/xaman.md](docs/xaman.md) has the
steps and what is still to try on a phone. Any tax page can also be opened with an address after its `#`, as `/jp#r…`, and starts with it.

## x402 payments

Every x402 payment to or from an address, with dates, US dollar values, who is paying, an Excel file and draft monthly journal
entries. An AI agent can buy the same report at `GET /v1/report?address=r...&days=30` when the site's owner has switched
payments on. They are off on the site above.

## Run it

You need Node 22.

```bash
npm install
npm test
npm start
```

Then open http://localhost:4020. To put your own copy online or sell reports to agents, see [docs/hosting.md](docs/hosting.md).

To try a paid report on the XRPL test network, run these. Setup makes two throwaway Testnet wallets with no real value and saves
them in `.env`. Don't share that file.

```bash
npm run testnet:setup
npm start
npm run testnet:buy
```

## What to know

- **Pool earnings:** only pools the wallet is in now are covered. A pool needs XRP or official RLUSD or USDC in it for dollar figures.
  Reading stops after 25 seconds, and asking again carries on from there.
- **Not tax or investment advice.** The UK pool tax page covers one wallet, and the ledger can't show what coins you sent in had cost.
- **Counting use:** the app logs how many times pages are opened and reports are made each day. It never logs a wallet address or who
  made a report.
- **x402 payments:** a scan stops at about 6,000 ledger entries or 20 seconds, and the report says how far back it got.
- **Free use:** 20 new reports per visitor every 10 minutes, and 4 being made at once. Paying agents get up to 10 at
  once. Set in `src/server.js`.
- **Claw Credit** is an estimate based on who first funded a wallet. The funding wallets are listed in
  `src/constants.js` and will go out of date as new ones appear.
- **XRP prices** are Kraken daily closes, in dollars and pounds, from March 2024. Earlier ones are Bitstamp's, in dollars only, from January 2017.
- **Paid reports** can be collected again for an hour with the same signature. A restart forgets this, but first finishes
  any sale in progress.
- **One copy only.** Price quotes are kept in memory, so two copies would not recognise each other's.
- **Node 22** gets security fixes until 30 April 2027. Move to a newer version before then.
- **Journal entries** are drafts. They leave out gains and losses on XRP spent, which need your cost basis.

## Contributing

Bug reports and pull requests are welcome. If a pool looks wrong, please include its address and the ledger number from the JSON
report. Run `npm test` before sending a change.

Written with [Claude Code](https://claude.com/claude-code), an AI coding tool.

[MIT licence](LICENSE)
