import { addressIn } from './xaman-core.js';
export const $ = (id) => document.getElementById(id);
// Every value from the ledger goes in as text, never as markup.
export const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k !== null)); return n; };
export const usd = (v) => {
  if (v === null) return 'No price';
  const n = Number(v);
  return n !== 0 && Math.abs(n) < 0.01 ? `$${n.toLocaleString('en-US', { maximumSignificantDigits: 2 })}` : n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
};
export const gbp = (v) => (v === null ? 'No price' : Number(v).toLocaleString('en-GB', { style: 'currency', currency: 'GBP' }));
export const amount = (v) => Number(v).toLocaleString('en-US', { maximumFractionDigits: 8 });
export const pct = (v) => (v === null ? 'None' : v > 0 && v < 0.01 ? 'Under 1%' : v < 1 && v > 0.99 ? 'Over 99%' : `${Math.round(v * 100)}%`);
export const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export const when = (iso) => iso.slice(0, 16).replace('T', ' ');
export const short = (a) => `${a.slice(0, 8)}…${a.slice(-4)}`;
export const account = (a) => el('a', { href: `https://livenet.xrpl.org/accounts/${a}`, target: '_blank', rel: 'noopener noreferrer', title: a }, short(a));
export const cell = (v, cls = '') => el('td', { className: cls }, v);

export function table(heads, rows, foot) {
  const t = el('table', {}, el('thead', {}, el('tr', {}, ...heads.map(([h, c = '']) => el('th', { className: c, scope: 'col' }, h)))), el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r))));
  if (foot) t.append(el('tfoot', {}, el('tr', {}, ...foot)));
  return el('div', { className: 'scroll', tabIndex: 0 }, t);
}

export const flag = (label, value, meaning) => el('div', {}, el('dt', {}, label), el('dd', {}, value), el('dd', {}, meaning));

/** True for something that looks like a wallet's secret rather than its address. */
export const secretLike = (text) => /^(s[A-Za-z0-9]{20,}|([a-z]+\s+){5,}[a-z]+)$/i.test(text) && !/^r/.test(text);
export const CLEARED = 'That looked like a wallet secret, so it was cleared and not sent. Addresses start with r.';
export const trouble = (e) => (e instanceof TypeError ? 'Couldn\'t reach the server. Check your connection and try again.' : e.message);

/** Remembers things by wallet, in this browser only, and only when asked to. */
export const keeper = (name) => ({
  all() { try { return JSON.parse(localStorage.getItem(name)) ?? {}; } catch { return {}; } },
  get(address) { return this.all()[address] ?? null; },
  set(address, v) { const all = this.all(); if (v) all[address] = v; else delete all[address]; try { localStorage.setItem(name, JSON.stringify(all)); return true; } catch { return false; } },
});
export const waiting = (r) => (r.complete ? null : `Still reading. This wallet has a long history, and ${r.read.toLocaleString('en-US')} transactions are done so far.`);

/** Asks the server for one report, again while `waiting` has words for it, which `say` shows. Gives null once `live` says nobody wants it. */
export async function request(path, query, { waiting = () => null, say = () => {}, live = () => true } = {}) {
  for (let go = 1; ; go++) {
    const res = await fetch(`${path}?${new URLSearchParams(query)}`), body = await res.json();
    if (!live()) return null;
    if (!res.ok) throw new Error(body.error);
    const wait = waiting(body); if (!wait) return body;
    if (go === 8) throw new Error('This wallet has a very long history and it isn\'t finished. Press the button again to carry on from here.');
    say(wait);
  }
}

/**
 * Connects the form to one kind of report: checks for a pasted secret, asks the server, shows the answer. `ask` gives the
 * request's path and query from the address; `show` draws the report. Returns a function that runs it. Where a report can take
 * several goes, `waiting` gives the words to show while it asks again, or null once there is a report to draw.
 */
export function connect(ask, show, waiting = () => null) {
  let latest = 0;
  async function run() {
    const address = $('address').value.trim(), mine = ++latest;
    if (secretLike(address)) {
      $('address').value = ''; $('result').hidden = true; $('message').className = 'error';
      $('message').textContent = CLEARED;
      return;
    }
    const { path, query } = ask(address);
    $('message').className = ''; $('message').textContent = 'Reading the ledger. Busy addresses can take up to half a minute.';
    $('result').hidden = true; $('go').disabled = true;
    try {
      const body = await request(path, { address, ...query }, { waiting, say: (t) => { $('message').textContent = t; }, live: () => mine === latest });
      if (!body) return;
      show(body, query); $('message').textContent = ''; $('result').hidden = false;
    } catch (e) {
      if (mine !== latest) return;
      $('message').className = 'error';
      $('message').textContent = trouble(e);
    } finally { if (mine === latest) $('go').disabled = false; }
  }
  $('form').addEventListener('submit', (e) => { e.preventDefault(); run(); });
  const given = addressIn(location.hash); // a link to the page with an address after its #, such as the Xaman version's
  if (given) { $('address').value = given; run(); }
  return run;
}
