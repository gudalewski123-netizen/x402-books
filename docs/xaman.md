# The Xaman version

Xaman is the wallet most XRP Ledger people use. Apps can run inside it, as "xApps", and an xApp is told which wallet opened it, so the
person has nothing to copy. `/xaman` is x402 Books as an xApp: it reads the wallet from Xaman, suggests a country from the currency and
language set in Xaman, and opens that country's tax page for the wallet, in the same screen.

## How it works

- Only `/xaman`, and only when Xaman opens it, loads Xaman's own script (`https://xumm.app/assets/cdn/xumm.min.js`). The site's security
  headers let that one page load it and talk to Xaman; every other page still allows nothing but the site itself. Opened in an ordinary
  browser, `/xaman` loads nothing from Xaman and points to the tax pages.
- The script gives the page the wallet's address (`xumm.user.account`) and, from Xaman's start-up data (`xumm.environment.ott`), the
  person's currency and language. The theme comes from the `xAppStyle` Xaman adds to the address: Light is light, and Dark, Moonlight and
  Royal are dark, with Xaman's background showing through.
- The country pages are loaded into the Xaman page as they are, one at a time, so they behave exactly as on the site.
- As Xaman asks, links to other pages open in the phone's browser (`xumm.xapp.openBrowser`), and nothing is kept in browser storage: the
  "keep my answers" box is hidden.
- Xaman's documents don't say whether a page inside Xaman can save a file. When someone downloads the Excel file, the page also offers to
  open the same report in the phone's browser. That link carries the wallet after a `#` (`/jp#r…`), which a browser never sends to the
  server; any tax page opened that way fills in the address and starts. The answers don't travel with it.

The key in the page is Xaman's public API key, which works only for this app and the addresses set for it. The secret that goes with it
is never needed and must never be put in the site.

## Setting it up (the owner does this)

1. Make an account at https://apps.xumm.dev and create an application for x402 Books. Xaman asks developers who publish an xApp to verify
   who they are.
2. In the application, set it up as an xApp, with `https://x402-books-production.up.railway.app/xaman` as its address. Note the xApp's
   identifier.
3. Copy the application's API key (not the secret) into Railway as the variable `XAMAN_API_KEY`, and deploy. The live check then says the
   key is set.
4. Add your own phone as a tester: its Device Identifier is in Xaman under Settings, then Advanced. A new xApp is open to its developer and
   up to 10 testers until it is reviewed.
5. Open `https://xumm.app/detect/xapp:<identifier>` on that phone and try it: a country, the report, a link, and the Excel download.
   Say whether the file saved; if it doesn't, the "Open in my browser" button is the way.
6. To let everyone open it, ask Xaman for a review through the Xaman Support xApp. They ask for public source code (the GitHub repository),
   a privacy policy (`/privacy`) and terms (`/terms`), support details, and a clear statement that the app is independent of XRPL Labs
   and Xaman, which the page's footer gives. Xaman says a review usually takes one to two weeks, and every change needs another.

## What isn't known until it runs in Xaman

- Xaman's documents and its script disagree on the name of the start-up data's fields. The page reads the currency from
  `user_device.currency` or `currency`, and works without either: it then suggests nothing and lists every country.
- Whether the Excel file saves inside Xaman, on iPhone and on Android.
- Whether Xaman's script needs anything the security headers don't yet allow. If the page stays on "Opening your wallet…", look at the
  phone's errors with Xaman's debugging guide and widen the `/xaman` policy in `src/server.js` only as far as needed.

Sources: Xaman's developer documents at https://docs.xaman.dev (xApps, requirements, publishing and review, the JavaScript SDK) and the
SDK's code at https://github.com/XRPL-Labs/Xumm-Universal-SDK.
