// The real seasons, 2021 through 2026 (js/real/<year>.js, built from the
// PEAR Data API by tools/build_real_seasons.py). In those years a season's
// teams, conferences, regular-season schedule and conference tournament
// formats are the real ones, and each team's starting OFF / PIT / DEF comes
// from how it really played that year. Results are still simulated or
// entered by the commissioner. After the last real season, the app builds
// its own schedules and ratings develop as usual.

import { TEAM_INFO, COACHES, CONFERENCES, makeTeam } from './data.js?v=20261222114245';
import { blankGame } from './schedule.js?v=20261222114245';
import S2021 from './real/2021.js';
import S2022 from './real/2022.js';
import S2023 from './real/2023.js';
import S2024 from './real/2024.js';
import S2025 from './real/2025.js';
import S2026 from './real/2026.js';
import POLLS from './real/polls.js';

export const REAL = { 2021: S2021, 2022: S2022, 2023: S2023, 2024: S2024, 2025: S2025, 2026: S2026 };
export const REAL_YEARS = Object.keys(REAL).map(Number).sort((a, b) => a - b);
export const isRealYear = y => !!REAL[y];

// Order within a real week (Thursday to Wednesday; midweek after the weekend).
const ORDER = { Thu: 3, Fri: 4, Sat: 5, Sun: 6, Mon: 7, Tue: 8, Wed: 9 };
const DAY_OFFSET = { Thu: 0, Fri: 1, Sat: 2, Sun: 3, Mon: 4, Tue: 5, Wed: 6 };

// The teams of real season `year`. A school that was in `prev` (last
// season's teams) keeps its coach, colors, logo and other edits; its
// conference and ratings come from the real season. New schools get their
// coach's name in `coach` (newLeague / attachCoaches turn it into a person).
export function realTeams(year, prev = {}) {
  const R = REAL[year];
  const out = {};
  for (const [school, conference, off, pit, def] of R.teams) {
    const old = prev[school];
    if (old) {
      const t = JSON.parse(JSON.stringify(old));
      Object.assign(t, { conference, off, pit, def, base: { off, pit, def } });
      delete t.dev;
      out[school] = t;
    } else {
      const [abbr, mascot, color, altColor] = TEAM_INFO[school] || [];
      out[school] = makeTeam({ school, conference, abbr, mascot, color, altColor, off, pit, def, coach: COACHES[school] || '' });
    }
  }
  return out;
}

// Real conferences missing from the league (a conference that appears in a
// later season, such as one created by realignment).
export function ensureRealConferences(league, teams) {
  for (const t of Object.values(teams)) {
    const c = t.conference;
    if (!league.conferences[c]) league.conferences[c] = { ...(CONFERENCES[c] || { abbr: c.split(/\s+/).map(w => w[0]).join('').slice(0, 4).toUpperCase(), color: '#555555' }) };
    else delete league.conferences[c].retired;
  }
}

// The real regular-season schedule for a season, as app games. Games with a
// team that isn't in the season (removed in the offseason) are left out.
// Conference games are the real ones between teams still in the same
// conference. Back-to-back games between the same two teams at the same
// home field in one week form a series.
export function realSchedule(season) {
  const R = REAL[season.year];
  const names = R.teams.map(r => r[0]);
  const teams = season.teams;
  const games = [];
  const pairs = new Map(); // "week|home|away" -> games
  for (const rec of R.games.split(';')) {
    if (!rec) continue;
    const [w, day, hi, ai, f, vi, ei] = rec.split(',');
    const home = names[+hi], away = names[+ai];
    if (!teams[home] || !teams[away]) continue;
    const week = +w, flags = +f;
    const g = blankGame(season, {
      week, day, order: ORDER[day], home, away, neutral: !!(flags & 1),
      confGame: !!(flags & 2) && teams[home].conference === teams[away].conference,
    });
    // Where a neutral-site game was played, and the early-season event it
    // belonged to (a week's neutral-site games in one city).
    const v = vi !== undefined && vi !== '' ? R.venues?.[+vi] : null;
    if (v) g.venue = { stadium: v[0], city: v[1] };
    if (ei !== undefined && ei !== '' && R.events?.[+ei]) { g.tourney = `${season.year}-e${ei}`; g.label = R.events[+ei]; }
    games.push(g);
    const k = `${week}|${home}|${away}`;
    if (!pairs.has(k)) pairs.set(k, []);
    pairs.get(k).push(g);
  }
  let n = 1;
  for (const list of pairs.values()) {
    if (list.length < 2) continue;
    const sid = `${season.year}-r${n++}`;
    for (const g of list) g.series = sid;
    // Two games on one day are a doubleheader: Game 1, then Game 2.
    const byDay = {};
    for (const g of list) (byDay[g.day] ||= []).push(g);
    for (const same of Object.values(byDay)) {
      if (same.length < 2) continue;
      same.forEach((g, i) => { g.dh = i + 1; g.order = ORDER[g.day] + i / same.length; });
    }
  }
  return games;
}

// Real season settings: its length, and each conference's tournament (size,
// format and host; size 0 = no tournament, the regular-season champion takes
// the automatic bid).
export function applyRealSettings(season) {
  const R = REAL[season.year];
  season.regWeeks = R.regWeeks;
  season.opening = R.opening;
  season.real = true;
  season.settings.confTourney ||= {};
  season.settings.confFormat ||= {};
  season.confHosts ||= {};
  for (const [conf, t] of Object.entries(R.tourneys)) {
    season.settings.confTourney[conf] = t.size || 0;
    if (t.size) season.settings.confFormat[conf] = t.kind === 'double' ? 'double' : 'single';
    if (t.host && season.teams[t.host]?.conference === conf) season.confHosts[conf] = t.host;
  }
}

// The calendar date of a day in a real season (null otherwise), e.g. "Feb 11".
export function realDate(season, week, day) {
  if (!season?.opening || DAY_OFFSET[day] == null) return null;
  const d = new Date(`${season.opening}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + (week - 1) * 7 + DAY_OFFSET[day]);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

// The real NFCA coaches polls (js/real/polls.js) for a real season, by app
// week (0 = preseason, 'final'), or null.
export const REAL_POLLS = POLLS;
export function realPolls(year) {
  const list = POLLS[year];
  return list ? Object.fromEntries(list.map(p => [p.week, p])) : null;
}
// The real preseason poll as one of the app's polls (the dynasty's first
// season opens with it: no games have been played, so it's the same poll).
export function realPreseasonPoll(season) {
  const p = realPolls(season.year)?.[0];
  if (!p) return null;
  const ranks = p.ranks.filter(x => season.teams[x[0]]);
  return {
    week: 0, real: true, voters: 32, size: ranks.length, edited: false,
    ranks: ranks.map(([team, , pts, fp]) => ({ team, pts, fp, record: '0-0' })),
    others: p.others.filter(x => season.teams[x[0]]).map(([team, pts]) => ({ team, pts, record: '0-0' })),
  };
}
