/** The parts of the Xaman version that don't need a page: which tax pages it offers, which to suggest, and how links leave it. */

const ADDRESS = /^r[1-9A-HJ-NP-Za-km-z]{24,33}$/; // 25 to 34 characters in all

/** The tax pages the Xaman version opens, by country, with the money each one works in. */
export const PAGES = [
  { page: 'us', label: 'United States', money: 'US dollars' },
  { page: 'ca', label: 'Canada', money: 'Canadian dollars' },
  { page: 'swaps', label: 'United Kingdom', money: 'sterling' },
  { page: 'tax', label: 'United Kingdom, pools', money: 'sterling, joining and leaving pools' },
  { page: 'ie', label: 'Ireland', money: 'euro' },
  { page: 'es', label: 'Spain', money: 'euro' },
  { page: 'in', label: 'India', money: 'rupees' },
  { page: 'de', label: 'Germany', money: 'euro' },
  { page: 'jp', label: 'Japan', money: 'yen' },
];

const BY_MONEY = { USD: 'us', CAD: 'ca', GBP: 'swaps', INR: 'in', JPY: 'jp' };
const EURO_BY_LANGUAGE = { de: 'de', es: 'es', ga: 'ie' };
const BY_LANGUAGE = { ja: 'jp', de: 'de', es: 'es', ga: 'ie', hi: 'in' };
const BY_REGION = { US: 'us', CA: 'ca', GB: 'swaps', IE: 'ie', ES: 'es', IN: 'in', DE: 'de', JP: 'jp' };

/**
 * The page to suggest from the currency and language the person chose in Xaman, or null when they don't settle it. The euro alone could be
 * Ireland, Spain or Germany, so it needs the language or region too. It is only a suggestion: every country stays a tap away.
 */
export function guessPage({ currency, locale } = {}) {
  const money = String(currency ?? '').toUpperCase(), [language = '', region = ''] = String(locale ?? '').toLowerCase().split(/[-_]/);
  const place = BY_REGION[region.toUpperCase()];
  if (money === 'EUR') return EURO_BY_LANGUAGE[language] ?? (['ie', 'es', 'de'].includes(place) ? place : null);
  if (BY_MONEY[money]) return BY_MONEY[money];
  if (money) return null;
  return place ?? BY_LANGUAGE[language] ?? null;
}

/** True when the page was opened inside Xaman: Xaman adds an xAppToken to the address, and its browser says xumm/xapp. */
export const inXaman = (search, userAgent = '') => new URLSearchParams(search).has('xAppToken') || /xumm\/xapp/i.test(userAgent);

/** Xaman's theme as light or dark: its Light theme is light, and Dark, Moonlight and Royal are dark. */
export const themeOf = (style) => ({ LIGHT: 'light', DARK: 'dark', MOONLIGHT: 'dark', ROYAL: 'dark' })[String(style ?? '').toUpperCase()] ?? null;

/** True for a link to another site, which Xaman asks to open in the phone's browser rather than inside it. */
export function leaves(href, origin) {
  try { const u = new URL(href, origin); return /^https?:$/.test(u.protocol) && u.origin !== new URL(origin).origin; } catch { return false; }
}

/** The same report in the phone's browser: the address goes after a #, which a browser never sends to the server. */
export function browserLink(origin, page, address) {
  if (!PAGES.some((p) => p.page === page)) throw new Error(`No such page: ${page}`);
  if (!ADDRESS.test(address)) throw new Error('Not an XRPL address');
  return `${new URL(origin).origin}/${page}#${address}`;
}

/** The address a page was opened with after its #, or null. */
export const addressIn = (hash) => { const a = String(hash ?? '').replace(/^#/, ''); return ADDRESS.test(a) ? a : null; };
