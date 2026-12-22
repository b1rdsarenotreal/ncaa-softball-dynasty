"""Builds js/real/<year>.js, one file per real season, from PEAR Data API
downloads (https://api.pearatings.com, softball/d1):

    python3 tools/build_real_seasons.py <raw dir> [years...]

<raw dir> holds, for each season, the API's responses saved as
teams-<year>.json, schedule-<year>.json and team-stats-<year>.json. The API
key is only needed to download them, never by the app.

Each season file has:
  - the teams that played Division I softball that year and their conference;
  - OFF / PIT / DEF ratings (40-99) worked out from that season's real games:
    an opponent-adjusted runs model (runs scored = average + home edge +
    team's offense - opponent's run prevention), scaled so a rating gap gives
    about the same win chance it did in real games that year. Run prevention
    is split into PIT and DEF using the team's fielding percentage;
  - the real regular-season schedule (games against non-Division I teams and
    all postseason games left out), in the app's weeks: week 1 starts on the
    Thursday of opening weekend, each week runs Thursday to Wednesday;
  - each conference's real tournament: how many teams it took, single or
    double elimination, and the host school (none = no tournament that year).
"""
import collections, datetime as dt, json, math, os, sys
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from venues import Venues, events  # noqa: E402
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# One name per conference across the years (renames keep their history).
CONF_NAMES = {
    'The Summit League': 'Summit League', 'American': 'American Athletic', 'NEC': 'Northeast',
    'Colonial Athletic': 'Coastal Athletic',
}
# Teams missing from a season's stats table: their conference that season.
MISSING_CONF = {('Belmont', 2021): 'Ohio Valley', ('Hampton', 2021): 'Big South'}
DAYS = ['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed']
# Order within a Thursday-Wednesday week (Mon-Wed come after the weekend).
ORDER = {'Thu': 3, 'Fri': 4, 'Sat': 5, 'Sun': 6, 'Mon': 7, 'Tue': 8, 'Wed': 9}
OVR_CENTER = 64.0           # the median team's overall rating
MIN_GAMES = 12              # teams with fewer regular-season games sit the season out
APP_LOGIT = 0.126           # win-probability slope per OVR point (js/sim.js)


def load(raw, name, year):
    with open(os.path.join(raw, f'{name}-{year}.json'), encoding='utf-8') as f:
        return json.load(f)


def team_table():
    info = {}
    with open(os.path.join(ROOT, 'data', 'teams.txt'), encoding='utf-8') as f:
        for line in f:
            if line.strip():
                k, school, *_ = line.rstrip('\n').split('|')
                info[k] = school
    return info


def fit_ratings(games, teams):
    """Opponent-adjusted offense and run prevention, in runs per game."""
    idx = {t: i for i, t in enumerate(teams)}
    n = len(teams)
    rows, y = [], []
    for g in games:
        h, a = idx[g['home_team']], idx[g['away_team']]
        home = 0 if g['neutral'] else 1
        # Home team's runs, then away team's runs.
        rows.append((h, a, home)); y.append(g['home_score'])
        rows.append((a, h, -home)); y.append(g['away_score'])
    m = len(rows)
    X = np.zeros((m, 2 * n + 2))
    for r, (off, dfn, home) in enumerate(rows):
        X[r, 0] = 1; X[r, 1] = home * 0.5; X[r, 2 + off] = 1; X[r, 2 + n + dfn] = -1
    y = np.array(y, float)
    lam = 3.0  # shrink teams with few games toward average
    P = np.eye(2 * n + 2) * lam; P[0, 0] = P[1, 1] = 0
    beta = np.linalg.solve(X.T @ X + P, X.T @ y)
    o, d = beta[2:2 + n], beta[2 + n:]
    return o - o.mean(), d - d.mean(), beta[1]


def win_slope(games, s, idx):
    """Logistic slope of real results on the strength gap (simple Newton fit)."""
    x = np.array([s[idx[g['home_team']]] - s[idx[g['away_team']]] for g in games])
    hm = np.array([0.0 if g['neutral'] else 1.0 for g in games])
    w = np.array([1.0 if g['home_score'] > g['away_score'] else 0.0 for g in games])
    b = np.array([0.5, 0.1])
    A = np.stack([x, hm], 1)
    for _ in range(30):
        p = 1 / (1 + np.exp(-(A @ b)))
        grad = A.T @ (w - p)
        H = -(A * (p * (1 - p))[:, None]).T @ A
        b = b - np.linalg.solve(H, grad)
    return b[0]


# NCAA selection day each season; everything after it is NCAA postseason.
SELECTION_SUNDAY = {2021: '2021-05-16', 2022: '2022-05-15', 2023: '2023-05-14', 2024: '2024-05-12', 2025: '2025-05-11', 2026: '2026-05-10'}


def detect_tourneys(games, conf_of, year):
    """Real conference tournaments: in the ten days before selection, games
    between conference rivals that are flagged non-conference, are at a
    neutral site, or have three or more teams at one park. Returns
    ({conf: info}, set of game ids)."""
    sel = dt.date.fromisoformat(SELECTION_SUNDAY[year])
    lo = (sel - dt.timedelta(days=10)).isoformat()
    late = [g for g in games if lo <= g['Date'] <= sel.isoformat() and conf_of[g['home_team']] == conf_of[g['away_team']]]
    # Seasons with the conference-game flag: tournament games are the ones
    # between rivals flagged non-conference. 2025 has no flag: neutral
    # sites, or three or more teams at one park in the final six days.
    flagged = any('is_conference_game' in g for g in games)
    lo6 = (sel - dt.timedelta(days=6)).isoformat()
    site_teams = collections.defaultdict(set)
    for g in late:
        if g['Date'] >= lo6:
            site_teams[(conf_of[g['home_team']], g.get('venue_id') or g.get('city') or '')] |= {g['home_team'], g['away_team']}
    picked = collections.defaultdict(list)
    for g in late:
        c = conf_of[g['home_team']]
        if flagged:
            is_t = not g.get('is_conference_game')
        else:
            is_t = g['neutral'] or (g['Date'] >= lo6 and len(site_teams[(c, g.get('venue_id') or g.get('city') or '')]) >= 3)
        if is_t:
            picked[c].append(g)
    res, ids = {}, set()
    for c, gs in picked.items():
        teams = {t for g in gs for t in (g['home_team'], g['away_team'])}
        if len(teams) < 3:
            continue  # a stray neutral-site pair, not a tournament
        ids |= {g['game_id'] for g in gs}
        home = collections.Counter(g['home_team'] for g in gs if not g['neutral'])
        neutral = sum(1 for g in gs if g['neutral'])
        host = home.most_common(1)[0][0] if home and home.most_common(1)[0][1] * 2 >= len(gs) - neutral and neutral < len(gs) / 2 else None
        res[c] = {'size': len(teams), 'kind': 'double' if len(gs) > len(teams) else 'single', 'host': host}
    return res, ids


def site_table(names):
    """Home fields from data/sites.txt: {pear name: place} and {(place, stadium)}."""
    rows = [l.rstrip('\n').split('|') for l in open(os.path.join(ROOT, 'data', 'sites.txt'), encoding='utf-8') if l.strip()]
    by_school = {r[0]: r for r in rows}
    home = {pear: by_school[app][2] for pear, app in names.items() if app in by_school}
    return home, {(r[2], r[1]) for r in rows if r[1]}


def build(raw, year, names, V=None, home_city=None):
    sched = load(raw, 'schedule', year)['games']
    stats = {x['Team']: x for x in load(raw, 'team-stats', year)['teams']}
    listed = set(load(raw, 'teams', year)['teams'])
    conf_of = {}
    for t in listed:
        c = stats.get(t, {}).get('Conference') or MISSING_CONF.get((t, year))
        if not c:  # nearest season that has the team's stats
            for dy in (1, -1, 2, -2, 3, -3, 4, -4, 5, -5):
                try:
                    s2 = {x['Team']: x for x in load(raw, 'team-stats', year + dy)['teams']}
                except FileNotFoundError:
                    continue
                if t in s2: c = s2[t]['Conference']; break
        conf_of[t] = CONF_NAMES.get(c, c)
    d1 = [g for g in sched if g['home_team'] in listed and g['away_team'] in listed and g['home_score'] is not None]
    teams = sorted(listed)
    o, d, home_edge = fit_ratings(d1, teams)
    idx = {t: i for i, t in enumerate(teams)}
    s = o + d
    slope = win_slope(d1, s, idx)
    k = slope / APP_LOGIT  # OVR points per run of strength

    # Weeks: Thursday to Wednesday, week 1 is opening weekend.
    first = dt.date.fromisoformat(min(g['Date'] for g in d1))
    start = first - dt.timedelta(days=(first.weekday() - 3) % 7)
    week_of = lambda g: (dt.date.fromisoformat(g['Date']) - start).days // 7 + 1
    tourneys, tids = detect_tourneys(d1, conf_of, year)
    # Regular season: everything up to selection day except the tournaments.
    reg = [g for g in d1 if g['game_id'] not in tids and g['Date'] < SELECTION_SUNDAY[year]]
    # Teams that barely played (the 2021 Ivy League) sit the season out.
    n_games = collections.Counter(t for g in reg for t in (g['home_team'], g['away_team']))
    out_teams = {t for t in teams if n_games[t] < MIN_GAMES}
    reg = [g for g in reg if g['home_team'] not in out_teams and g['away_team'] not in out_teams]
    reg_weeks = max(week_of(g) for g in reg)

    # Fielding: z-score of fielding percentage (teams without stats: average).
    pct = {t: stats[t]['PCT'] for t in teams if t in stats and stats[t].get('PCT')}
    mu = np.mean(list(pct.values())); sd = np.std(list(pct.values())) or 1
    # Overall rating = base + k x strength, with the median team at OVR_CENTER.
    base = OVR_CENTER - float(np.median([k * s[idx[t]] for t in teams]))
    rows = []
    for t in teams:
        if t in out_teams:
            continue
        i = idx[t]
        if t not in names:
            raise SystemExit(f'{year}: {t!r} is not in data/teams.txt')
        # Overall rating from total strength; OFF and PIT lean toward the side
        # (hitting or run prevention) that carried the team; DEF follows its
        # fielding percentage. OVR = 40% OFF + 40% PIT + 20% DEF is kept.
        a, b = k * o[i], k * d[i]
        ovr = base + a + b
        dz = (pct[t] - mu) / sd if t in pct else 0.0
        ddef = max(-8, min(8, 3.0 * dz))
        lean = max(-12, min(12, a - b))
        off, pit, dfn = (max(40, min(99, round(x))) for x in (ovr + lean, ovr - lean - 0.5 * ddef, ovr + ddef))
        rows.append([names[t], conf_of[t], off, pit, dfn])
    rows.sort(key=lambda r: (r[1], r[0]))
    pos = {r[0]: j for j, r in enumerate(rows)}

    # Games, packed: week, day, home, away, flags (1 neutral, 2 conference),
    # then for neutral-site games the venue (index into venues) and for
    # early-season events the event (index into events).
    flag_conf = any('is_conference_game' in g for g in sched)
    packed, series = [], {}
    ev_of = events(reg, week_of, V, home_city or {}, lambda t: names[t]) if V else {}
    venues, vidx, evs, eidx = [], {}, [], {}
    for g in sorted(reg, key=lambda g: (g['Date'], g['game_id'])):
        dd = dt.date.fromisoformat(g['Date'])
        day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][dd.weekday()]
        same = conf_of[g['home_team']] == conf_of[g['away_team']]
        if 'is_conference_game' in g:
            conf = bool(g['is_conference_game']) and same
        else:  # 2025 has no flag: conference rivals at a school's field
            conf = same and not g['neutral']
        v = e = ''
        if g['neutral'] and V:
            pv = V.of(g)
            if pv and pv[0]:
                if pv not in vidx: vidx[pv] = len(venues); venues.append(list(pv))
                v = vidx[pv]
        if g['game_id'] in ev_of:
            ek, name = ev_of[g['game_id']]
            if ek not in eidx: eidx[ek] = len(evs); evs.append(name)
            e = eidx[ek]
        packed.append([week_of(g), day, pos[names[g['home_team']]], pos[names[g['away_team']]], (1 if g['neutral'] else 0) | (2 if conf else 0), v, e])
    tourneys = {c: v for c, v in tourneys.items() if any(conf_of[t] == c and t not in out_teams for t in teams)}
    tour = {CONF_NAMES.get(c, c): {'size': v['size'], 'kind': v['kind'], 'host': names.get(v['host']) if v['host'] else None} for c, v in tourneys.items()}
    confs = sorted({r[1] for r in rows})
    info = {
        'year': year, 'regWeeks': reg_weeks, 'opening': start.isoformat(),
        'teams': rows, 'games': packed, 'venues': venues, 'events': evs,
        'tourneys': {c: tour.get(c, {'size': 0}) for c in confs},
        'sitOut': sorted(names[t] for t in out_teams),
        'fit': {'homeEdgeRuns': round(float(home_edge), 3), 'winSlope': round(float(slope), 4), 'ovrPerRun': round(float(k), 3), 'games': len(d1), 'regularGames': len(reg)},
    }
    return info


def write_js(info):
    os.makedirs(os.path.join(ROOT, 'js', 'real'), exist_ok=True)
    p = os.path.join(ROOT, 'js', 'real', f"{info['year']}.js")
    teams = ',\n'.join('  ' + json.dumps(r, ensure_ascii=False) for r in info['teams'])
    games = ''.join((f"{w},{d},{h},{a},{f},{v},{e}" if v != '' or e != '' else f"{w},{d},{h},{a},{f}") + ';' for w, d, h, a, f, v, e in info['games'])
    with open(p, 'w', encoding='utf-8') as f:
        f.write(f"// The real {info['year']} season, built by tools/build_real_seasons.py from\n"
                "// the PEAR Data API (pearatings.com). Teams: [school, conference, OFF, PIT,\n"
                "// DEF]. Games: week,day,home,away,flags[,venue,event]; (team = index into\n"
                "// teams; flags: 1 neutral site, 2 conference game; venue = index into\n"
                "// venues [park, city] for a neutral-site game; event = index into events,\n"
                "// an early-season tournament: a week's neutral-site games in one city).\n")
        f.write(f"export default {{\n  year: {info['year']}, regWeeks: {info['regWeeks']}, opening: {json.dumps(info['opening'])},\n")
        f.write(f"  fit: {json.dumps(info['fit'])},\n")
        f.write(f"  sitOut: {json.dumps(info['sitOut'], ensure_ascii=False)},\n")
        f.write(f"  tourneys: {json.dumps(info['tourneys'], ensure_ascii=False)},\n")
        f.write(f"  venues: {json.dumps(info['venues'], ensure_ascii=False)},\n")
        f.write(f"  events: {json.dumps(info['events'], ensure_ascii=False)},\n")
        f.write(f"  teams: [\n{teams},\n  ],\n  games: {json.dumps(games)},\n}};\n")
    return p


if __name__ == '__main__':
    raw = sys.argv[1]
    years = [int(y) for y in sys.argv[2:]] or list(range(2021, 2027))
    names = team_table()
    home_city, sites = site_table(names)
    V = Venues([load(raw, 'schedule', y)['games'] for y in range(2021, 2027) if os.path.exists(os.path.join(raw, f'schedule-{y}.json'))], sites)
    for y in years:
        info = build(raw, y, names, V, home_city)
        p = write_js(info)
        ovr = sorted(0.4 * r[2] + 0.4 * r[3] + 0.2 * r[4] for r in info['teams'])
        print(y, os.path.relpath(p, ROOT), len(info['teams']), 'teams', info['fit'], 'regWeeks', info['regWeeks'],
              f"OVR {ovr[0]:.1f}..{ovr[-1]:.1f}", 'tourneys', sum(1 for v in info['tourneys'].values() if v['size']), '/', len(info['tourneys']))
