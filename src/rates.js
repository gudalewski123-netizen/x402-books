import { readFileSync } from 'node:fs';

// The Bank of Canada's daily average rate, Canadian dollars for one US dollar, on each business day since January 3, 2017. The CRA asks for this
// rate on the day of a transaction. Saved here so the page works when the Bank's feed doesn't answer, and topped up from the feed.
const SAVED = JSON.parse(readFileSync(new URL('./cad-rates.json', import.meta.url)));
const FEED = 'https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json';
let last = { at: 0, days: SAVED };

/** Every day's rate, oldest first. When the feed is down, the saved days and any read earlier are used. */
export async function cadRates(fetchFn = fetch, now = Date.now()) {
  if (now - last.at < 6 * 3600_000) return last.days;
  try {
    const known = Object.keys(last.days).at(-1), since = new Date(Date.parse(`${known}T00:00:00Z`) - 14 * 86400_000).toISOString().slice(0, 10);
    const res = await fetchFn(`${FEED}?start_date=${since}`, { signal: AbortSignal.timeout(10_000) }); if (!res.ok) throw new Error(`status ${res.status}`);
    const fresh = {};
    for (const o of (await res.json()).observations ?? []) { const v = Number(o.FXUSDCAD?.v); if (/^\d{4}-\d\d-\d\d$/.test(o.d) && v > 0.5 && v < 3) fresh[o.d] = v; }
    last = { at: now, days: Object.fromEntries(Object.entries({ ...last.days, ...fresh }).sort(([a], [b]) => (a < b ? -1 : 1))) };
  } catch (e) { console.error('Bank of Canada rates not updated:', e.message); last = { ...last, at: now - 5.5 * 3600_000 }; } // try again in half an hour
  return last.days;
}

// The ECB's euro reference rates, kept as published ("Source: ECB statistics"): US dollars for one euro, which the Irish, Spanish and German
// pages turn dollar values into euro with, and rupees and yen for one euro, which with the dollar rate give the Indian and Japanese pages
// rupees and yen for a dollar. Each is saved
// here from January 2, 2017 and topped up from the ECB's data feed, like the Bank of Canada's.
function ecb(currency, low, high) {
  const feed = `https://data-api.ecb.europa.eu/service/data/EXR/D.${currency}.EUR.SP00.A`;
  let kept = { at: 0, days: JSON.parse(readFileSync(new URL(`./${currency.toLowerCase() === 'usd' ? 'eur' : currency.toLowerCase()}-rates.json`, import.meta.url))) };
  /** Every day's rate, oldest first. When the feed is down, the saved days and any read earlier are used. */
  return async (fetchFn = fetch, now = Date.now()) => {
    if (now - kept.at < 6 * 3600_000) return kept.days;
    try {
      const known = Object.keys(kept.days).at(-1), since = new Date(Date.parse(`${known}T00:00:00Z`) - 14 * 86400_000).toISOString().slice(0, 10);
      const res = await fetchFn(`${feed}?format=csvdata&startPeriod=${since}`, { signal: AbortSignal.timeout(10_000) }); if (!res.ok) throw new Error(`status ${res.status}`);
      const [head, ...rows] = (await res.text()).trim().split('\n').map((l) => l.split(',')), d = head.indexOf('TIME_PERIOD'), v = head.indexOf('OBS_VALUE'), fresh = {};
      for (const r of rows) { const n = Number(r[v]); if (/^\d{4}-\d\d-\d\d$/.test(r[d]) && r[v] !== '' && n > low && n < high) fresh[r[d]] = n; }
      kept = { at: now, days: Object.fromEntries(Object.entries({ ...kept.days, ...fresh }).sort(([a], [b]) => (a < b ? -1 : 1))) };
    } catch (e) { console.error(`ECB ${currency} rates not updated:`, e.message); kept = { ...kept, at: now - 5.5 * 3600_000 }; } // try again in half an hour
    return kept.days;
  };
}
export const eurRates = ecb('USD', 0.5, 3);
export const inrRates = ecb('INR', 40, 200);
export const jpyRates = ecb('JPY', 50, 400);
