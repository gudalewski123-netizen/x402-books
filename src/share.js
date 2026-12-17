import { readFileSync } from 'node:fs';
import { worth } from '../public/pool-math.js';
import { day, lead, usual, whole } from '../public/words.js';
import { picture, safe } from './pool-page.js';

const PAGE = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

/** What a link to one pool says when it's shared, worked out the way the page does it. Null if the link isn't to a pool with a history. */
function words(board, { pool, from }) {
  const p = typeof pool === 'string' ? board.pool(pool) : null;
  if (!(p?.points.length > 1)) return null;
  const start = typeof from === 'string' ? from : usual(board.table().periods)?.from ?? '';
  const max = p.points.length - 2, i = p.points.findIndex((x) => x.date >= start), a = p.points[i < 0 ? max : Math.min(i, max)], b = p.points.at(-1), w = worth(1000, a, a.usd, b, b.usd);
  return { title: `$1,000 in the XRP/${p.name} pool became ${whole(w.pool)}`, text: `Put in on ${day(a.date)} and read on ${day(b.date)}. Held as the same two coins, it became ${whole(w.held)}.` };
}

/**
 * The front page, with its headline result already written in for anything that doesn't run scripts, and the words and picture that Reddit,
 * Discord and X show beside a link. Links to one pool ask not to be listed by search engines, because that pool has a page of its own.
 */
export function frontPage(board, query, site) {
  const said = words(board, query), p = usual(board.table().periods), put = (html, name, text) => html.replace(new RegExp(`(<meta property="og:${name}" content=")[^"]*`), (_all, start) => start + safe(text));
  const html = (said ? put(put(PAGE, 'title', said.title), 'description', said.text) : PAGE).replace(/(<p id="lead">)[^<]*/, (all, start) => (p ? start + safe(lead(p)) : all));
  const listing = Object.keys(query).length ? '<meta name="robots" content="noindex">\n' : site ? `<link rel="canonical" href="${safe(site)}/">\n` : '';
  return html.replace('<link rel="icon"', () => `${picture(site)}${listing}<link rel="icon"`);
}
