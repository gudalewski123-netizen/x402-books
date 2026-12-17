// Makes public/preview.png, the picture shown beside shared links. Needs Google Chrome and a running site: node scripts/preview-picture.mjs http://localhost:4020
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = process.argv[2] ?? 'http://localhost:4020', b = await (await fetch(`${site}/api/board`)).json(), p = b.periods.find((q) => q.weeks === 104);
const rows = p.rows.filter((r) => !r.closed).map((r) => r.versus).sort((x, y) => y - x), W = 1072, H = 270, slot = W / rows.length, y = (v) => H * (0.5 - Math.max(-1, Math.min(0.5, v))) / 1.5;
const bars = rows.map((v, i) => `<rect x="${i * slot + 1}" width="${slot - 2}" y="${Math.min(y(v), y(0))}" height="${Math.max(1, Math.abs(y(v) - y(0)))}" rx="2" fill="${v > 0 ? '#338ced' : '#e76624'}"/>`).join('');
const cut = rows.filter((v) => v > 0.5).length, when = new Date(b.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const key = (colour, text) => `<span style="display:inline-block;width:22px;height:5px;border-radius:3px;background:${colour};margin:0 12px 6px 0"></span>${text}`;
const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;width:1072px;height:518px;padding:56px 64px;background:#0f1513;color:#e6ece8;font-family:"Avenir Next",system-ui,sans-serif}h1{margin:0;font-size:60px;line-height:1.1;letter-spacing:-1px}p{margin:14px 0 30px;font-size:30px;color:#a3b0a9}footer{margin-top:26px;font-size:24px;color:#a3b0a9;display:flex;gap:40px}footer b{margin-left:auto;font-weight:400}</style>
<h1>Did XRPL pools beat holding?</h1><p>Over two years, ${p.ahead} of ${p.counted} large XRP pools did.</p><svg width="${W}" height="${H}">${bars}<line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="#a3b0a9"/></svg>
<footer><span>${key('#338ced', 'The pool did better')}</span><span>${key('#e76624', 'Holding did better')}</span><b>To ${when}${cut ? `, ${cut} bars cut short` : ''}</b></footer>`;
const dir = mkdtempSync(join(tmpdir(), 'preview-')), page = join(dir, 'p.html'); writeFileSync(page, html);
execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--user-data-dir=${join(dir, 'c')}`, '--hide-scrollbars', '--window-size=1200,630', `--screenshot=${fileURLToPath(new URL('../public/preview.png', import.meta.url))}`, `file://${page}`], { stdio: 'ignore' });
rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
