/**
 * Counts how the site is used: pages people open, new reports, and how many different people made one. No wallet address or visitor is
 * ever written down. Visitors are held in memory until midnight UTC, so that each counts once.
 */
export function usage(log = console.log, today = () => new Date().toISOString().slice(0, 10)) {
  let day, opened, reports, people, fresh;
  const start = () => { day = today(); opened = {}; reports = {}; people = new Set(); fresh = false; };
  const write = () => { if (fresh) log(`usage ${day} ${JSON.stringify({ opened, reports, people: people.size })}`); fresh = false; };
  const add = (to, name) => { if (today() !== day) { write(); start(); } to()[name] = (to()[name] ?? 0) + 1; fresh = true; };
  start();
  return { write, opened: (page) => add(() => opened, page), made: (kind, visitor) => { add(() => reports, kind); people.add(visitor); } };
}
