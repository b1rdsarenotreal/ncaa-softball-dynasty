"""Neutral-site venues and early-season events for the real seasons.

PEAR lists each game's venue, city and state, typed by the scorers, so the
same park comes in many spellings ("Eddie C. Moore", "E.C. Moore Complex",
"EC Moore #9") and long names are cut at 20 letters. This cleans them, merges
the spellings of one park within a city (the most common full spelling across
all seasons wins), and groups a week's neutral-site games in one city with
three or more teams into an event. Used by build_real_seasons.py.
"""
import collections, difflib, json, os, re

AP = {'AL': 'Ala.', 'AK': 'Alaska', 'AZ': 'Ariz.', 'AR': 'Ark.', 'CA': 'Calif.', 'CO': 'Colo.', 'CT': 'Conn.', 'DE': 'Del.', 'DC': 'D.C.',
      'FL': 'Fla.', 'GA': 'Ga.', 'HI': 'Hawaii', 'ID': 'Idaho', 'IL': 'Ill.', 'IN': 'Ind.', 'IA': 'Iowa', 'KS': 'Kan.', 'KY': 'Ky.',
      'LA': 'La.', 'ME': 'Maine', 'MD': 'Md.', 'MA': 'Mass.', 'MI': 'Mich.', 'MN': 'Minn.', 'MS': 'Miss.', 'MO': 'Mo.', 'MT': 'Mont.',
      'NE': 'Neb.', 'NV': 'Nev.', 'NH': 'N.H.', 'NJ': 'N.J.', 'NM': 'N.M.', 'NY': 'N.Y.', 'NC': 'N.C.', 'ND': 'N.D.', 'OH': 'Ohio',
      'OK': 'Okla.', 'OR': 'Ore.', 'PA': 'Pa.', 'RI': 'R.I.', 'SC': 'S.C.', 'SD': 'S.D.', 'TN': 'Tenn.', 'TX': 'Texas', 'UT': 'Utah',
      'VT': 'Vt.', 'VA': 'Va.', 'WA': 'Wash.', 'WV': 'W.Va.', 'WI': 'Wis.', 'WY': 'Wyo.', 'PR': 'P.R.'}
SHORT = [(r'\bS\.?\s?Ball\b', 'Softball'), (r'\bSB\b', 'Softball'), (r'\bFld\.?$', 'Field'), (r'\bFld\b', 'Field'),
         (r'\bC(?:o)?m?p(?:l(?:e(?:x|d)?)?)?x?\.?$', 'Complex'), (r'\bCmplx\.?\b', 'Complex'), (r'\bCplx\.?\b', 'Complex'),
         (r'\bStad(?:i(?:u(?:m)?)?)?\.?$', 'Stadium'), (r'\bPk\.?$', 'Park'), (r'\bCtr\.?$', 'Center'), (r'\bFam\b', 'Family'),
         (r'\bAthl?\.?\b(?= )', 'Athletic'), (r'\bSprts\b', 'Sports'), (r'\bMem\.?\b', 'Memorial'), (r'\bUniv\.?\b', 'University')]


# Old names of a park.
ALIAS = {'Hall of Fame Stadium': 'Devon Park', 'Asa Hall of Fame Stadium': 'Devon Park', 'OGE Energy Field': 'Devon Park', 'USA Softball Hall of Fame Stadium': 'Devon Park'}


def clean_name(v):
    v = re.sub(r'[^\x20-\x7e]', '', v or '').strip()
    v = re.sub(r'\s*(#\s*\d+|\(\s*\w*\s*\d+\s*\))$', '', v)          # "#9", "(Field 2)"
    v = re.sub(r'^(Field|Diamond)\s*\d+$', '', v, flags=re.I)          # just a field number
    v = re.sub(r'\s+\d+$', '', v)                                      # "Eddie C. Moore 8"
    v = re.sub(r'([a-z])\.([A-Z])', r'\1. \2', v)                      # "EddieC.Moore"
    for a, b in SHORT: v = re.sub(a, b, v)
    v = re.sub(r'\s+', ' ', v).strip(' -,|')
    if not re.search(r'[A-Za-z]{2}', v): return ''
    if v and (v == v.lower() or (v == v.upper() and len(v) > 6)): v = v.title()
    return ALIAS.get(v, v)


# Cities the scorers typed oddly: what they mean (city, state).
CITY_FIX = {'aggieland': ('College Station', 'TX'), 'b-cs': ('College Station', 'TX'), 'bryancollege': ('College Station', 'TX'),
            'eptx': ('El Paso', 'TX'), 'george mason': ('Fairfax', 'VA'), 'jackson state': ('Jackson', 'MS'),
            'kennesaw state': ('Kennesaw', 'GA'), 'mary nutter classic': ('Cathedral City', 'CA'), 'sacaremtno state': ('Sacramento', 'CA'),
            'uiw': ('San Antonio', 'TX'), 'madiera beach': ('Madeira Beach', 'FL'), 'sataroga': ('Saratoga', 'CA'),
            'younsgville': ('Youngsville', 'LA'), 'jackson township': ('Jackson', 'NJ'), 'mānoa': ('Honolulu', 'HI'), 'manoa': ('Honolulu', 'HI')}


def place(city, state):
    """'Clearwater, Fla.' (US) or 'Puerto Vallarta, Mexico'."""
    c = re.sub(r'\s+', ' ', (city or '').strip())
    if '//' in c: c = c.split('//')[-1].strip()
    if not c: return None
    if 'vallar' in c.lower(): return 'Puerto Vallarta, Mexico'
    if c.lower() in CITY_FIX: c, state = CITY_FIX[c.lower()]
    if c == 'Cathedral City': state = 'CA'
    if c == c.lower() or c == c.upper() or re.search(r'[a-z][A-Z]', c): c = c.title()
    if state in AP: return f'{c}, {AP[state]}'
    return c


def key(name):
    k = re.sub(r'[^a-z ]', '', name.lower())
    k = ' '.join(w for w in k.split() if w not in ('complex', 'field', 'fields', 'stadium', 'park', 'softball', 'the', 'sports', 'center', 'athletic', 'at'))
    return k.replace(' ', '')


class Venues:
    """Canonical park names, city by city, from every season's schedule."""

    def __init__(self, schedules, sites=None):
        # sites: {(place, stadium)} of the schools' home fields, so a neutral
        # game at a school's park uses the park's full name.
        sites = sites or set()
        counts = collections.defaultdict(collections.Counter)
        for games in schedules:
            for g in games:
                if not g.get('neutral'): continue
                p = place(g.get('city'), g.get('state'))
                n = clean_name(g.get('venue'))
                if p and n: counts[p][n] += 1
        self.canon = {}   # (place, cleaned name) -> display name
        self.main = {}    # place -> its most used park
        for p, c in counts.items():
            clusters = []  # [key, Counter]
            for n, k in sorted(c.items(), key=lambda x: -x[1]):
                kk = key(n) or n.lower()
                for cl in clusters:
                    a, b = cl[0], kk
                    if a and b and (a.startswith(b) or b.startswith(a) or difflib.SequenceMatcher(None, a, b).ratio() >= 0.75):
                        cl[1][n] += k; break
                else:
                    clusters.append([kk, collections.Counter({n: k})])
            best_of = lambda cl: max(cl[1].most_common()[:3], key=lambda x: (x[1] >= cl[1].most_common(1)[0][1] * 0.4, len(x[0]) <= 40, len(x[0]), x[1]))[0]
            total = sum(c.values())
            big = max(clusters, key=lambda cl: sum(cl[1].values()))
            self.main[p] = best_of(big)
            for cl in clusters:
                # A name used in under a quarter of the city's games is a
                # field inside its main complex, an old name or a typo.
                best = best_of(cl) if sum(cl[1].values()) >= total * 0.25 else self.main[p]
                for n in cl[1]: self.canon[(p, n)] = best
            for (p2, n), v in list(self.canon.items()):
                if p2 != p: continue
                for sp, st in sites:
                    if sp == p and key(st) and (key(st).startswith(key(v)) or key(v).startswith(key(st)) or difflib.SequenceMatcher(None, key(st), key(v)).ratio() >= 0.75):
                        self.canon[(p2, n)] = st; break
            self.main[p] = self.canon.get((p, big[1].most_common(1)[0][0]), self.main[p])

    def of(self, g):
        """(park, place) for a neutral-site game, or None."""
        p = place(g.get('city'), g.get('state'))
        if not p: return None
        n = clean_name(g.get('venue'))
        return (self.canon.get((p, n)) if n else None) or self.main.get(p) or None, p


def events(games, week_of, venues, home_city, display):
    """A week's neutral-site games in one place with 3+ teams are an event,
    with the host's own home games that week against teams in it.
    Returns {game_id: (event key, name)}."""
    by = collections.defaultdict(list)
    for g in games:
        if g.get('neutral'):
            v = venues.of(g)
            if v: by[(week_of(g), v[1])].append(g)
    out = {}
    for (w, p), gs in sorted(by.items()):
        teams = {t for g in gs for t in (g['home_team'], g['away_team'])}
        if len(teams) < 3: continue
        # The host: a team in the event whose home city is this place and that
        # played home games against event teams that week.
        hosted = [g for g in games if not g.get('neutral') and week_of(g) == w and home_city.get(g['home_team']) == p
                  and g['away_team'] in teams]
        hosts = collections.Counter(g['home_team'] for g in hosted)
        host = hosts.most_common(1)[0][0] if hosts else None
        name = f'{display(host)} tournament' if host else f"{p.split(',')[0]} tournament"
        ek = f'{w}|{p}'
        for g in gs + [g for g in hosted if g['home_team'] == host]:
            out[g['game_id']] = (ek, name)
    return out
