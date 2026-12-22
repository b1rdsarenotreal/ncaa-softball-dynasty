// Poll bench: the real seasons with their real results, the app's poll
// rebuilt week by week and compared with the real NFCA poll.
//   PEAR_RAW=<dir with schedule-<year>.json> node tools/poll_fit/bench.mjs
// (the PEAR downloads stay outside the repo; see tools/fetch_pear.sh).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { newLeague, currentSeason } = await import(`${REPO}/js/league.js`);
const P = await import(`${REPO}/js/polls.js`);
const { REAL_POLLS } = await import(`${REPO}/js/real.js`);
const RAW = process.env.PEAR_RAW;
if (!RAW) throw new Error('Set PEAR_RAW to the folder with the PEAR schedule downloads.');
// Real results by app school name: [date, home, away, homeR, awayR, neutral].
const names = {};
for (const l of fs.readFileSync(`${REPO}/data/teams.txt`, 'utf8').split('\n')) { const p = l.split('|'); if (p.length > 2) { names[p[0]] = p[1]; names[p[1]] = p[1]; } }
const results = {};
for (const y of Object.keys(REAL_POLLS)) {
  const f = `${RAW}/schedule-${y}.json`;
  if (!fs.existsSync(f)) continue;
  results[y] = JSON.parse(fs.readFileSync(f)).games.filter(g => g.home_score != null && names[g.home_team] && names[g.away_team])
    .map(g => [g.Date, names[g.home_team], names[g.away_team], g.home_score, g.away_score, g.neutral ? 1 : 0]);
}
// The NFCA polls in the bench's form: { asOf, final, pre, ranks: [[team, ...]], others: [[team, pts]] }.
const polls = Object.fromEntries(Object.entries(REAL_POLLS).map(([y, ps]) => [y, ps.map(p => ({ asOf: p.asOf, final: p.week === 'final', pre: p.week === 0, ranks: p.ranks, others: p.others }))]));
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const day0 = s => new Date(`${s.opening}T12:00:00Z`);
const weekOf = (s, date) => Math.floor((new Date(`${date}T12:00:00Z`) - day0(s)) / 864e5 / 7) + 1;

const LOADED = {};
export function loadSeason(year) {
  if (LOADED[year]) { const x = LOADED[year]; x.s.polls = {}; return x; }
  const L = newLeague({ year }), s = currentSeason(L);
  const open = {};
  for (const g of s.games) (open[`${g.week}|${g.day}|${g.home}|${g.away}`] ||= []).push(g);
  let id = Math.max(...s.games.map(g => g.id)) + 1, extra = 0;
  for (const [date, h, a, hr, ar, neu] of results[year]) {
    if (!s.teams[h] || !s.teams[a] || hr === ar) continue;
    const week = weekOf(s, date), day = DOW[new Date(`${date}T12:00:00Z`).getUTCDay()];
    const g = open[`${week}|${day}|${h}|${a}`]?.find(x => !x.final);
    const fill = x => Object.assign(x, { homeR: hr, awayR: ar, final: true, homeLine: [], awayLine: [] });
    if (g) fill(g);
    else { extra++; s.games.push(fill({ id: id++, week, day, order: 3, home: h, away: a, neutral: !!neu, type: 'conf', event: 'x' })); }
  }
  s.polls = {}; s.__pollMemo = {};
  // Last season's real final poll carries into the preseason, as the
  // dynasty carries its own final.
  const lastFinal = polls[year - 1]?.find(p => p.final);
  s.carryPoll = lastFinal ? { week: 'final', ranks: lastFinal.ranks.filter(x => s.teams[x[0]]).map(x => ({ team: x[0] })), others: [] } : null;
  return (LOADED[year] = { L, s, extra });
}
// Real polls by app week (weekly polls only), plus preseason.
export function realPolls(s, year) {
  const out = {};
  for (const p of polls[year]) {
    if (p.final) out.final = p;
    else if (p.pre) out[0] = p;
    else out[weekOf(s, p.asOf)] = p;
  }
  return out;
}
const CAP = 40;
export function compare(app, real) {
  const aOrder = [...app.ranks.map(x => x.team), ...app.others.map(x => x.team)];
  const rOrder = [...real.ranks.map(x => x[0]), ...real.others.map(x => x[0])];
  const ra = t => { const i = aOrder.indexOf(t); return i < 0 ? CAP : Math.min(CAP, i + 1); };
  const rr = t => { const i = rOrder.indexOf(t); return i < 0 ? CAP : Math.min(CAP, i + 1); };
  const A = app.ranks.map(x => x.team), R = real.ranks.map(x => x[0]);
  const union = [...new Set([...A, ...R])];
  const mae = union.reduce((n, t) => n + Math.abs(ra(t) - rr(t)), 0) / union.length;
  const overlap = A.filter(t => R.includes(t)).length;
  const top10 = A.slice(0, 10).filter(t => R.slice(0, 10).includes(t)).length;
  return { mae, overlap, top10 };
}
// Run every season: rolling (the app's own polls carry week to week).
export function run(years = [2021, 2022, 2023, 2024, 2025, 2026], { verbose = false, oneStep = false } = {}) {
  const tot = { mae: 0, overlap: 0, top10: 0, n: 0 }, per = {};
  for (const y of years) {
    const { s } = loadSeason(y);
    const real = realPolls(s, y);
    const weeks = Object.keys(real).filter(k => k !== 'final' && +k > 0).map(Number).sort((a, b) => a - b);
    s.polls[0] = P.generatePoll(s, 0);
    const row = { mae: 0, overlap: 0, top10: 0, n: 0 };
    for (const w of weeks) {
      if (oneStep) { const prev = real[weeks[weeks.indexOf(w) - 1]] || real[0]; for (const k of Object.keys(s.polls)) delete s.polls[k]; s.polls[w - 1] = { week: w - 1, ranks: prev.ranks.map(x => ({ team: x[0] })), others: [] }; }
      const app = P.generatePoll(s, w);
      s.polls[w] = app;
      const c = compare(app, real[w]);
      if (verbose) console.log(y, 'wk', w, c.mae.toFixed(2), c.overlap, c.top10);
      for (const k of ['mae', 'overlap', 'top10']) { row[k] += c[k]; tot[k] += c[k]; }
      row.n++; tot.n++;
    }
    per[y] = { mae: +(row.mae / row.n).toFixed(2), overlap: +(row.overlap / row.n).toFixed(1), top10: +(row.top10 / row.n).toFixed(1) };
  }
  return { mae: tot.mae / tot.n, overlap: tot.overlap / tot.n, top10: tot.top10 / tot.n, per };
}
if (process.argv[1].endsWith('bench.mjs')) {
  const t = Date.now();
  const { s, extra } = loadSeason(2021);
  const filled = s.games.filter(g => g.type === 'regular' && g.final).length, all = s.games.filter(g => g.type === 'regular').length;
  console.log('2021: filled', filled, 'of', all, 'regular games; extra games', extra);
  console.log('real poll weeks 2021:', Object.keys(realPolls(s, 2021)).join(','));
  const r = run(undefined, { verbose: process.argv.includes('-v') });
  console.log(JSON.stringify(r), ((Date.now() - t) / 1000).toFixed(0) + 's');
}
