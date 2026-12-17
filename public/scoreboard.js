import { $, account, cell, count, el, table, usd } from './common.js';
import { chart, ticks } from './charts.js';
import { worth } from './pool-math.js';

const START = 1000, PERIODS = { 4: ['4 weeks', 'the past 4 weeks'], 13: ['3 months', 'the past 3 months'], 26: ['6 months', 'the past 6 months'], 52: ['1 year', 'the past year'], 104: ['2 years', 'the past 2 years'] };
const LINES = [['pool', 'In the pool'], ['held', 'Held as both coins'], ['xrp', 'Kept in XRP']];
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const percent = (v) => `${v > 0 ? '+' : ''}${(v * 100).toLocaleString('en-US', Math.abs(v) < 10 ? { minimumFractionDigits: 1, maximumFractionDigits: 1 } : { maximumFractionDigits: 0 })}%`.replace('-0.0%', '0.0%');
const whole = (v) => (v < 10 ? usd(v) : `$${Math.round(v).toLocaleString('en-US')}`);
const key = (name) => el('span', { className: `key ${name}` });
const title = (p) => `XRP/${p.name}`;
let board, history, weeks = 52, order = ['size', -1];

// --- The time machine

function results() {
  const i = Number($('from').value), a = history.points[i];
  return history.points.slice(i).map((b) => ({ date: b.date, ...worth(START, a, a.usd, b, b.usd) }));
}

function drawLines(rows) {
  return (width) => {
    const height = 320, left = 64, right = 14, top = 14, bottom = 30, values = rows.flatMap((r) => LINES.map(([k]) => r[k])), marks = ticks(Math.min(...values), Math.max(...values)), low = marks[0], high = marks.at(-1);
    const first = Date.parse(rows[0].date), last = Date.parse(rows.at(-1).date), x = (d) => left + (width - left - right) * (Date.parse(d) - first) / (last - first || 1), y = (v) => top + (height - top - bottom) * (1 - (v - low) / (high - low));
    return {
      height, xs: rows.map((r) => x(r.date)), label: `Line chart of what $1,000 became from ${day(rows[0].date)} to ${day(rows.at(-1).date)}. Use the arrow keys to read it week by week.`,
      parts: [],
      build(svg) {
        const grid = marks.flatMap((m) => [svg('line', { class: 'grid', x1: left, x2: width - right, y1: y(m), y2: y(m) }), svg('text', { class: 'axis', x: left - 8, y: y(m) + 4, 'text-anchor': 'end' }, `$${m.toLocaleString('en-US')}`)]);
        // As many dates as fit, always with the first and last.
        const gaps = Math.min(rows.length - 1, Math.max(1, Math.floor((width - left - right) / 110))), picked = [...new Set(Array.from({ length: gaps + 1 }, (_, i) => Math.round(i * (rows.length - 1) / gaps)))];
        const dates = picked.map((i, n) => svg('text', { class: 'axis', x: x(rows[i].date), y: height - 8, 'text-anchor': n === 0 ? 'start' : n === picked.length - 1 ? 'end' : 'middle' }, new Date(rows[i].date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' })));
        const lines = [...LINES].reverse().flatMap(([k]) => [svg('path', { class: `line ${k}`, d: rows.map((r, i) => `${i ? 'L' : 'M'}${x(r.date).toFixed(1)} ${y(r[k]).toFixed(1)}`).join('') }), svg('circle', { class: `dot ${k}`, cx: x(rows.at(-1).date), cy: y(rows.at(-1)[k]), r: 5 })]);
        return [...grid, ...dates, ...lines];
      },
      mark: (i, svg) => [svg('line', { class: 'cross', x1: x(rows[i].date), x2: x(rows[i].date), y1: top, y2: height - bottom }), ...LINES.map(([k]) => svg('circle', { class: `dot ${k}`, cx: x(rows[i].date), cy: y(rows[i][k]), r: 5 }))],
      note: (i) => [el('p', {}, day(rows[i].date)), ...LINES.map(([k, name]) => el('p', {}, key(k), el('b', {}, usd(rows[i][k])), ` ${name[0].toLowerCase()}${name.slice(1)}`))],
    };
  };
}

function machine() {
  const rows = results(), end = rows.at(-1), gap = end.pool - end.held, near = Math.abs(gap) < 1;
  $('date').textContent = day(rows[0].date);
  $('answer').textContent = `$1,000 in the ${title(history)} pool became ${whole(end.pool)}. ${near ? 'Holding did about the same.' : gap > 0 ? `That beat holding by ${whole(gap)}.` : `Holding did better, by ${whole(-gap)}.`}`;
  $('note').textContent = history.closed ? `This pool has closed. The last reading was on ${day(end.date)}.` : `Put in on ${day(rows[0].date)} and read on ${day(end.date)}.`;
  $('became').replaceChildren(...LINES.map(([k, name]) => el('div', {}, el('dt', {}, key(k), name), el('dd', {}, usd(end[k])), el('dd', {}, `${percent(end[k] / START - 1)} in dollars`))));
  chart($('lines'), (w, svg) => { const d = drawLines(rows)(w); return { ...d, parts: d.build(svg) }; });
  $('weeks').replaceChildren(table([['Date'], ...LINES.map(([, n]) => [n, 'n'])], [...rows].reverse().map((r) => [cell(day(r.date)), ...LINES.map(([k]) => cell(usd(r[k]), 'n'))])));
  const link = new URL(location.href); link.search = new URLSearchParams({ pool: history.amm, from: rows[0].date }); window.history.replaceState(null, '', link);
}

let latest = 0;
/** Opens one pool at a date, or when the scoreboard's period began, or as far back as its history goes. */
async function open(amm, from = board.periods.find((p) => p.weeks === weeks).from) {
  const mine = ++latest, res = await fetch(`api/board/${encodeURIComponent(amm)}`);
  if (mine !== latest) return;
  const body = await res.json();
  if (!res.ok) throw new Error(body.error);
  history = body; $('pool').value = amm;
  const max = history.points.length - 2, i = history.points.findIndex((p) => p.date >= from); // the last reading can't be a start
  $('from').max = max; $('from').value = i < 0 ? max : Math.min(i, max); machine(); place();
}
const oops = (e) => { $('message').classList.add('error'); $('message').textContent = e instanceof TypeError ? 'Couldn\'t reach the server. Check your connection and try again.' : e.message; };
const jump = (amm) => open(amm).then(() => $('machine').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })).catch(oops);

// --- The scoreboard

const TOP = 0.5; // a few pools are far above this, so their bars are cut and the note gives the figure
function drawWater(rows) {
  return (width, svg) => {
    const height = 260, left = 52, right = 4, top = 12, bottom = 12, y = (v) => top + (height - top - bottom) * (TOP - v) / (TOP + 1), slot = (width - left - right) / rows.length, wide = Math.min(24, Math.max(1, slot - (slot > 4 ? 2 : 0.5))), x = (i) => left + slot * (i + 0.5);
    const bar = (r, i, cls = '') => { const v = Math.min(TOP, r.versus), h = Math.max(1, Math.abs(y(v) - y(0))); return svg('rect', { class: `bar ${r.versus > 0 ? 'pool' : 'held'} ${cls}`, x: x(i) - wide / 2, width: wide, y: v > 0 ? y(0) - h : y(0), height: h, rx: Math.min(2, wide / 2) }); };
    return {
      height, xs: rows.map((_, i) => x(i)), label: `Bar chart of ${rows.length} pools from best to worst against holding. Use the arrow keys to read it, and Enter to open a pool.`,
      parts: [...[0.5, 0, -0.5, -1].flatMap((m) => [svg('line', { class: m ? 'grid' : 'zero', x1: left, x2: width - right, y1: y(m), y2: y(m) }), svg('text', { class: 'axis', x: left - 8, y: y(m) + 4, 'text-anchor': 'end' }, percent(m).replace('.0', ''))]), ...rows.map((r, i) => bar(r, i))],
      mark: (i) => [bar(rows[i], i, 'on')],
      note: (i) => [el('p', {}, el('b', {}, percent(rows[i].versus)), ' against holding'), el('p', {}, title(rows[i])), el('p', {}, `Fees ${percent(rows[i].fees)}, price moves ${percent(rows[i].moves)}`)],
    };
  };
}

const COLUMNS = [['Pool', '', 'name'], ['Issuer'], ['Size at the start', 'n', 'size'], ['Fees earned', 'n', 'fees'], ['Price moves', 'n', 'moves'], ['Against holding', 'n', 'versus'], ['$1,000 became', 'n', 'pool'], ['If held', 'n', 'held']];
function pools() {
  const p = board.periods.find((q) => q.weeks === weeks), find = $('find').value.trim().toLowerCase(), [by, way] = order;
  const rows = p.rows.filter((r) => !find || r.name.toLowerCase().includes(find) || r.issuer.toLowerCase().includes(find))
    .sort((a, b) => a.closed - b.closed || way * (by === 'name' ? a.name.localeCompare(b.name) : a[by] - b[by]));
  const heads = COLUMNS.map(([text, cls, k]) => [k ? el('button', { type: 'button', className: 'sort', onclick: () => { order = [k, by === k ? -way : k === 'name' ? 1 : -1]; pools(); } }, text, by === k ? (way > 0 ? ' ↑' : ' ↓') : '') : text, cls]);
  const t = table(heads, rows.map((r) => [cell(el('button', { type: 'button', className: 'link', title: r.amm, onclick: () => jump(r.amm) }, title(r))), cell(account(r.issuer)), cell(whole(r.size), 'n'),
    ...(r.closed ? [cell('Closed since', 'n'), ...Array.from({ length: 4 }, () => cell('', 'n'))] : [cell(percent(r.fees), 'n'), cell(percent(r.moves), 'n'), cell(percent(r.versus), 'n'), cell(usd(r.pool), 'n'), cell(usd(r.held), 'n')])]));
  t.classList.add('tall'); t.querySelectorAll('th').forEach((th, i) => { if (COLUMNS[i][2] === by) th.ariaSort = way > 0 ? 'ascending' : 'descending'; });
  $('pools').replaceChildren(rows.length ? t : el('p', {}, 'No pool here matches that.'));
}

function scoreboard() {
  const p = board.periods.find((q) => q.weeks === weeks), best = p.rows.filter((r) => !r.closed).sort((a, b) => b.versus - a.versus);
  $('periods').replaceChildren(...board.periods.map((q) => el('button', { type: 'button', ariaPressed: q.weeks === weeks, onclick: () => { weeks = q.weeks; scoreboard(); } }, PERIODS[q.weeks][0])));
  $('count').textContent = `${p.ahead} of ${p.counted} pools beat holding since ${day(p.from)}`;
  $('middle').textContent = `The middle pool ended ${Math.abs(p.middle) < 0.0005 ? 'level with' : `${percent(Math.abs(p.middle)).slice(1)} ${p.middle > 0 ? 'ahead of' : 'behind'}`} holding.${p.closed ? ` ${count(p.closed, 'other')} had closed, so ${p.closed === 1 ? 'it isn\'t' : 'they aren\'t'} counted.` : ''} $1,000 kept in XRP became ${whole(best[0].xrp)}.`;
  const over = best.filter((r) => r.versus > TOP).length;
  $('key').replaceChildren(key('pool'), 'The pool did better ', key('held'), 'Holding did better ', el('span', {}, `Each bar is one pool. Choose one to see it above.${over ? ` ${count(over, 'bar')} went past +50% and ${over === 1 ? 'is' : 'are'} cut short.` : ''}`));
  chart($('water'), drawWater(best), (i) => jump(best[i].amm)); pools();
}

// --- Do past fees say anything?

const GROUPS = ['Lowest', 'Low', 'High', 'Highest'], PLACES = ['lowest of the four groups', 'second lowest of the four groups', 'second highest of the four groups', 'highest of the four groups'], rate = (n, of) => `${Math.round(100 * n / of)}%`;
function drawFees(quarters) {
  return (width, svg) => {
    const height = 240, left = 52, right = 4, top = 12, bottom = 30, y = (v) => top + (height - top - bottom) * (1 - v), slot = (width - left - right) / 4, wide = Math.min(96, slot * 0.6), x = (i) => left + slot * (i + 0.5), part = (q) => q.ahead / q.count;
    const bar = (q, i, cls = '') => svg('rect', { class: `bar pool ${cls}`, x: x(i) - wide / 2, width: wide, y: y(part(q)), height: y(0) - y(part(q)), rx: 4 });
    return {
      height, xs: quarters.map((_, i) => x(i)), label: `Bar chart of how often pools beat holding over the next 3 months, from the lowest past fees to the highest: ${quarters.map((q) => rate(q.ahead, q.count)).join(', ')}.`,
      parts: [...[0, 0.5, 1].flatMap((m) => [svg('line', { class: m ? 'grid' : 'zero', x1: left, x2: width - right, y1: y(m), y2: y(m) }), svg('text', { class: 'axis', x: left - 8, y: y(m) + 4, 'text-anchor': 'end' }, `${m * 100}%`)]),
        ...quarters.flatMap((q, i) => [bar(q, i), svg('text', { class: 'value', x: x(i), y: y(part(q)) - 8, 'text-anchor': 'middle' }, rate(q.ahead, q.count)), svg('text', { class: 'axis', x: x(i), y: height - 8, 'text-anchor': 'middle' }, GROUPS[i])])],
      mark: (i) => [bar(quarters[i], i, 'on')],
      note: (i) => [el('p', {}, el('b', {}, rate(quarters[i].ahead, quarters[i].count)), ' beat holding'), el('p', {}, `Fees before ${percent(quarters[i].before)}, after ${percent(quarters[i].after)}`), el('p', {}, `Middle result ${percent(quarters[i].middle)}`)],
    };
  };
}
function place() {
  const q = board.past?.now.find((p) => p.amm === history.amm);
  $('place').textContent = q ? `${title(history)}, picked above, earned ${percent(q.fees).replace('+', '')} in fees over the past 3 months. That puts it in the ${PLACES[q.quarter]} today.` : `${title(history)}, picked above, is too small or too new to place in a group today.`;
}
function past() {
  const p = board.past; $('before').hidden = !p; if (!p) return;
  const low = p.quarters[0], high = p.quarters[3];
  $('past').textContent = `Pools with the highest past fees went on to beat holding ${rate(high.ahead, high.count)} of the time. The lowest did ${rate(low.ahead, low.count)} of the time.`;
  $('how').textContent = `On each of ${p.tests} Mondays, the large pools were split into four equal groups by the fees they had earned over the 3 months before, then checked 3 months later. The highest group did better than the lowest on ${p.won} of them.${p.closed ? ` ${count(p.closed, 'result')} had to be left out because the pool had closed.` : ''}`;
  $('risk').textContent = `High fees didn't make a pool safe. In the highest group, ${rate(high.behind, high.count)} ended more than 10% behind holding, against ${rate(low.behind, low.count)} in the lowest. Beating holding can still mean losing money if both coins fall.`;
  chart($('fees'), drawFees(p.quarters));
  $('quarters').replaceChildren(table([['Past fees'], ['Results', 'n'], ['Beat holding', 'n'], ['Over 10% behind', 'n'], ['Middle result', 'n'], ['Fees before', 'n'], ['Fees after', 'n']], p.quarters.map((q, i) => [cell(GROUPS[i]), cell(q.count.toLocaleString('en-US'), 'n'), cell(rate(q.ahead, q.count), 'n'), cell(rate(q.behind, q.count), 'n'), ...[q.middle, q.before, q.after].map((v) => cell(v && Math.abs(v) < 0.01 ? `${(v * 100).toFixed(2)}%` : percent(v), 'n'))])));
}

// --- Start

async function start() {
  const res = await fetch('api/board'); if (!res.ok) throw new Error('The scoreboard isn\'t ready. Try again in a minute.');
  board = await res.json(); if (!board.periods.some((p) => p.weeks === weeks)) weeks = board.periods.at(-1).weeks;
  const year = board.periods.find((p) => p.weeks === weeks), same = new Map(); for (const p of board.list) same.set(p.name, (same.get(p.name) ?? 0) + 1);
  $('lead').textContent = `Over ${PERIODS[weeks][1]}, ${year.ahead} of ${year.counted} large XRP pools did. Pick a pool and a date to see what $1,000 became.`;
  $('pool').append(...board.list.map((p) => el('option', { value: p.amm }, `${title(p)}${same.get(p.name) > 1 ? ` (issuer ${p.issuer.slice(0, 6)}…${p.issuer.slice(-4)})` : ''}${p.closed ? ', closed' : ''}`)));
  $('notes').replaceChildren(...[
    'Holding means keeping the same two coins that went into the pool, half the money in each, and doing nothing.',
    'Fees are what the pool earned for each share. Price moves are what it cost that a pool keeps selling whichever coin is rising.',
    'A pool is counted if it held at least 10,000 XRP when the period began, even if it has collapsed since. Leaving those out would make pools look better than they were. A few that hardly ever traded may be missing.',
    'XRP is valued at the Kraken XRP/USD price, and the other coin at the pool\'s own rate. In a small pool, putting in or taking out $1,000 would move that rate, so the real result would have been worse.',
    'Ledger fees and tax aren\'t taken off.',
    'Anyone can make a coin with any name, so check the issuer. Being listed here isn\'t a recommendation.',
    `Read from the public ledger at ${board.at.slice(11, 16)} UTC on ${day(board.at)}. It shows what happened, not what will. It isn't investment advice.`,
  ].map((n) => el('li', {}, n)));
  $('result').hidden = false; scoreboard(); past();
  const ask = new URLSearchParams(location.search), rlusd = board.list.find((p) => p.name === 'RLUSD') ?? board.list[0];
  $('message').textContent = '';
  await open(ask.get('pool') ?? rlusd.amm, ask.get('from') ?? undefined).catch((e) => { oops(e); return open(rlusd.amm); });
}
$('machine').addEventListener('submit', (e) => e.preventDefault());
$('pool').addEventListener('change', () => { $('message').textContent = ''; $('message').classList.remove('error'); open($('pool').value, history.points[Number($('from').value)].date).catch(oops); });
$('from').addEventListener('input', machine);
$('find').addEventListener('input', pools);
$('copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(location.href); $('copy').textContent = 'Link copied'; } catch { $('copy').textContent = 'Copy it from the address bar'; } setTimeout(() => { $('copy').textContent = 'Copy a link to this'; }, 2500); });
start().catch(oops);
