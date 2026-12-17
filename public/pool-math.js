// The sums behind the scoreboard, shared by the server and the page. See docs/scoreboard-design.md.

/** A pool at one moment. `g` is the growth of one share, which only fees raise. `p` is the token's price in XRP. */
export const point = (xrp, tokens, shares) => ({ g: Math.sqrt(xrp * tokens) / shares, p: xrp / tokens });

/** Between two moments: what fees added, what price moves cost, and the result against holding the same two coins. */
export function between(a, b) {
  const fees = b.g / a.g - 1, r = b.p / a.p, moves = 2 * Math.sqrt(r) / (1 + r) - 1;
  return { fees, moves, versus: (1 + fees) * (1 + moves) - 1 };
}

/** What some dollars became in the pool, held as the same two coins, and left in XRP. `usdA` and `usdB` are the price of one XRP. */
export function worth(dollars, a, usdA, b, usdB) {
  const r = b.p / a.p, xrp = dollars * usdB / usdA;
  return { pool: xrp * Math.sqrt(r) * b.g / a.g, held: xrp * (1 + r) / 2, xrp };
}
