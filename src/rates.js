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
