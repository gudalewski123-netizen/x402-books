import { $, account, cell, connect, count, el, flag, table, usd, when } from './common.js';

const number = (v) => (v === null ? '' : Number(v).toLocaleString('en-US', v !== 0 && Math.abs(v) < 1 ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: 2 }));
const signed = (v) => (v > 0 ? `+${usd(v)}` : usd(v));
const share = (v) => (v < 0.0001 ? 'under 0.01%' : `${(v * 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`);
const WHY = { moved: 'Shares moved another way', long: 'Too many changes', unread: 'Couldn\'t read its history', unpriced: 'No dollar price' };
const poolLink = (p) => el('a', { href: `https://livenet.xrpl.org/accounts/${p.amm}`, target: '_blank', rel: 'noopener noreferrer', title: p.amm }, p.name);

function verdict(t) {
  if (!t.counted) return 'None of these pools could be worked out';
  if (Math.abs(t.difference) < 0.01) return 'About the same as holding';
  return t.difference > 0 ? `The pools beat holding by ${usd(t.difference)}` : `Holding would have been better by ${usd(-t.difference)}`;
}

function show(r) {
  const t = r.totals, ok = r.pools.filter((p) => p.status === 'ok'), others = r.pools.filter((p) => p.status !== 'ok'), out = [];
  out.push(el('div', { className: 'top' }, el('div', {}, el('h2', {}, r.pools.length ? verdict(t) : r.notes.length ? 'No pools found' : 'This wallet isn\'t in any pools now'), el('p', {}, r.example ?? `${r.address}, at ${when(r.at)} UTC`))));
  if (!r.pools.length) { out.push(el('p', {}, 'Check the address. Pools the wallet has already left aren\'t covered here, but UK tax records above lists them.'), ...r.notes.map((n) => el('p', {}, n))); return $('result').replaceChildren(...out); }
  if (r.notes.length && others.length) out.push(el('p', { className: 'warning' }, `${count(others.length, 'pool')} of ${r.pools.length} couldn't be worked out, so the totals leave ${others.length === 1 ? 'it' : 'them'} out.`));

  if (ok.length) {
    out.push(el('dl', { className: 'flags' },
      flag('Fees earned', usd(t.fees), `from ${count(ok.length, 'pool')}, at today's prices`),
      flag('Price moves', signed(t.moves), t.moves < 0 ? 'lost because a pool sells the coin that is rising' : 'gained from how the pool\'s coins moved'),
      flag('Against holding', signed(t.difference), 'fees plus price moves'),
      t.putThen === null ? null : flag('In dollars since joining', signed(t.now + t.outThen - t.putThen), `put in ${usd(t.putThen)}, took out ${usd(t.outThen)}, now ${usd(t.now)}`)));
    out.push(el('h3', {}, 'Pool by pool'), table([['Pool'], ['Since'], ['Fees earned', 'n'], ['Price moves', 'n'], ['Against holding', 'n'], ['In the pool now', 'n'], ['Taken out', 'n'], ['If you had held', 'n']],
      ok.map(({ usd: u, ...p }) => [cell(poolLink(p)), cell(p.since.slice(0, 10)), cell(usd(u.fees), 'n'), cell(signed(u.moves), 'n'), cell(signed(u.difference), 'n'), cell(usd(u.now), 'n'), cell(usd(u.out), 'n'), cell(usd(u.held), 'n')]),
      [cell('Total'), cell(''), ...[usd(t.fees), signed(t.moves), signed(t.difference), usd(t.now), usd(t.out), usd(t.held)].map((v) => cell(el('span', {}, v), 'n'))]));
    out.push(el('p', { className: 'more' }, 'All at today\'s prices. In the pool now, plus taken out, less what you would have if you had held, gives the difference.'));
  }
  out.push(el('h3', {}, 'Coins'), table([['Pool'], ['Share of pool', 'n'], ['Coin'], ['Issuer'], ['Put in', 'n'], ['Taken out', 'n'], ['In the pool now', 'n']],
    r.pools.flatMap((p) => p.coins.map((c, i) => [cell(i ? '' : poolLink(p)), cell(i ? '' : share(p.shareOfPool), 'n'), cell(c.name), cell(c.issuer ? account(c.issuer) : ''), cell(number(c.put), 'n'), cell(number(c.out), 'n'), cell(number(c.now), 'n')]))));
  if (others.length) out.push(el('h3', {}, 'Not worked out'), table([['Pool'], ['Reason'], ['In the pool now', 'n']], others.map((p) => [cell(poolLink(p)), cell(WHY[p.status]), cell(usd(p.usd.now), 'n')])));

  out.push(el('h3', {}, 'What these figures mean'), el('ul', { className: 'notes' }, ...[
    'Holding means keeping exactly the coins that went in, and nothing else.',
    'Fees are worked out from how much the pool has grown per share. Bids for the pool\'s discount slot count as fees too.',
    'Price moves include the cost of joining or leaving with only one coin.',
    `XRP is valued at the Kraken XRP/USD price for the day${r.xrpUsd ? ` (${usd(r.xrpUsd)} now)` : ''}, and other coins at the pool\'s own rate. You might not get that rate if you sold a thinly traded coin.`,
    ...(t.counted && t.putThen === null ? ['There is no XRP price here for the day some coins went in, so the dollar result since joining isn\'t shown.'] : []),
    'Only pools the wallet is in now are covered. If it left a pool and came back, only the latest stay counts.',
    'Joining or leaving a pool can count as selling the coins for tax. This report doesn\'t work out tax. For the UK, see UK tax records above. It isn\'t investment advice.',
    ...r.notes,
  ].map((n) => el('li', {}, n))));
  $('result').replaceChildren(...out);
}

connect(() => ({ path: 'api/pools', query: {} }), show);
$('example').addEventListener('click', async () => { show(await (await fetch('pools-example.json')).json()); $('message').textContent = ''; $('result').hidden = false; });
