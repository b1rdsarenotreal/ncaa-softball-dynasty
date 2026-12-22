// League (dynasty) lifecycle: creating the league, saving results,
// simulating, adding teams and conferences, and rolling into new seasons.

import { START_YEAR, CONFERENCES, COACHES, seedTeams, makeTeam, fillSite } from './data.js?v=20261222010458';
import { generateSchedule, blankGame, DAY_ORDER, DEFAULT_REG_WEEKS, confWeeksFor, confRounds, confSeriesCounts } from './schedule.js?v=20261222010458';
import { simulateGame, estimateHitsErrors } from './sim.js?v=20261222010458';
import { recruitingPlan, applyPlan, legacyUnits, pipeline } from './recruiting.js?v=20261222010458';
import { generatePoll, releaseDuePolls } from './polls.js?v=20261222010458';
import { replayRatings, ensureBase } from './ratings.js?v=20261222010458';
import { progress, lockField, postWeeks, allEvents, regWeeksOf, DEFAULT_NCAA, pickConfHosts, postseasonFinish, citySiteNames, wsTeams } from './postseason.js?v=20261222010458';
import { isFinal, records, INDEPENDENT, NPI_DIALS } from './standings.js?v=20261222010458';
import { REAL, isRealYear, realTeams, realSchedule, applyRealSettings, ensureRealConferences, realPreseasonPoll } from './real.js?v=20261222010458';
import { rng, normal, clamp, hashStr } from './util.js?v=20261222010458';

export const SCHEMA_VERSION = 4;

export function defaultSettings() {
  return {
    volatility: 1, runRule: true, tiebreaker: true, confTourney: {}, confFormat: {}, index: 'npi', committee: 'tiers', npi: { ...NPI_DIALS }, mcwsName: "Women's College World Series", mcwsVenue: 'Devon Park', mcwsCity: 'Oklahoma City, Oklahoma', development: 'normal', form: 'normal',
    regWeeks: DEFAULT_REG_WEEKS, midweek: 'mixed', midweekFreq: 'half', tourneyWeeks: 3, midweekStart: 4, midweekSkipLast: true, ncaa: { ...DEFAULT_NCAA },
  };
}

export function newSeason(year, teams, settings = defaultSettings(), prev = null) {
  const season = {
    year, teams, games: [], polls: {}, post: {}, phase: 'regular', nextId: 1,
    settings: JSON.parse(JSON.stringify(settings)), overrides: { regChamps: {}, autoBids: {} }, carryPoll: null,
  };
  if (isRealYear(year)) {
    // A real season: real teams' schedule, length and conference tournaments.
    applyRealSettings(season);
    season.games = realSchedule(season);
  } else {
    season.games = generateSchedule(season, undefined, prev);
  }
  pickConfHosts(season, prev);
  return season;
}

// Turn the coach names on new teams into coaches (people) in the league.
export function attachCoaches(league, teams) {
  for (const t of Object.values(teams)) {
    if (t.coach != null) { if (!t.coachId && t.coach) t.coachId = newCoach(league, t.coach); delete t.coach; }
    t.coachId ??= null;
  }
}

// In a real season, conferences without teams that year are retired (they
// come back if a later season has teams in them again).
function syncRealConferences(league, teams) {
  ensureRealConferences(league, teams);
  const used = new Set(Object.values(teams).map(t => t.conference));
  for (const [c, info] of Object.entries(league.conferences)) if (!used.has(c)) info.retired = true;
}

export function newLeague({ name = 'NCAA Softball Dynasty', year = START_YEAR, teams = isRealYear(year) ? realTeams(year) : seedTeams(), conferences = CONFERENCES } = {}) {
  if (isRealYear(year)) {
    // Only the conferences that exist that year.
    const used = new Set(Object.values(teams).map(t => t.conference));
    conferences = Object.fromEntries(Object.entries(conferences).filter(([c]) => used.has(c)));
  }
  const season = newSeason(year, teams);
  season.polls[0] = (isRealYear(year) && realPreseasonPoll(season)) || generatePoll(season, 0);
  const league = {
    schema: SCHEMA_VERSION, name, currentYear: year, confLogos: true,
    conferences: JSON.parse(JSON.stringify(conferences)),
    coaches: {}, nextCoachId: 1,
    seasons: { [year]: season },
  };
  ensureIndependent(league);
  for (const t of Object.values(teams)) { t.coachId = t.coach ? newCoach(league, t.coach) : null; delete t.coach; }
  return league;
}

// ---------- coaches ----------
// Coaches are people in the dynasty: league.coaches[id] = { id, name }, and
// each season's team points at one with coachId. Hiring a coach who is at
// another program leaves that program's job open.

export function newCoach(league, name) {
  name = String(name || '').trim();
  if (!name) throw new Error('Give the coach a name.');
  league.coaches ||= {};
  league.nextCoachId ||= 1;
  const id = `c${league.nextCoachId++}`;
  league.coaches[id] = { id, name };
  return id;
}

export const coachName = (league, id) => (id && league.coaches?.[id]?.name) || '';

// The school a coach leads in a set of teams, if any.
export function coachSchool(teams, id) {
  return id ? Object.values(teams).find(t => t.coachId === id)?.school || null : null;
}

// Put coach `id` (or nobody, with null) in charge of `school`. Returns the
// school the coach left, if any; that job is now open.
export function hireCoach(teams, school, id) {
  const from = coachSchool(teams, id);
  if (from && from !== school) teams[from].coachId = null;
  teams[school].coachId = id || null;
  return from && from !== school ? from : null;
}

// Coaches not leading any team in `teams`.
export function availableCoaches(league, teams) {
  const busy = new Set(Object.values(teams).map(t => t.coachId).filter(Boolean));
  return Object.values(league.coaches || {}).filter(c => !busy.has(c.id)).sort((a, b) => a.name.localeCompare(b.name));
}

export const currentSeason = league => league.seasons[league.currentYear];

// ---------- results ----------

export function applyResult(g, res, source = 'sim') {
  g.homeLine = res.homeLine; g.awayLine = res.awayLine;
  g.homeR = res.home.R; g.homeH = res.home.H; g.homeE = res.home.E;
  g.awayR = res.away.R; g.awayH = res.away.H; g.awayE = res.away.E;
  g.runRule = !!res.runRule;
  g.final = true; g.source = source;
}

export function clearResult(g) {
  Object.assign(g, { final: false, homeLine: [], awayLine: [], homeR: null, homeH: null, homeE: null, awayR: null, awayH: null, awayE: null, source: null, runRule: false });
  delete g.heEstimated;
}

// Hits and errors for a hand-entered line score, from the teams' ratings.
export function estimateHE(season, g, homeLine, awayLine) {
  const s = season.settings;
  return estimateHitsErrors(season.teams[g.home], season.teams[g.away], g, homeLine, awayLine, {
    seed: hashStr(`${season.year}|${g.id}|${homeLine.join(',')}|${awayLine.join(',')}`), volatility: s.volatility, tiebreaker: s.tiebreaker,
  });
}

// Hand-entered games saved before hits and errors were estimated have 0 hits
// and 0 errors for both teams. Fill those in. Returns how many were updated.
export function backfillHitsErrors(season) {
  let n = 0;
  for (const g of season.games) {
    if (!g.final || g.source !== 'manual' || !season.teams[g.home] || !season.teams[g.away]) continue;
    if (g.homeH || g.awayH || g.homeE || g.awayE || (g.homeR + g.awayR) === 0) continue;
    const e = estimateHE(season, g, g.homeLine, g.awayLine);
    g.homeH = e.home.H; g.homeE = e.home.E; g.awayH = e.away.H; g.awayE = e.away.E; g.heEstimated = true;
    n++;
  }
  return n;
}

export function simResult(season, g, seed) {
  const s = season.settings;
  return simulateGame(season.teams[g.home], season.teams[g.away], g, { seed, volatility: s.volatility, runRule: s.runRule, tiebreaker: s.tiebreaker });
}

// After any change: advance brackets and release polls that are due.
export function afterChange(season) {
  replayRatings(season);
  progress(season);
  releaseDuePolls(season, postWeeks(season).conf);
}

// Simulate unplayed games matching `filter`, in calendar order. Postseason
// games appear as earlier rounds finish, so keep going until none are left.
export function simGames(season, filter = () => true, { max = 50000, autoLock = false } = {}) {
  let n = 0;
  for (;;) {
    afterChange(season);
    if (autoLock && season.phase === 'selection') { lockField(season); afterChange(season); }
    const next = season.games.filter(g => !isFinal(g) && filter(g)).sort((a, b) => a.week - b.week || a.order - b.order || a.id - b.id)[0];
    if (!next || n >= max) break;
    // Games in the same time slot don't depend on each other (a team plays
    // once per slot, and later rounds only appear once earlier ones finish),
    // so a whole slate is played from the same ratings before they're
    // recalculated. With 300 teams this keeps a season sim fast.
    const slate = season.games.filter(g => !isFinal(g) && filter(g) && g.home && g.away && g.week === next.week && g.order === next.order && g.day === next.day).slice(0, max - n);
    if (!slate.includes(next)) slate.unshift(next);
    const results = slate.map(g => [g, simResult(season, g)]);
    for (const [g, r] of results) applyResult(g, r);
    n += slate.length;
  }
  afterChange(season);
  return n;
}

// ---------- editing ----------

export function addGame(season, fields) {
  const g = blankGame(season, { ...fields, order: DAY_ORDER[fields.day] ?? 4 });
  season.games.push(g);
  return g;
}

export function deleteGame(season, id) { season.games = season.games.filter(g => g.id !== id); }

// Adds a team to a set of teams (a season's, or the offseason draft's).
export function addTeam(league, teams, fields) {
  fields = { ...fields, school: fields.school?.trim() };
  if (!fields.school) throw new Error('Give the team a name.');
  if (teams[fields.school]) throw new Error('There is already a team with that name.');
  if (!league.conferences[fields.conference]) throw new Error('Pick a conference.');
  const { coachId = null, coachName: newName = '' } = fields;
  delete fields.coach;
  teams[fields.school] = makeTeam({ ...fields, coachId: null });
  delete teams[fields.school].coach;
  if (coachId) hireCoach(teams, fields.school, coachId);
  else if (newName.trim()) teams[fields.school].coachId = newCoach(league, newName);
  return teams[fields.school];
}

// Removes the team and its unplayed games. Played games stay in the record.
export function removeTeam(season, school) {
  delete season.teams[school];
  season.games = season.games.filter(g => isFinal(g) || (g.home !== school && g.away !== school));
}

export function renameTeam(league, season, from, to) {
  to = to.trim();
  if (!to || to === from) return;
  if (season.teams[to]) throw new Error('There is already a team with that name.');
  for (const s of Object.values(league.seasons)) {
    if (!s.teams[from]) continue;
    s.teams[to] = { ...s.teams[from], school: to };
    delete s.teams[from];
    const swap = x => (x === from ? to : x);
    for (const g of s.games) { g.home = swap(g.home); g.away = swap(g.away); }
    for (const p of Object.values(s.polls || {})) { for (const r of p.ranks) r.team = swap(r.team); for (const r of p.others || []) r.team = swap(r.team); }
    const post = s.post || {};
    for (const k of Object.keys(post.sigs || {})) if (post.sigs[k]) post.sigs[k] = post.sigs[k].split('|').map(swap).join('|');
    for (const ev of allEvents(s)) {
      ev.seeds = ev.seeds.map(swap); ev.champion = swap(ev.champion); if (ev.host) ev.host = swap(ev.host);
      for (const n of ev.nodes) { n.winner = swap(n.winner); n.loser = swap(n.loser); }
    }
    if (post.field) for (const f of post.field) f.team = swap(f.team);
    post.champion = swap(post.champion); post.runnerUp = swap(post.runnerUp);
    for (const c of Object.keys(s.confHosts || {})) s.confHosts[c] = swap(s.confHosts[c]);
  }
}

// Keep conferences (and each season's conference tournaments) in A–Z order,
// so every list built from them reads alphabetically.
export function sortConferences(league) {
  const az = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' });
  const sortObj = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => az(a, b)));
  if (league.conferences) league.conferences = sortObj(league.conferences);
  for (const s of Object.values(league.seasons || {})) if (s.post?.confT) s.post.confT = sortObj(s.post.confT);
  return league;
}

export function addConference(league, name, { abbr, color = '#555555' } = {}) {
  name = name.trim();
  if (!name) throw new Error('Give the conference a name.');
  if (league.conferences[name]?.retired) { delete league.conferences[name].retired; league.conferences[name].color = color; return; }
  if (league.conferences[name]) throw new Error('That conference already exists.');
  league.conferences[name] = { abbr: abbr || name.split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 4), color };
  sortConferences(league);
}

export function renameConference(league, from, to) {
  to = to.trim();
  if (from === INDEPENDENT || to === INDEPENDENT) throw new Error('Independent is reserved for teams without a conference.');
  if (!to || to === from) return;
  if (league.conferences[to]) throw new Error('That conference already exists.');
  league.conferences[to] = league.conferences[from];
  delete league.conferences[from];
  for (const s of Object.values(league.seasons)) {
    for (const t of Object.values(s.teams)) if (t.conference === from) t.conference = to;
    if (s.settings.confTourney?.[from] != null) { s.settings.confTourney[to] = s.settings.confTourney[from]; delete s.settings.confTourney[from]; }
    for (const k of ['regChamps', 'autoBids']) if (s.overrides?.[k]?.[from]) { s.overrides[k][to] = s.overrides[k][from]; delete s.overrides[k][from]; }
    if (s.post?.confT?.[from]) { s.post.confT[to] = { ...s.post.confT[from], conf: to }; delete s.post.confT[from]; }
    for (const f of s.post?.field || []) if (f.conf === from) f.conf = to;
  }
  sortConferences(league);
}

export function deleteConference(league, season, name) {
  if (name === INDEPENDENT) throw new Error('Independent can\'t be deleted; it holds teams without a conference.');
  if (Object.values(season.teams).some(t => t.conference === name)) throw new Error('Move its teams to another conference first.');
  const usedEarlier = Object.values(league.seasons).some(s => Object.values(s.teams).some(t => t.conference === name));
  if (!usedEarlier) delete league.conferences[name];
  else league.conferences[name].retired = true;
}

// Rebuild the regular-season schedule (only before any regular-season game is played).
export function rebuildSchedule(season, prev = null) {
  if (season.games.some(g => g.type === 'regular' && isFinal(g))) throw new Error('Games have already been played this season.');
  season.games = season.games.filter(g => g.type !== 'regular');
  season.games.push(...(isRealYear(season.year) ? realSchedule(season) : generateSchedule(season, hashStr(`${season.year}-${Date.now()}`), prev)));
  season.polls = {};
  season.polls[0] = generatePoll(season, 0);
}

// ---------- next season ----------

// Offseason development: how much the players already on the team improve.
// More after a winning season, more again for beating what its ratings
// predicted and for a deep postseason run, plus some luck, plus the head
// coach (see coachBonus). The commissioner places these points on OFF, PIT
// and DEF in the Offseason. Talent coming and going (recruiting classes,
// graduation, the transfer portal) is separate: see js/recruiting.js.
const DEV_LUCK = { none: 0, small: 3, normal: 5, big: 8 };
const FINISH_BONUS = { 'National champion': 4.5, 'National runner-up': 3.5, 'WCWS': 3, 'Super Regional': 2, 'Regional champion': 2, 'NCAA Regional': 1.5 };
export const RATING_KEYS = ['off', 'pit', 'def'];
// A little pull toward 70 on what development adds (recruiting does most of it).
export const DEV_DRIFT = 0.08;
export function devPoints(team, season, r, level = 'normal', avgO = 70) {
  if (level === 'none') return 0;
  const rec = season ? records(season)[team.school] : null;
  const o = 0.4 * team.off + 0.4 * team.pit + 0.2 * team.def;
  const played = rec ? rec.w + rec.l : 0;
  const wp = played ? rec.w / played : 0.5;
  // What the ratings said this team should have won, against an average schedule.
  const expected = 1 / (1 + Math.exp(-0.126 * (o - avgO)));
  const finish = season ? FINISH_BONUS[postseasonFinish(season, team.school)] || 0 : 0;
  const pts = (played ? (wp - 0.5) * 5 + (wp - expected) * 12 : 0) + finish - DEV_DRIFT * (o - 70) + normal(r) * (DEV_LUCK[level] ?? DEV_LUCK.normal) * 0.6;
  return clamp(Math.round(pts), -10, 10);
}
// ---------- coaches and development ----------
// Every coach's career in the dynasty: record, seasons, NCAA and MCWS trips, titles.
export function coachResumes(league) {
  const out = {};
  for (const y of Object.keys(league.seasons).map(Number).sort((a, b) => a - b)) {
    const se = league.seasons[y], recs = records(se), ws = new Set(wsTeams(se)), field = new Set((se.post?.field || []).map(f => f.team));
    for (const t of Object.values(se.teams)) {
      if (!t.coachId || !recs[t.school]) continue;
      const c = (out[t.coachId] ||= { w: 0, l: 0, seasons: 0, ncaa: 0, mcws: 0, titles: 0 });
      c.w += recs[t.school].w; c.l += recs[t.school].l; c.seasons++;
      if (field.has(t.school)) c.ncaa++;
      if (ws.has(t.school)) c.mcws++;
      if (se.post?.champion === t.school) c.titles++;
    }
  }
  return out;
}
// Prestige, 0-100 (50 = an average head coach): winning percentage, how often
// his teams make the NCAA tournament, MCWS trips and national titles. A short
// career counts for less, so a coach with one great season isn't an "Elite"
// name yet. A coach with no seasons in the dynasty is a little below average.
// A coach hired from the shortlist starts from his pedigree (`seed`, e.g. 58
// for a blue blood's assistant) instead, and his record takes over as he
// coaches.
export function coachPrestige(res, seed = 45) {
  if (!res || !res.seasons) return seed;
  const g = res.w + res.l, pct = g ? res.w / g : 0.5;
  const raw = (pct - 0.5) * 60 + (res.ncaa / res.seasons - 0.35) * 20 + Math.min(16, res.mcws * 4) + Math.min(21, res.titles * 7);
  const base = 50 + (seed - 45) * (2 / (res.seasons + 2));
  return clamp(Math.round(base + raw * (res.seasons / (res.seasons + 2))), 0, 100);
}
// A coach's prestige from the league: his record plus any pedigree.
export const prestigeOf = (league, resumes, id) => coachPrestige(resumes[id], league.coaches?.[id]?.seed ?? 45);
export const prestigeLabel = p => (p >= 80 ? 'Elite' : p >= 66 ? 'Proven' : p >= 54 ? 'Solid' : p >= 44 ? 'Average' : 'Struggling');
// Rating points a coach adds to (or takes from) a team's offseason allotment.
// A new hire counts double what a coach who stays does: a big-name coach
// arriving at a struggling program makes a jump more likely.
export const COACH_NEW = 1.5, COACH_STAY = 0.75;
export function coachBonus(prestige, isNew) {
  return Math.round(((prestige - 50) / 10) * (isNew ? COACH_NEW : COACH_STAY));
}

// Program prestige, 0-100 (50 = an average program): how good a school has
// been lately. Each past season counts its winning percentage, NCAA bid,
// MCWS trip, national title and final poll rank, and older seasons fade
// (each year back counts 75% as much). A school with little history leans
// on its current talent, so a powerhouse starts out looking like one.
export const PRESTIGE_FADE = 0.75;
export function programPrestiges(league, teams) {
  const years = Object.keys(league.seasons).map(Number).sort((a, b) => b - a);
  const out = {};
  const per = years.map(y => {
    const se = league.seasons[y];
    if (se.phase !== 'complete') return null;
    const recs = records(se), ws = new Set(wsTeams(se)), field = new Set((se.post?.field || []).map(f => f.team));
    const fin = Object.fromEntries((se.polls?.final?.ranks || []).map((x, i) => [x.team, i + 1]));
    const size = se.polls?.final?.ranks?.length || 25;
    return { recs, ws, field, fin, size, champ: se.post?.champion };
  }).filter(Boolean);
  for (const t of Object.values(teams)) {
    let sum = 0, wsum = 0, w = 1;
    for (const x of per) {
      const r = x.recs[t.school];
      if (r && r.w + r.l) {
        const wp = r.w / (r.w + r.l), rk = x.fin[t.school];
        const v = (wp - 0.5) * 80 + (x.field.has(t.school) ? 8 : -3) + (x.ws.has(t.school) ? 10 : 0) + (x.champ === t.school ? 12 : 0) + (rk ? 10 * (x.size + 1 - rk) / x.size : 0);
        sum += v * w; wsum += w;
      }
      w *= PRESTIGE_FADE;
    }
    // Talent stands in for missing history (worth about 1.5 seasons).
    // (In the offseason, last season's talent, so placing points doesn't move it.)
    const g = t.dev?.prev || t, prior = (0.4 * g.off + 0.4 * g.pit + 0.2 * g.def - 70) * 1.6;
    out[t.school] = clamp(Math.round(50 + (sum + prior * 1.5) / (wsum + 1.5)), 0, 100);
  }
  return out;
}
export const programLabel = p => (p >= 80 ? 'Blue blood' : p >= 65 ? 'Power' : p >= 52 ? 'Established' : p >= 40 ? 'Middle' : 'Building');
// Big programs recruit: a prestige 90 program earns about +3 points a year,
// a 20 about -2, which keeps true powers near the top while regression and
// luck still bring most hot teams back.
export const programBonus = p => Math.round((p - 50) / 13);

// A new coach's first year is a roll: most hires land near what his prestige
// promises, some take off, and some flop. A bigger program magnifies it
// (more to work with, more pressure). `fit` is the multiplier, fixed for a
// given school, coach and year so it doesn't change when the page redraws.
export function hireFit(year, school, coachId) {
  const r = rng(hashStr(`fit|${year}|${school}|${coachId}`));
  return clamp(1 + normal(r) * 0.65, -0.6, 1.9);
}
export const fitLabel = f => (f >= 1.4 ? 'Great fit' : f >= 0.8 ? 'Good fit' : f >= 0.3 ? 'Slow start' : 'Rough fit');
// Recompute every draft team's coach points from its coach right now (call
// after any coaching change). `dev.coach0` is the coach who finished last season.
export function syncCoachBonus(league, teams = league.draft?.teams) {
  if (!teams) return;
  const cur = currentSeason(league), off = cur?.settings?.development === 'none';
  const year = league.draft?.year ?? (cur?.year ?? 0) + 1;
  const res = coachResumes(league), prog = programPrestiges(league, teams);
  for (const t of Object.values(teams)) {
    if (!t.dev) continue;
    if (!('coach0' in t.dev)) t.dev.coach0 = t.coachId || null;
    const isNew = (t.coachId || null) !== t.dev.coach0;
    const pr = t.coachId ? prestigeOf(league, res, t.coachId) : null;
    t.dev.prestige = prog[t.school];
    // Program prestige now works through recruiting, not as points of its own.
    t.dev.pb = 0;
    t.dev.fit = isNew && t.coachId ? hireFit(year, t.school, t.coachId) : null;
    // A new hire: his prestige x 1.5, times how the fit turns out, a little
    // bigger at a big program. An empty job costs a point (nobody recruiting).
    const amp = 0.8 + prog[t.school] / 250;
    t.dev.cb = off ? 0 : !t.coachId ? -1 : isNew ? Math.round(coachBonus(pr, true) * t.dev.fit * amp) : coachBonus(pr, false);
    t.dev.coachNew = isNew;
  }
}
// A team's development allotment to place: results and luck, and its coach.
// (Recruiting, graduation and the portal are applied to the ratings directly.)
export const devTotal = t => (t.dev ? t.dev.pts + (t.dev.pb || 0) + (t.dev.cb || 0) : 0);

// ---------- recruiting and the portal ----------
// Every offseason the draft's recruiting plan (classes and portal moves) is
// worked out again from the draft as it stands; each team's starting point
// for development is last season's ratings plus what the plan changes.
// Commissioner overrides live in draft.recruit = { stars: {}, portal: {} }.
export const REC = { pull: 0.35, scale: 1.9 };
export function syncRecruiting(league) {
  const d = league.draft;
  if (!d || d.real) return null;
  const last = currentSeason(league), year = d.year;
  if (last?.settings?.recruiting === false || last?.settings?.development === 'none') return null;
  for (const t of Object.values(d.teams)) if (!t.units) t.units = legacyUnits(t, year - 1);
  const res = coachResumes(league), prog = programPrestiges(league, d.teams);
  const coachP = Object.fromEntries(Object.keys(league.coaches || {}).map(id => [id, prestigeOf(league, res, id)]));
  const coach0 = Object.fromEntries(Object.values(d.teams).map(t => [t.school, t.dev ? t.dev.coach0 ?? null : t.coachId ?? null]));
  d.recruit ||= { stars: {}, portal: {} };
  const plan = recruitingPlan({ year, last, teams: d.teams, coachP, progP: prog, coach0, overrides: d.recruit });
  const applied = applyPlan(d.teams, plan, year);
  // Each rating moves part of the way (REC.pull) toward what the talent on
  // the roster supports: the league's talent level plus REC.scale times how far its pipeline is
  // above the league's. Bigger pipelines keep a team up year after year;
  // graduation and the portal bring others down.
  const ret = Object.values(d.teams).filter(t => t.dev);
  for (const t of ret) t.dev.prev ||= { ...t.dev.start };
  const P = Object.fromEntries(Object.entries(applied).map(([sc, a]) => [sc, pipeline(a.units, year)]));
  // Centered on the league's talent level, fixed the first time recruiting
  // runs (last season's preseason average, so a bigger league may sit below
  // 70), so in-season drift doesn't pile up year after year.
  const pre = t => last?.teams?.[t.school]?.base || t.dev.prev;
  league.talentLevel ||= Object.fromEntries(RATING_KEYS.map(k => [k, ret.length ? Math.round(ret.reduce((n, t) => n + pre(t)[k], 0) / ret.length * 10) / 10 : 70]));
  const center = league.talentLevel;
  const Pbar = Object.fromEntries(RATING_KEYS.map(k => [k, Object.values(P).reduce((n, p) => n + p[k], 0) / (Object.keys(P).length || 1)]));
  for (const t of Object.values(d.teams)) {
    const a = applied[t.school];
    if (!t.dev) continue;
    const target = Object.fromEntries(RATING_KEYS.map(k => [k, center[k] + REC.scale * (P[t.school][k] - Pbar[k])]));
    a.delta = Object.fromEntries(RATING_KEYS.map(k => [k, Math.round(REC.pull * (target[k] - t.dev.prev[k]))]));
    a.total = RATING_KEYS.reduce((n, k) => n + a.delta[k], 0);
    const oldStart = t.dev.start;
    const start = Object.fromEntries(RATING_KEYS.map(k => [k, clamp(t.dev.prev[k] + a.delta[k], 40, 99)]));
    // Keep the commissioner's placements on top of the new starting point.
    for (const k of RATING_KEYS) t[k] = clamp(start[k] + (t[k] - oldStart[k]), 40, 99);
    t.dev.start = start;
    t.dev.recruit = { delta: a.delta, target: Object.fromEntries(RATING_KEYS.map(k => [k, Math.round(target[k])])), total: a.total, newClass: Math.round(a.newClass * 10) / 10, graduating: Math.round(a.graduating * 10) / 10, lost: a.lost.length, gained: a.gained.length, cls: plan.classes[t.school] };
    t.base = { off: t.off, pit: t.pit, def: t.def };
  }
  d.plan = { classes: plan.classes, entries: plan.entries, units: Object.fromEntries(Object.entries(applied).map(([s, a]) => [s, a.units])) };
  return d.plan;
}

// ---------- the coaching search ----------
// How attractive a head coaching job is, 0-100: mostly the program's
// prestige, then its conference (the members' average prestige) and the
// talent on hand. A coach only leaves for a job at least STEP_UP better.
export const STEP_UP = 8;
export function jobAppeal(teams, prog) {
  const conf = {};
  for (const t of Object.values(teams)) if (t.conference !== INDEPENDENT) (conf[t.conference] ||= []).push(prog[t.school] ?? 50);
  const avg = l => l.reduce((a, b) => a + b, 0) / l.length;
  return Object.fromEntries(Object.values(teams).map(t => {
    const g = t.dev?.prev || t, talent = clamp(50 + (0.4 * g.off + 0.4 * g.pit + 0.2 * g.def - 70) * 2.5, 0, 100);
    const p = prog[t.school] ?? 50, c = conf[t.conference] ? avg(conf[t.conference]) : p;
    return [t.school, Math.round(0.5 * p + 0.3 * c + 0.2 * talent)];
  }));
}
// When a job opens, a shortlist of about six: the best coaches without a
// job, head coaches at smaller programs who have been winning, and unnamed
// candidates (a top program's assistant, a small-school winner) who get a
// name when hired. Fixed for a given school and offseason.
export function coachShortlist(league, school) {
  const d = league.draft, year = d?.year ?? 0, T = d?.teams || {};
  const res = coachResumes(league), prog = programPrestiges(league, T);
  const r = rng(hashStr(`search|${year}|${school}`));
  const myP = prog[school] ?? 50;
  const busy = new Set(Object.values(T).map(t => t.coachId).filter(Boolean));
  const out = [];
  // Sitting head coaches for whom this job is a clear step up (a better job
  // by program, conference and roster), who coached their team last season.
  // They come first: a search committee calls winning head coaches.
  const appeal = jobAppeal(T, prog), mine = appeal[school] ?? 50;
  const climbers = Object.values(T).filter(t => t.school !== school && t.coachId && !(t.dev?.coach0 && t.dev.coach0 !== t.coachId) && res[t.coachId]?.seasons >= 2 && (appeal[t.school] ?? 50) <= mine - STEP_UP)
    .map(t => ({ t, p: prestigeOf(league, res, t.coachId) })).filter(x => x.p >= 50).sort((a, b) => b.p - a.p);
  for (const { t, p } of climbers.slice(0, 3)) out.push({ kind: 'head', id: t.coachId, label: coachName(league, t.coachId), note: `Head coach at ${t.school} · ${res[t.coachId].w}-${res[t.coachId].l} · step up: job ${appeal[t.school]} → ${mine}`, prestige: p, at: t.school });
  // Available coaches (fired or between jobs), only the credible ones, and
  // fewer when there are head coaches to call.
  const free = Object.values(league.coaches || {}).filter(c => !busy.has(c.id) && res[c.id]?.seasons).map(c => ({ c, p: prestigeOf(league, res, c.id) })).filter(x => x.p >= 45).sort((a, b) => b.p - a.p);
  for (const { c, p } of free.slice(0, out.length >= 2 ? 1 : 2)) out.push({ kind: 'available', id: c.id, label: c.name, note: `Available · ${res[c.id].w}-${res[c.id].l} career`, prestige: p });
  // Unnamed: assistants from the best programs, and a small-school winner.
  const powers = Object.keys(T).filter(s => s !== school).sort((a, b) => (prog[b] ?? 50) - (prog[a] ?? 50)).slice(0, 8);
  const pick = () => powers.splice(Math.floor(r() * powers.length), 1)[0];
  const roles = ['assistant', 'pitching coach', 'hitting coach', 'associate head coach'];
  while (out.length < 5 && powers.length) {
    const from = pick(), role = roles[Math.floor(r() * roles.length)];
    const seed = clamp(Math.round(45 + ((prog[from] ?? 50) - 50) * 0.3 + (role === 'associate head coach' ? 3 : 0) + normal(r) * 3), 38, 64);
    out.push({ kind: 'unnamed', key: `${from}|${role}`, label: `${from} ${role}`, note: `Pedigree: ${prog[from] ?? 50} prestige program`, prestige: seed, from, role });
  }
  const small = ['a Division II', 'a junior college', 'an NAIA'][Math.floor(r() * 3)];
  out.push({ kind: 'unnamed', key: `small|${year}`, label: `Coach of the year at ${small} program`, note: 'A proven winner at a lower level. Higher risk.', prestige: clamp(Math.round(48 + normal(r) * 5), 38, 62), role: 'small-school head coach' });
  // Best candidates first.
  return out.slice(0, 6).sort((a, b) => b.prestige - a.prestige);
}
// Hire an unnamed shortlist candidate: he becomes a coach in the dynasty with
// his pedigree as a starting prestige.
export function hireUnnamed(league, school, cand, name) {
  const id = newCoach(league, name);
  league.coaches[id].seed = cand.prestige;
  league.coaches[id].from = cand.label;
  hireCoach(league.draft.teams, school, id);
  return id;
}

// Spread a team's points one at a time across the three ratings.
export function spreadPoints(t, r) {
  const d = t.dev, total = devTotal(t);
  for (const k of RATING_KEYS) t[k] = d.start[k];
  for (let i = 0; i < Math.abs(total); i++) {
    const k = RATING_KEYS[Math.floor(r() * 3)];
    t[k] = clamp(t[k] + Math.sign(total), 40, 99);
  }
  t.base = { off: t.off, pit: t.pit, def: t.def };
}
// Points the commissioner still has to place (negative = over budget).
// Put a team's ratings back where they started the offseason.
export function clearPoints(t) {
  if (!t.dev) return;
  for (const k of RATING_KEYS) t[k] = t.dev.start[k];
  t.base = { off: t.off, pit: t.pit, def: t.def };
}
// Place only the points still unplaced, keeping the commissioner's changes.
export function placeRemaining(t, r) {
  let left = pointsLeft(t), guard = 0;
  while (left !== 0 && guard++ < 200) {
    const k = RATING_KEYS[Math.floor(r() * 3)];
    const v = clamp(t[k] + Math.sign(left), 40, 99);
    if (v !== t[k]) { t[k] = v; left -= Math.sign(left); }
  }
  t.base = { off: t.off, pit: t.pit, def: t.def };
}
export function pointsLeft(t) {
  if (!t.dev) return 0;
  return devTotal(t) - RATING_KEYS.reduce((n, k) => n + (t[k] - t.dev.start[k]), 0);
}
// Points start unplaced (the commissioner places them in the offseason);
// `spread: true` places them at random, for seasons started without one.
export function developTeams(teams, year, level = 'normal', season = null, { spread = false, league = null } = {}) {
  const r = rng(hashStr(`dev-${year}`));
  const out = JSON.parse(JSON.stringify(teams));
  const list = Object.values(out), avgO = list.reduce((n, t) => n + 0.4 * t.off + 0.4 * t.pit + 0.2 * t.def, 0) / (list.length || 1);
  for (const t of list) {
    t.dev = { pts: devPoints(t, season, r, level, avgO), start: { off: t.off, pit: t.pit, def: t.def }, prev: { off: t.off, pit: t.pit, def: t.def }, coach0: t.coachId || null };
  }
  if (league && level !== 'none') syncCoachBonus(league, out);
  if (spread) for (const t of list) spreadPoints(t, r);
  return out;
}
// The recruiting plan for a season started without an offseason page.
function quickRecruiting(league, teams, year) {
  const saved = league.draft;
  league.draft = { year, teams, removed: {}, moves: [] };
  syncRecruiting(league);
  for (const t of Object.values(teams)) if (t.dev) spreadPoints(t, rng(hashStr(`spread|${year}|${t.school}`)));
  const plan = league.draft.plan;
  league.draft = saved;
  return plan;
}

// ---------- offseason ----------
// Once the champion is crowned, next season's teams live in a draft the
// commissioner can change: move teams between conferences, add or remove
// teams, change coaches and ratings. Starting the season builds the schedule.

export function beginOffseason(league) {
  const prev = currentSeason(league);
  if (prev.phase !== 'complete') throw new Error('Finish the season first.');
  if (!league.draft || league.draft.year !== prev.year + 1) {
    const year = prev.year + 1;
    if (isRealYear(year)) {
      // Next season is a real one: its real teams, conferences and ratings
      // (no development or recruiting).
      const teams = realTeams(year, prev.teams);
      attachCoaches(league, teams);
      ensureRealConferences(league, teams);
      league.draft = { year, teams, removed: {}, moves: [], real: true };
    } else {
      league.draft = { year, teams: developTeams(prev.teams, year, prev.settings.development, prev, { league }), removed: {}, moves: [] };
      syncRecruiting(league);
    }
  }
  return league.draft;
}

export function draftRemoveTeam(league, school) {
  const d = league.draft;
  d.removed[school] = d.teams[school];
  delete d.teams[school];
}

export function draftRestoreTeam(league, school) {
  const d = league.draft;
  if (!d.removed[school]) return;
  if (!league.conferences[d.removed[school].conference] || league.conferences[d.removed[school].conference].retired) {
    d.removed[school].conference = Object.keys(league.conferences).find(c => !league.conferences[c].retired);
  }
  d.teams[school] = d.removed[school];
  delete d.removed[school];
}

// Problems that would make next season's schedule lopsided.
export function draftWarnings(league) {
  const out = [];
  const count = {};
  for (const t of Object.values(league.draft.teams)) count[t.conference] = (count[t.conference] || 0) + 1;
  const real = isRealYear(league.draft.year);
  if (real) {
    const listed = new Set(REAL[league.draft.year].teams.map(r => r[0]));
    const extra = Object.keys(league.draft.teams).filter(t => !listed.has(t)).sort();
    if (extra.length) out.push(`${league.draft.year} uses the real schedule, so ${extra.join(', ')} ${extra.length === 1 ? 'has' : 'have'} no regular-season games.`);
  }
  for (const [c, n] of Object.entries(count)) {
    if (n === 1) out.push(`${c} has only one team, so it has no conference games. It still gets an automatic bid.`);
    if (real) continue;
    const R = currentSeason(league).settings.regWeeks ?? DEFAULT_REG_WEEKS;
    const rounds = n % 2 ? n : n - 1, fits = confWeeksFor(R, rounds);
    if (rounds > fits) out.push(`${c} has ${n} teams. Conference play is capped at ${fits} weeks, so each team plays ${(() => { const names = Array.from({ length: n }, (_, i) => `t${i}`); return confSeriesCounts(confRounds(names, fits, rng(n)), names).t0; })()} of its ${n - 1} conference opponents (which ones changes every season). Every member plays the same number of conference series.`);
  }
  if (Object.keys(league.draft.teams).length < 16) out.push('The NCAA field needs at least 16 teams.');
  const open = Object.values(league.draft.teams).filter(t => !t.coachId).map(t => t.school).sort();
  if (open.length) out.push(`No head coach yet: ${open.join(', ')}.`);
  return out;
}

export function startNextSeason(league) {
  const prev = currentSeason(league);
  const year = prev.year + 1;
  const real = isRealYear(year);
  let teams, plan = null;
  if (real) {
    teams = league.draft?.year === year ? league.draft.teams : realTeams(year, prev.teams);
    attachCoaches(league, teams); syncRealConferences(league, teams);
    // Recruiting classes that match each team's real ratings, so recruiting
    // picks up from the real level once the generated seasons begin.
    for (const t of Object.values(teams)) t.units = legacyUnits(t, prev.year);
  } else if (league.draft?.year === year) { plan = syncRecruiting(league); teams = league.draft.teams; }
  else { teams = developTeams(prev.teams, year, prev.settings.development, prev, { league }); plan = quickRecruiting(league, teams, year); }
  if (Object.keys(teams).length < 16) throw new Error('The NCAA field needs at least 16 teams.');
  const moves = league.draft?.moves || [];
  const portal = (plan?.entries || []).filter(e => e.to).map(({ id, from, to, pos, share, stars, until }) => ({ id, from, to, pos, share, stars, until }));
  const classes = plan ? Object.fromEntries(Object.entries(plan.classes).map(([s, c]) => [s, { stars: c.stars, rank: c.rank, value: c.value }])) : null;
  delete league.draft;
  for (const t of Object.values(teams)) {
    delete t.dev;
    // The units each team carries into the season (new teams start with
    // classes that match their talent).
    t.units = plan?.units?.[t.school] || t.units || legacyUnits(t, prev.year);
  }
  const season = newSeason(year, teams, prev.settings, prev);
  season.coachMoves = moves;
  if (plan) season.recruiting = { classes, portal };
  season.carryPoll = prev.polls.final || null;
  season.polls[0] = generatePoll(season, 0);
  league.seasons[year] = season;
  league.currentYear = year;
  return season;
}

export function seasonWeeks(season) {
  const weeks = [...new Set(season.games.map(g => g.week))].sort((a, b) => a - b);
  return weeks;
}

// Name of a week in `season`: regular-season weeks are "Week n"; the weeks
// after are named for their stage.
export function weekName(w, season) {
  if (season) {
    const W = postWeeks(season);
    const names = { [W.conf]: 'Conf. Tournaments', [W.regional]: 'Regionals', [W.mcws]: 'WCWS' };
    if (W.super) names[W.super] = 'Super Regionals';
    if (W.finals) names[W.finals] = 'Championship Finals';
    if (names[w]) return names[w];
  }
  return `Week ${w}`;
}
export const isRegularWeek = (w, season) => w <= regWeeksOf(season);

// Bring an older save up to date: no pitching staffs (v2), coaches as
// people and preseason ratings for in-season movement (v3), season length,
// midweek format and NCAA tournament format as settings (v4).
// Every league has an Independent "conference" for teams without one.
export function ensureIndependent(league) {
  league.conferences ||= {};
  league.conferences[INDEPENDENT] ||= { abbr: 'Ind.', color: '#5f6b7a' };
  delete league.conferences[INDEPENDENT].retired;
}

export function migrateLeague(league) {
  ensureIndependent(league);
  sortConferences(league);
  // Home fields for teams saved before they existed.
  for (const teams of [...Object.values(league.seasons || {}).map(se => se.teams), ...(league.draft ? [league.draft.teams] : [])]) for (const t of Object.values(teams || {})) fillSite(t);
  // Regionals and super regionals are named after the host's city.
  for (const se of Object.values(league.seasons || {})) citySiteNames(se);
  // Conference logos, once, for leagues saved before they shipped (a logo
  // removed later in Settings stays removed).
  if (!league.confLogos) {
    for (const [c, info] of Object.entries(league.conferences || {})) if (!info.logo && CONFERENCES[c]?.logo) info.logo = CONFERENCES[c].logo;
    league.confLogos = true;
  }
  const v = league.schema || 1;
  if (v >= SCHEMA_VERSION) return league;
  if (v < 4) {
    for (const se of Object.values(league.seasons)) {
      // Seasons already scheduled keep their length; new schedules use the settings.
      se.regWeeks ??= Math.max(1, ...se.games.filter(g => g.type === 'regular').map(g => g.week)) || 14;
      se.settings.regWeeks ??= DEFAULT_REG_WEEKS;
      se.settings.midweek ??= 'mixed';
      se.settings.ncaa ??= { ...DEFAULT_NCAA };
      if (se.post?.regionals && !se.post.cfg) se.post.cfg = { ...DEFAULT_NCAA };
      (se.post?.regionals || []).forEach((ev, i) => { ev.path ??= i; });
    }
  }
  const allTeams = () => [...Object.keys(league.seasons).map(Number).sort((a, b) => a - b).map(y => league.seasons[y].teams), ...(league.draft ? [league.draft.teams] : [])];
  for (const se of Object.values(league.seasons)) {
    for (const g of se.games) { for (const k of ['pitching', 'wp', 'lp', 'sv', 'homeStarter', 'awayStarter', 'homeSlot', 'awaySlot']) delete g[k]; }
    se.settings.form ??= 'normal';
    se.settings.confFormat ??= {};
  }
  if (v < 3) {
    league.coaches ||= {};
    league.nextCoachId ||= 1;
    const ids = new Map(); // "school|name" -> id, so a coach stays one person across seasons
    for (const teams of allTeams()) {
      for (const t of Object.values(teams)) {
        delete t.staff;
        const name = (t.coach ?? COACHES[t.school] ?? '').trim();
        if (name && !t.coachId) {
          const k = `${t.school}|${name}`;
          if (!ids.has(k)) ids.set(k, newCoach(league, name));
          t.coachId = ids.get(k);
        }
        t.coachId ??= null;
        delete t.coach;
        ensureBase(t);
      }
    }
  }
  league.schema = SCHEMA_VERSION;
  return league;
}
