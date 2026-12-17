// How the two UK tax pages write amounts, days and links, and what both say about the form.
import { el, gbp } from './common.js';

export const units = (v) => Math.abs(v).toLocaleString('en-GB', v !== 0 && Math.abs(v) < 1 ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: 2 });
export const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const signed = (v) => (v > 0 ? `+${gbp(v)}` : gbp(v));
export const out = (url, text, title = '') => el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', title }, text);
export const HMRC = 'https://www.gov.uk/hmrc-internal-manuals/cryptoassets-manual/';

/** When the 2025/26 form is needed, and its deadline while that is still to come. Each note is the parts of one line. */
export const formNotes = () => [
  ['HMRC wants these pages if everything you sold that year came to more than £50,000, if your gains before losses were more than £3,000, or if you want to claim a loss. The full list is in the notes to ', out('https://www.gov.uk/government/publications/self-assessment-capital-gains-summary-sa108', 'form SA108'), '.'],
  ...(new Date() < new Date('2027-02-01T00:00:00Z') ? [['The deadline to file online, and to pay, is ', out('https://www.gov.uk/self-assessment-tax-returns/deadlines', '31 January 2027'), '.']] : []),
];
