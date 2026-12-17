// How figures and dates are written, shared by the server and the page.

export const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const percent = (v) => `${v > 0 ? '+' : ''}${(v * 100).toLocaleString('en-US', Math.abs(v) < 10 ? { minimumFractionDigits: 1, maximumFractionDigits: 1 } : { maximumFractionDigits: 0 })}%`.replace(/^[+-]0\.0%$/, '0.0%');
export const whole = (v) => `$${v < 10 ? v.toFixed(2) : Math.round(v).toLocaleString('en-US')}`;
export const PERIODS = { 4: ['4 weeks', 'the past 4 weeks'], 13: ['3 months', 'the past 3 months'], 26: ['6 months', 'the past 6 months'], 52: ['1 year', 'the past year'], 104: ['2 years', 'the past 2 years'] };
/** The period the scoreboard opens on: a year, or the longest there is. */
export const usual = (periods) => periods.find((p) => p.weeks === 52) ?? periods.at(-1);
/** The front page's first line. */
export const lead = (p) => `Over ${PERIODS[p.weeks][1]}, ${p.ahead} of ${p.counted} large XRP pools did. Pick a pool and a date to see what $1,000 became.`;
