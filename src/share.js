import { readFileSync } from 'node:fs';
import { worth } from '../public/pool-math.js';

const PAGE = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dollars = (v) => `$${v < 10 ? v.toFixed(2) : Math.round(v).toLocaleString('en-US')}`;
const safe = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`); // anyone can name a coin anything

/** What a link to one pool says when it's shared, worked out the way the page does it. Null if the link isn't to a pool with a history. */
function words(board, { pool, from }) {
  const p = typeof pool === 'string' ? board.pool(pool) : null;
  if (!(p?.points.length > 1)) return null;
  const { periods } = board.table(), start = typeof from === 'string' ? from : (periods.find((q) => q.weeks === 52) ?? periods.at(-1))?.from ?? '';
  const max = p.points.length - 2, i = p.points.findIndex((x) => x.date >= start), a = p.points[i < 0 ? max : Math.min(i, max)], b = p.points.at(-1), w = worth(1000, a, a.usd, b, b.usd);
  return { title: `$1,000 in the XRP/${p.name} pool became ${dollars(w.pool)}`, text: `Put in on ${day(a.date)} and read on ${day(b.date)}. Held as the same two coins, it became ${dollars(w.held)}.` };
}

/** The front page, with the words and picture that Reddit, Discord and X show beside a link to it. */
export function frontPage(board, query, publicUrl) {
  const said = words(board, query), put = (html, name, text) => html.replace(new RegExp(`(<meta property="og:${name}" content=")[^"]*`), (_all, start) => start + safe(text));
  const html = said ? put(put(PAGE, 'title', said.title), 'description', said.text) : PAGE;
  return publicUrl ? html.replace('<link rel="icon"', () => `<meta property="og:image" content="${safe(publicUrl)}/preview.png">\n<meta name="twitter:card" content="summary_large_image">\n<link rel="icon"`) : html;
}
