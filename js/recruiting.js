// Recruiting classes and the transfer portal, without rosters.
//
// A team's incoming talent is a list of units on the team (`t.units`):
//   { id, kind: 'class', year, stars, rank, pts: { off, pit, def } }
//     a recruiting class signed for season `year`. It phases in: 35% of its
//     points as freshmen, 70% as sophomores, all of them as juniors and
//     seniors, and then it graduates.
//   { id, kind: 'transfer', year, until, from, stars, pos, pts }
//     a transfer from the portal, fully developed from `year` through `until`.
// A team's ratings change each offseason by what its units add or take away
// between the two seasons (new class in, classes growing, seniors out,
// transfers in and out), on top of its development points. A team signing
// the same class every year stands still; better classes lift it, and a team
// that rode a great senior class drops when it graduates.

import { rng, normal, hashStr, clamp } from './util.js?v=20261222114245';
import { records } from './standings.js?v=20261222114245';
import { cityPoint, miles } from './geo.js?v=20261222114245';

export const RATING_KEYS = ['off', 'pit', 'def'];
export const CLASS_PHASE = [0.35, 0.7, 1, 1];
export const POS = { off: 'hitter', pit: 'pitcher', def: 'fielder' };
const ovrOf = t => 0.4 * t.off + 0.4 * t.pit + 0.2 * t.def;

// How much of a unit counts in season Y (0 to 1).
export function unitShare(u, Y) {
  if (u.kind === 'transfer') return Y >= u.year && Y <= u.until ? 1 : 0;
  const age = Y - u.year;
  return age >= 0 && age < CLASS_PHASE.length ? CLASS_PHASE[age] : 0;
}
// A unit's points in season Y, and a team's total from all of its units.
const unitPts = (u, Y) => Object.fromEntries(RATING_KEYS.map(k => [k, (u.pts[k] || 0) * unitShare(u, Y)]));
export function pipeline(units, Y) {
  const out = { off: 0, pit: 0, def: 0 };
  for (const u of units || []) for (const k of RATING_KEYS) out[k] += (u.pts[k] || 0) * unitShare(u, Y);
  return out;
}
// The season a unit was last on the team (a class's senior year).
export const lastYear = u => (u.kind === 'transfer' ? u.until : u.year + CLASS_PHASE.length - 1);

// Class sizes: the points a class brings over its four years, by stars.
// An average class is worth about 8 (three stars).
// How far apart classes are: points of class value per point of recruiting power.
export const CLASS_SCALE = 1.6, LEGACY_SLOPE = 1 / 1.9;
// Where in the league (0 = the top program, 1 = the bottom) a transfer with
// so many stars aims to land.
export const PORTAL_AIM = { 5: 0.05, 4: 0.2, 3: 0.4, 2: 0.6, 1: 0.75 };
export const STAR_VALUE = { 5: 16, 4: 12, 3: 8.5, 2: 5, 1: 2.5 };
export const starsLabel = n => '★'.repeat(n);
// Stars from where a class ranks: top 8% five stars, next 22% four, next 40% three.
function starsFromRank(rank, n) {
  const p = rank / Math.max(1, n);
  return p <= 0.08 ? 5 : p <= 0.3 ? 4 : p <= 0.7 ? 3 : 2;
}

// A class's split across OFF, PIT and DEF: a little random, leaning to the
// team's weakest area (coaches recruit to need).
function classFocus(t, r) {
  const avg = (t.off + t.pit + t.def) / 3;
  const w = RATING_KEYS.map(k => Math.max(0.15, 0.45 + r() * 0.55 + (avg - t[k]) / 12));
  const s = w.reduce((a, b) => a + b, 0);
  return Object.fromEntries(RATING_KEYS.map((k, i) => [k, w[i] / s]));
}
// Last season's ratings during an offseason (so placing points doesn't
// reshuffle recruiting), otherwise the team's ratings.
const rt = t => t.dev?.prev || t;
const splitPts = (V, focus) => Object.fromEntries(RATING_KEYS.map(k => [k, Math.round(V * focus[k] * 10) / 10]));

// Teams with no units yet (an older save, a new team) get four classes that
// match their current talent, so nothing jumps: an 80 program has been
// signing classes worth about 10.5, a 60 program about 5.5.
export function legacyUnits(t, lastSeason) {
  const V = clamp(9 + (ovrOf(t) - 70) * LEGACY_SLOPE, 0.3, 24);
  const r = rng(hashStr(`legacy|${t.school}|${lastSeason}`));
  const out = [];
  for (let i = 3; i >= 0; i--) {
    const pts = splitPts(V, classFocus(t, r));
    out.push({ id: `${t.school}|c${lastSeason - i}`, kind: 'class', year: lastSeason - i, stars: V >= 13 ? 5 : V >= 10 ? 4 : V >= 6.5 ? 3 : 2, rank: null, legacy: true, pts });
  }
  return out;
}

// Recruiting hotbeds: schools in these states recruit a little better.
const HOTBEDS = ['CA', 'TX', 'FL', 'GA', 'AZ', 'OK', 'Calif.', 'Texas', 'Fla.', 'Ga.', 'Ariz.', 'Okla.', 'California', 'Florida', 'Georgia', 'Arizona', 'Oklahoma'];
const inHotbed = t => { const st = (t.city || '').split(',').pop().trim(); return HOTBEDS.includes(st); };

// What a school's class would be worth before luck: program prestige most,
// then the head coach, then last season's results and the region.
export function recruitingPower({ program = 50, coach = 45, wp = 0.5, vacant = false, hotbed = false }) {
  return ((program - 50) / 10) * 0.6 + ((coach - 50) / 10) * 0.6 + (wp - 0.5) * 6 + (hotbed ? 0.6 : 0) + (vacant ? -1.5 : 0);
}

// The whole offseason's recruiting and portal, worked out from the draft as
// it stands (coaches, prestige, last season) plus the commissioner's
// overrides. It's deterministic for a given offseason, so hiring a coach or
// changing an override reworks it without reshuffling everything else.
//   ctx: { year (next season), last (season just played), teams (draft
//          teams, with units), coachP (coach prestige by id), progP
//          (program prestige by school), coach0 (coach at season's end by
//          school), overrides: { stars: {school: n}, portal: {id: school|''} } }
export function recruitingPlan(ctx) {
  const { year, last, teams, coachP = {}, progP = {}, coach0 = {}, overrides = {} } = ctx;
  const recs = last ? records(last) : {};
  const names = Object.keys(teams).sort();
  // 1. Classes.
  const raw = {};
  for (const s of names) {
    const t = teams[s], rec = recs[s], wp = rec && rec.w + rec.l ? rec.w / (rec.w + rec.l) : 0.5;
    const r = rng(hashStr(`class|${year}|${s}`));
    const luck = normal(r) * 1.6;
    const power = recruitingPower({ program: progP[s] ?? 50, coach: t.coachId ? coachP[t.coachId] ?? 45 : 45, wp, vacant: !t.coachId, hotbed: inHotbed(t) });
    raw[s] = { V: clamp(9 + (power + luck) * CLASS_SCALE, 0.3, 20), focus: classFocus(rt(t), r), power };
  }
  const order = [...names].sort((a, b) => raw[b].V - raw[a].V || a.localeCompare(b));
  const classes = {};
  order.forEach((s, i) => {
    const forced = overrides.stars?.[s];
    const stars = forced || starsFromRank(i + 1, order.length);
    const V = forced ? STAR_VALUE[forced] : raw[s].V;
    classes[s] = { id: `${s}|c${year}`, kind: 'class', year, stars, rank: i + 1, pts: splitPts(V, raw[s].focus), value: Math.round(V * 10) / 10, override: !!forced };
  });
  // Final class ranks follow the values after any overrides.
  [...names].sort((a, b) => classes[b].value - classes[a].value || a.localeCompare(b)).forEach((s, i) => { classes[s].rank = i + 1; });

  // 2. Portal entries: players leave teams that changed coaches, lost, or
  // just by chance, out of a class (or transfer) with eligibility left.
  const entries = [];
  for (const s of names) {
    const t = teams[s], rec = recs[s], wp = rec && rec.w + rec.l ? rec.w / (rec.w + rec.l) : 0.5;
    const r = rng(hashStr(`portal|${year}|${s}`));
    const changed = (t.coachId || null) !== (coach0[s] ?? t.coachId ?? null);
    const deep = ovrOf(rt(t)) >= 85; // a loaded roster: someone leaves to play
    const p = 0.14 + (changed ? 0.32 : 0) + (!t.coachId ? 0.15 : 0) + (wp < 0.45 ? 0.14 : 0) + (deep ? 0.2 : 0);
    const n = (r() < p ? 1 : 0) + (r() < p * 0.45 ? 1 : 0);
    const pool = (t.units || []).filter(u => lastYear(u) >= year && unitShare(u, year - 1) > 0);
    for (let i = 0; i < n && pool.length; i++) {
      const u = pool[Math.floor(r() * pool.length)];
      const k = RATING_KEYS.reduce((a, b) => ((u.pts[b] || 0) > (u.pts[a] || 0) ? b : a));
      const share = Math.max(0.6, Math.round((u.pts[k] || 0) * (0.3 + r() * 0.2) * 10) / 10);
      if ((u.pts[k] || 0) < share + 0.3) continue;
      const gain = share; // a transfer counts fully at the new school
      const stars = gain >= 2.6 ? 5 : gain >= 1.9 ? 4 : gain >= 1.2 ? 3 : 2;
      entries.push({ id: `${year}|${s}|${u.id}|${k}|${i}`, from: s, unit: u.id, pos: k, share, stars, until: lastYear(u), reason: changed ? 'coaching change' : !t.coachId ? 'no head coach' : wp < 0.45 ? 'losing season' : deep ? 'crowded depth chart' : 'more playing time', seed: r() });
    }
  }
  // 3. Where they go: the school that fits him best. A player looks for a
  // program at his level (a five-star aims high, a two-star for a place to
  // play, and reaching above his level costs less than settling below it),
  // playing time at his spot, a coach he likes and a school near home, plus
  // a good dose of personal reasons. At most 2 per school, and the more a
  // school has already taken, the less room it has.
  const taken = {};
  const avgOf = t => (t.off + t.pit + t.def) / 3;
  const R = Object.fromEntries(names.map(s => [s, rt(teams[s])]));
  const byP = [...names].sort((a, b) => (progP[b] ?? 50) - (progP[a] ?? 50) || a.localeCompare(b));
  const q = Object.fromEntries(byP.map((s, i) => [s, byP.length > 1 ? i / (byP.length - 1) : 0.5]));
  for (const e of entries.sort((a, b) => b.share - a.share || a.id.localeCompare(b.id))) {
    const forced = overrides.portal?.[e.id];
    if (forced !== undefined) { e.to = forced || null; e.override = true; if (forced) taken[forced] = (taken[forced] || 0) + 1; continue; }
    const r = rng(hashStr(`dest|${e.id}`));
    const home = cityPoint(teams[e.from].city), aim = PORTAL_AIM[e.stars] ?? 0.5;
    let best = null, bestV = -Infinity;
    for (const s of names) {
      if (s === e.from || (taken[s] || 0) >= 2) continue;
      const t = teams[s];
      const d = home && cityPoint(t.city) ? miles(home, cityPoint(t.city)) : 800;
      const gap = q[s] - aim, level = -(gap < 0 ? -gap * 4 : gap * 6);
      const v = level + (avgOf(R[s]) - R[s][e.pos]) / 3 + ((t.coachId ? coachP[t.coachId] ?? 45 : 35) - 50) / 20 - d / 900 - (taken[s] || 0) * 0.6 - (t.conference === teams[e.from].conference ? 0.5 : 0) + normal(r) * 1.1;
      if (v > bestV) { bestV = v; best = s; }
    }
    e.to = best;
    if (best) taken[best] = (taken[best] || 0) + 1;
  }
  return { classes, entries: entries.sort((a, b) => b.stars - a.stars || b.share - a.share || a.id.localeCompare(b.id)) };
}

// Apply a plan: the units each team carries into next season (new class,
// transfers in, players out), and the rating change it brings.
export function applyPlan(teams, plan, year) {
  const out = {};
  const units = Object.fromEntries(Object.entries(teams).map(([s, t]) => [s, (t.units || []).map(u => ({ ...u, pts: { ...u.pts } }))]));
  const lost = {}, gained = {};
  for (const e of plan.entries) {
    if (!e.to || !units[e.to]) continue;
    const u = units[e.from]?.find(x => x.id === e.unit);
    if (!u) continue;
    u.pts[e.pos] = Math.round(((u.pts[e.pos] || 0) - e.share) * 10) / 10;
    units[e.to].push({ id: `${e.id}|in`, kind: 'transfer', year, until: e.until, from: e.from, stars: e.stars, pos: e.pos, pts: { off: 0, pit: 0, def: 0, [e.pos]: e.share } });
    (lost[e.from] ||= []).push(e); (gained[e.to] ||= []).push(e);
  }
  for (const [s, t] of Object.entries(teams)) {
    const before = pipeline(t.units || [], year - 1);
    const next = units[s].filter(u => lastYear(u) >= year);
    if (plan.classes[s]) next.push(plan.classes[s]);
    const after = pipeline(next, year);
    const delta = Object.fromEntries(RATING_KEYS.map(k => [k, Math.round(after[k] - before[k])]));
    // The pieces, for display: the new class, everyone else growing or
    // graduating, and the portal.
    const cls = plan.classes[s] ? pipeline([plan.classes[s]], year) : { off: 0, pit: 0, def: 0 };
    const grad = (t.units || []).filter(u => lastYear(u) === year - 1).reduce((n, u) => n + RATING_KEYS.reduce((m, k) => m + (u.pts[k] || 0) * unitShare(u, year - 1), 0), 0);
    out[s] = {
      units: next.map(u => { const { value, override, ...rest } = u; return rest; }), delta,
      total: RATING_KEYS.reduce((n, k) => n + delta[k], 0),
      newClass: RATING_KEYS.reduce((n, k) => n + cls[k], 0), graduating: grad,
      lost: lost[s] || [], gained: gained[s] || [],
    };
  }
  return out;
}

// A unit's line for the team page: what it is and what it adds this season.
export function describeUnit(u, Y) {
  const add = RATING_KEYS.reduce((n, k) => n + (u.pts[k] || 0) * unitShare(u, Y), 0);
  const focus = RATING_KEYS.reduce((a, b) => ((u.pts[b] || 0) > (u.pts[a] || 0) ? b : a));
  const yearsLeft = lastYear(u) - Y + 1;
  if (u.kind === 'transfer') return { title: `${starsLabel(u.stars)} transfer ${POS[u.pos]} from ${u.from}`, add, yearsLeft, focus: u.pos };
  const cls = ['Freshmen', 'Sophomores', 'Juniors', 'Seniors'][Y - u.year] || 'Graduated';
  return { title: `${u.year} class · ${starsLabel(u.stars)}${u.rank ? ` (#${u.rank})` : ''}`, sub: cls, add, yearsLeft, focus };
}
