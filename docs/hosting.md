# Running your own copy

The app is set up for [Railway](https://railway.com). The commands below use `https://YOUR-SITE` for the address Railway gives you.

**Keep it running.** New Railway accounts start on a trial. The app stops after 30 days or $5 of usage, whichever comes
first. The Hobby plan is $5 a month with $5 of usage included, which should cover this app: it uses about 190 MB of memory.
Choose it on [Railway's plans page](https://railway.com/workspace/plans). You can set a spending limit there too.

Run the commands below in this folder.

**Switch on payments.** Use a wallet you hold yourself, not an exchange deposit address. Only ever type the public address,
which starts with r. Check the wallet first:

```bash
npm run wallet:check -- rYOURADDRESS
```

```bash
npx @railway/cli variable set PAY_TO=rYOURADDRESS PAY_NETWORK=xrpl:0
```

Wait a minute for the restart, then check the site from outside. It should say `REAL MONEY` with your price and address.
This never pays for anything.

```bash
npm run live:check -- https://YOUR-SITE
```

**Prove it with one real payment.** This spends real money: 0.05 RLUSD plus a tiny network fee. Make a second, small wallet
just for this, with about 2 XRP and 1 RLUSD in it. Run this yourself in a Terminal window, with your receiving address at
the end:

```bash
npm run live:buy -- https://YOUR-SITE rYOURADDRESS
```

It asks for the small wallet's secret, which never shows and is never saved or sent. Then it shows the amount and both
wallets, and pays only if you type `PAY`. It stops if the price is above 0.05 RLUSD, the currency isn't official RLUSD, or
the money would go to any other wallet. Never put a secret in the command itself, a file or a chat. Paying yourself moves
your own money between wallets, so don't book it as a sale.

If it ends without a clear answer, look up the reference it printed before you try again.

**Stop selling:** delete `PAY_TO` in Railway's Variables tab.

**Publish a change to the app:**

```bash
npx @railway/cli up
```

**Change how Railway runs it:** edit `.railway/railway.ts`, then run this. It shows the changes before making them.

```bash
npx @railway/cli config apply
```

**The scoreboard** reads every pool again when the app starts and then every six hours. Each start also fills in any Mondays missing from
`src/pool-history.json`, which takes about a minute a week. Run this every few months, then publish, to keep starts quick:

```bash
node scripts/pool-history.mjs
```

**Help people find it:** the site lists its pages for search engines at `/sitemap.xml`, with a page for each pool that is or was large. To
have Google read it sooner, add the site at https://search.google.com/search-console and submit that address.

**See how much it is used:** each line is one day's running total of pages opened, reports made and people who made one. A restart
starts a new total.

```bash
npx @railway/cli logs --lines 5000 --filter usage
```

**Undo a bad update:** open the earlier deployment in Railway and choose Rollback. The trial keeps earlier ones for 24
hours and the Hobby plan for 72.

| Setting | Value |
|---|---|
| `PAY_TO` | Your public XRPL address. If it can't receive RLUSD, the app keeps payments off and says why in its logs. |
| `PAY_NETWORK` | `xrpl:0` for real money. Anything else stays on the test network. |
| `PAY_PRICE` | RLUSD per report. Default `0.05`, at most `100`. |
| `PUBLIC_URL` | Only if you use your own domain, such as `https://books.example.com` |

Never put a wallet secret or `TESTNET_BUYER_SEED` in Railway. `.railway/railway.ts` sets everything else.

**On another host:** use Node 22 and the start command in `.railway/railway.ts`. Change `VISITOR_HEADER` to the header that host
fills with the visitor's address, run one copy only, and allow 120 seconds to shut down.
