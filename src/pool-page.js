import { between, worth } from '../public/pool-math.js';
import { PERIODS, day, percent, usual, whole } from '../public/words.js';

const LARGE = 10_000, WEEK = 7 * 86_400_000, PLACES = ['lowest', 'second lowest', 'second highest', 'highest'];
export const safe = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`); // anyone can name a coin anything
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const cents = (v) => v.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const explorer = (a) => `<a href="https://livenet.xrpl.org/accounts/${safe(a)}" rel="noopener noreferrer">${safe(a)}</a>`;
const table = (heads, rows) => `<div class="scroll" tabindex="0"><table><thead><tr>${heads.map(([h, c = '']) => `<th scope="col" class="${c}">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v, i) => `<td class="${heads[i][1] ?? ''}">${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

/** The words and picture shown beside a shared link. */
export const picture = (site) => (site ? `<meta property="og:image" content="${safe(site)}/preview.png">\n<meta name="twitter:card" content="summary_large_image">\n` : '');

function page({ title, about, path, site, hide, heading, lead, body }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safe(title)} x402 Books</title>
<meta name="description" content="${safe(about)}">
<meta property="og:title" content="${safe(title)}">
<meta property="og:description" content="${safe(about)}">
${picture(site)}${hide ? '<meta name="robots" content="noindex">\n' : site ? `<link rel="canonical" href="${safe(site)}${path}">\n` : ''}<link rel="icon" href="/icon.svg">
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header>
  <nav aria-label="Reports"><a href="/">Pool scoreboard</a><a href="/pools">Pool earnings</a><a href="/us">US swap tax</a><a href="/ca">Canada swap tax</a><a href="/ie">Ireland swap tax</a><a href="/es">Spain swap tax</a><a href="/in">India swap tax</a><a href="/de">Germany swap tax</a><a href="/jp">Japan swap tax</a><a href="/swaps">UK swap tax</a><a href="/tax">UK pool tax</a><a href="/payments">x402 payments</a></nav>
  <h1>${safe(heading)}</h1>
  <p>${safe(lead)}</p>
</header>
<main class="plain">
${body}
</main>
</body>
</html>
`;
}

/** The pools search engines are told about: large now, or large when one of the scoreboard's periods began. */
export function listed({ list, periods }) {
  const once = new Set(periods.flatMap((p) => p.rows.map((r) => r.amm)));
  return list.filter((p) => p.holds >= LARGE || once.has(p.amm));
}

const result = (a, b) => ({ from: a.date, ...between(a, b), ...worth(1000, a, a.usd, b, b.usd) });
const verdict = (r) => (Math.abs(r.pool - r.held) < 1 ? ' it came out about level.' : r.pool > r.held ? ', yes.' : ', no.');

function every(board, site) {
  const t = board.table(), p = usual(t.periods), rows = new Map(p?.rows.map((r) => [r.amm, r])), about = 'Every XRP Ledger pool on the scoreboard, with the fees it earned and how it did against holding the same two coins.';
  return page({ title: 'Every XRP pool on the scoreboard:', about, path: '/pool', site, heading: 'Every pool on the scoreboard', lead: `${t.list.length} XRP pools, largest first. Open one to see how it did.`,
    body: table([['Pool'], ['Issuer'], ['XRP in it now', 'n'], [`Fees, ${p ? PERIODS[p.weeks][0] : ''}`, 'n'], ['Against holding', 'n']], t.list.map((x) => { const r = rows.get(x.amm), seen = r && !r.closed; return [`<a href="/pool/${safe(x.amm)}">XRP/${safe(x.name)}</a>`, safe(short(x.issuer)), x.closed ? 'Closed' : Math.round(x.holds).toLocaleString('en-US'), seen ? percent(r.fees) : '', seen ? percent(r.versus) : '']; }))
      + '<p class="more">The last two columns are filled in for pools that held at least 10,000 XRP when the period began. Being listed here isn\'t a recommendation.</p>' });
}

/** One pool's page as plain HTML, or the list of every pool if `amm` is null. Null if the pool isn't known or has only one reading. */
export function poolPage(board, amm, site) {
  if (amm === null) return every(board, site);
  const t = board.table(), on = t.list.find((x) => x.amm === amm), p = on && board.pool(amm);
  if (!p) return null;
  const end = p.points.at(-1), found = t.periods.flatMap((q) => { const a = p.points.find((x) => x.date === q.from); return a && a !== end ? [{ weeks: q.weeks, ...result(a, end) }] : []; }), all = result(p.points[0], end), weeks = Math.round((Date.parse(end.date) - Date.parse(all.from)) / WEEK);
  // The usual year if there is one. A closed or newer pool uses everything there is.
  const main = p.closed ? null : usual(found), r = main ?? all, span = main ? PERIODS[main.weeks][1] : p.closed ? `the ${weeks} weeks to then` : `the ${weeks} weeks since ${day(all.from)}`;
  const said = `Over ${span}${verdict(r)} $1,000 became ${whole(r.pool)} in the pool, against ${whole(r.held)} held as the same two coins and ${whole(r.xrp)} kept in XRP.`, gone = p.closed ? `This pool has closed. The last reading was on ${day(end.date)}. ` : '';
  const name = `XRP/${p.name}`, twin = t.list.filter((x) => x.name === on.name).length > 1 ? ` (issuer ${short(p.issuer)})` : '', place = t.past?.now.find((x) => x.amm === amm);
  const rows = found.length && !p.closed ? found.map((x) => [PERIODS[x.weeks][0], x]) : []; if (!main || all.from < found.at(-1).from) rows.push([`Since ${day(all.from)}`, all]);
  return page({ title: `${name} pool${twin}: did it beat holding?`, about: gone + said, path: `/pool/${amm}`, site, hide: !listed(t).includes(on), heading: `Did the ${name} pool beat holding?`, lead: gone + said,
    body: `<p><a class="button" href="/?pool=${safe(amm)}&#38;from=${r.from}">See it on a chart from any date</a></p>
<h2>How it did over each period</h2>
${table([['Period'], ['Fees earned', 'n'], ['Price moves', 'n'], ['Against holding', 'n'], ['$1,000 became', 'n'], ['If held', 'n'], ['Kept in XRP', 'n']], rows.map(([label, x]) => [label, percent(x.fees), percent(x.moves), percent(x.versus), cents(x.pool), cents(x.held), cents(x.xrp)]))}
<p class="more">Fees are what each share earned. Price moves are what it cost that a pool keeps selling whichever coin is rising.</p>
<h2>About this pool</h2>
<ul class="notes">
${[p.closed ? null : `It holds ${Math.round(on.holds).toLocaleString('en-US')} XRP and a matching value of ${safe(p.name)}, worth about ${whole(2 * on.holds * end.usd)} together.`,
    place ? `It earned ${percent(place.fees).replace('+', '')} in fees over the past 3 months. That puts it in the ${PLACES[place.quarter]} of four groups of large pools. <a href="/#before">What that has meant</a>.` : null,
    `Pool address: ${explorer(amm)}`, `${safe(p.name)} is issued by ${explorer(p.issuer)}. Anyone can make a coin with any name, so check the issuer.`,
    `Read from the public ledger at ${t.at.slice(11, 16)} UTC on ${day(t.at)}. Ledger fees and tax aren't taken off, and in a small pool $1,000 would move the price. It shows what happened, not what will. It isn't investment advice.`].filter(Boolean).map((x) => `<li>${x}</li>`).join('\n')}
</ul>
<p><a href="/pool">Every pool on the scoreboard</a></p>` });
}

export const missingPage = (site) => page({ title: 'Pool not found:', about: 'That pool isn\'t on the scoreboard.', path: '/pool', site, hide: true, heading: 'That pool isn\'t on the scoreboard', lead: 'It covers XRP pools that have been large at some point since April 2024 and have been read more than once.', body: '<p><a href="/pool">Every pool on the scoreboard</a></p>' });

export const sitemap = (board, site) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', '/pool', '/pools', '/us', '/ca', '/ie', '/es', '/in', '/de', '/jp', '/swaps', '/tax', '/payments', ...listed(board.table()).map((p) => `/pool/${p.amm}`)].map((p) => `<url><loc>${safe(site + p)}</loc></url>`).join('\n')}\n</urlset>\n`;
export const robots = (site) => `User-agent: *\nDisallow: /api/\nDisallow: /v1/\n${site ? `Sitemap: ${site}/sitemap.xml\n` : ''}`;
