import { $, el, short } from './common.js';
import { PAGES, browserLink, guessPage, inXaman, leaves, themeOf } from './xaman-core.js';

// Xaman's own script, which gives a page opened inside Xaman the wallet's address and lets it hand links to the phone's browser.
const SDK = 'https://xumm.app/assets/cdn/xumm.min.js';
let xaman = null, account = null, chosen = null, opened = 0;

const say = (text, error = false) => { $('message').className = error ? 'error' : ''; $('message').textContent = text; };
const load = (src) => new Promise((done, fail) => document.head.append(el('script', { src, onload: done, onerror: () => fail(new Error('Couldn\'t load Xaman\'s script. Check your connection and open this again.')) })));
const within = (ms, promise, why) => Promise.race([promise, new Promise((_, fail) => setTimeout(() => fail(new Error(why)), ms))]);
const leave = (url) => xaman.xapp.openBrowser({ url });

/** Opens a country's page in this one, for this wallet. Each page is a fresh copy of its module, on a fresh form, so the one before is gone. */
async function open(page) {
  chosen = page; opened += 1;
  for (const id of ['form', 'message', 'result']) { const old = $(id), fresh = old.cloneNode(id === 'form'); old.replaceWith(fresh); }
  $('result').hidden = true; $('saving').hidden = true; $('address').value = account;
  for (const b of $('pick').children) b.setAttribute('aria-pressed', String(b.dataset.page === page));
  try { await import(`./${page}.js?in=xaman-${opened}`); } catch { return say('That page didn\'t load. Check your connection and tap the country again.', true); }
  $('form').requestSubmit();
}

/** Starts the Xaman version with Xaman's script and what Xaman says about the person: their theme, currency and language. */
export async function start(sdk, { style, currency, locale } = {}) {
  xaman = sdk;
  const root = document.documentElement.classList, theme = themeOf(style);
  root.add('xapp'); if (theme && !root.contains('xapp-light') && !root.contains('xapp-dark')) root.add(`xapp-${theme}`);
  $('outside').hidden = true;
  account = await within(20_000, sdk.user.account, 'Xaman didn\'t give this page a wallet. Close it and open it again from your account.');
  if (!account) throw new Error('Xaman didn\'t give this page a wallet. Close it and open it again from your account.');

  // Xaman asks for links to other pages to open in the phone's browser, not inside it, and pages here can't always save a file.
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a || a.download || a.getAttribute('href').startsWith('#') || !(leaves(a.href, location.origin) || a.pathname !== location.pathname)) return;
    e.preventDefault(); leave(a.href);
  }, true);
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.download && chosen) {
      const go = el('button', { type: 'button', className: 'button' }, 'Open in my browser');
      go.addEventListener('click', () => leave(browserLink(location.origin, chosen, account)));
      $('saving').replaceChildren(el('p', {}, 'If the file didn\'t save, Xaman may not let pages save files. Open this report in your phone\'s browser and download it there. Your wallet will be filled in, but your answers stay here, so answer them again there.'), go);
      $('saving').hidden = false;
    }
    return click.call(this);
  };

  const guess = guessPage({ currency, locale }), list = guess ? [PAGES.find((p) => p.page === guess), ...PAGES.filter((p) => p.page !== guess)] : PAGES;
  $('pick').replaceChildren(...list.map((p) => {
    const b = el('button', { type: 'button', className: 'choice', title: p.money }, el('strong', {}, p.label), el('span', {}, p.money));
    b.dataset.page = p.page; b.setAttribute('aria-pressed', 'false'); b.addEventListener('click', () => open(p.page)); return b;
  }));
  $('who').replaceChildren('Wallet ', el('strong', { title: account }, short(account)), guess ? '. Your country is suggested from your Xaman settings: tap it, or another.' : '. Tap your country.');
  $('choose').hidden = false; say('');
  sdk.xapp?.ready?.();
}

async function boot() {
  if (!inXaman(location.search, navigator.userAgent)) return;
  $('outside').hidden = true; say('Opening your wallet…');
  const { apiKey } = await (await fetch('api/xaman')).json();
  if (!apiKey) return say('The Xaman version isn\'t set up on this site yet.', true);
  if (!window.Xumm) await load(SDK);
  const sdk = new window.Xumm(apiKey), ott = (await within(20_000, sdk.environment.ott, 'Xaman didn\'t answer. Close this and open it again.').catch(() => undefined)) ?? {};
  await start(sdk, { style: new URLSearchParams(location.search).get('xAppStyle') ?? ott.style, currency: ott.user_device?.currency ?? ott.currency, locale: ott.locale });
}

boot().catch((e) => say(e instanceof TypeError ? 'Couldn\'t reach the server. Check your connection and open this again.' : e.message, true));
