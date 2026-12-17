# How the pool scoreboard is worked out

**Why.** Pools advertise fees and yield. Neither says whether people who funded the pool came out ahead of simply keeping their coins.
Nobody should need to own a pool share to find out.

**What it does.**
- *Time machine:* pick a pool and a start date, and see what $1,000 became in the pool, held as the same two coins, or left in XRP.
- *Scoreboard:* the XRP pools that held at least 10,000 XRP at the start of the period, with the fees it earned, what price moves cost,
  and the result against holding.

**Collapsed pools count.** A list of today's biggest pools would leave out the ones that failed and look better than the truth. So a
pool is listed for a period if it was big when the period *started*, whatever happened next. To find them, 3,000
ledgers were read from across the time pools have existed, noting every pool that was touched and the XRP it held. Added to those are
today's largest, as listed by XRPScan. On its own the reading found 76 of the 83 pools that hold over 10,000 XRP today, and the list
supplied the other 7. Nothing supplies the same gap for the past, so some pools that were large once and hardly ever traded will be missing.

**The history.** For each of those pools, the ledger gives the coins and shares at 00:00 UTC every Monday since April 2024. That is in
`src/pool-history.json`, made by `scripts/pool-history.mjs`. The running site adds each new week, and reads every pool again every six
hours, all at one ledger.

**The sums.** For a pool holding `x` XRP and `y` tokens with `L` shares in issue:
- price of the token in XRP: `p = x / y`
- growth of one share: `g = √(x × y) / L`, which only fees can raise
- fees earned: `g₁ / g₀ − 1`
- cost of price moves, where `r = p₁ / p₀`: `2√r / (1 + r) − 1`
- against holding: `(1 + fees) × (1 + price moves) − 1`

Dollars use the Kraken XRP/USD price at that moment, which for a Monday is Sunday's close. The token is priced at the pool's own rate.

**Do past fees say anything?** On every Monday with three months of history either side, the pools holding at least 10,000 XRP that day are
sorted by the fees they earned over the 13 weeks before and split into four equal groups. Each is then compared with holding over the
next 13 weeks, using nothing that wasn't known on that Monday to sort them. Days with fewer than 20 pools are skipped.
- Using every Monday means no start date was picked. Judging only every thirteenth Monday gave a lowest group between 16% and 27% and a
  highest between 58% and 67%, depending on the week it began. Those counted wins too small to show; the page doesn't.
- The Mondays overlap and the same pools come up again and again, so this is far fewer than 116 separate tests.
- Why it works: against holding, price moves can only cost a pool. A pool that earns no fees can't come out ahead.
- The group with the highest fees also has the most results over 10% behind holding, so the page says so beside the headline.

Who held the pool's shares and what the coin's issuer could do were tested too, as they stood one and two years ago. One wallet holding most of
a pool didn't go with worse results, so the page doesn't call it a warning sign.

**What it can't tell.** It assumes the money went in and came out at the pool's rate. In a small pool, $1,000 would move the price. It
leaves out network fees and tax. It shows what happened, which isn't a guide to what will. It isn't investment advice.
