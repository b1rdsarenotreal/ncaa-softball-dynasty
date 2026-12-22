"""Home fields from the PEAR schedules.

  python3 tools/build_sites.py <raw dir> <us_cities.csv> > data/sites.txt

Each school's home field is the venue of most of its home games that weren't
at a neutral site, in the latest season it played (earlier seasons if it has
none). Writes School|Stadium|City, ST.|lat|lng. The city table is
kelvins/US-Cities-Database (csv/us_cities.csv). Edit data/sites.txt by hand to
fix a field; rebuild data.js with build_data.py afterwards.
"""
import csv, json, os, sys
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AP = {'AL': 'Ala.', 'AK': 'Alaska', 'AZ': 'Ariz.', 'AR': 'Ark.', 'CA': 'Calif.', 'CO': 'Colo.', 'CT': 'Conn.', 'DE': 'Del.', 'DC': 'D.C.',
      'FL': 'Fla.', 'GA': 'Ga.', 'HI': 'Hawaii', 'ID': 'Idaho', 'IL': 'Ill.', 'IN': 'Ind.', 'IA': 'Iowa', 'KS': 'Kan.', 'KY': 'Ky.',
      'LA': 'La.', 'ME': 'Maine', 'MD': 'Md.', 'MA': 'Mass.', 'MI': 'Mich.', 'MN': 'Minn.', 'MS': 'Miss.', 'MO': 'Mo.', 'MT': 'Mont.',
      'NE': 'Neb.', 'NV': 'Nev.', 'NH': 'N.H.', 'NJ': 'N.J.', 'NM': 'N.M.', 'NY': 'N.Y.', 'NC': 'N.C.', 'ND': 'N.D.', 'OH': 'Ohio',
      'OK': 'Okla.', 'OR': 'Ore.', 'PA': 'Pa.', 'RI': 'R.I.', 'SC': 'S.C.', 'SD': 'S.D.', 'TN': 'Tenn.', 'TX': 'Texas', 'UT': 'Utah',
      'VT': 'Vt.', 'VA': 'Va.', 'WA': 'Wash.', 'WV': 'W.Va.', 'WI': 'Wis.', 'WY': 'Wyo.'}

import re
# Short forms in PEAR's venue names.
WORDS = [(r'\bFam\b', 'Family'), (r'\bAthl\.', 'Athletic'), (r'\bStad$', 'Stadium'), (r'\bComp$', 'Complex'), (r'\bSB\b', 'Softball'), (r'\bFld\b', 'Field'), (r'\bCm?plx\.?', 'Complex'), (r'\bCtr\.', 'Center'), (r'^OM\b', 'Ole Miss')]
# Fields the schedules get wrong, and city spellings the table doesn't know.
OVERRIDES = {'Niagara': ('Niagara Softball Field', 'Lewiston', 'NY')}
# Fields PEAR lists by a short name.
NAMES = {'Florida': 'Katie Seashole Pressly Stadium', 'Hawaii': 'Rainbow Wahine Softball Stadium', 'Charlotte': 'Sue M. Daughtridge Stadium',
         'Notre Dame': 'Melissa Cook Stadium', 'Georgia State': 'Bob Heck Field', 'Lindenwood': 'Lou Brock Sports Complex'}
CITY_FIX = {'Brookvile': 'Brookville'}
# Towns too small for the city table: a neighbor for distances.
NEAR = {('Brookville', 'NY'): 'Glen Cove', ('Riverdale', 'NY'): 'Bronx', ('Highland Heights', 'KY'): 'Newport',
        ('Lawrenceville', 'NJ'): 'Princeton', ('Moon Township', 'PA'): 'Coraopolis', ('Loudonville', 'NY'): 'Albany',
        ('Queens', 'NY'): 'Jamaica', ('Storrs', 'CT'): 'Willimantic'}
# Schools with no home games in the data: city only (add the field by hand).
CITY_ONLY = {'Mercyhurst': ('Erie', 'PA'), 'New Haven': ('West Haven', 'CT')}

def tidy(v):
    for a, b in WORDS: v = re.sub(a, b, v)
    return v

def point(pts, city, st):
    city = CITY_FIX.get(city, city)
    for c in (city, NEAR.get((city, st), city), re.sub(r'^St\. ', 'Saint ', city), re.sub(r'^Mt\. ', 'Mount ', city), re.sub(r'^St\. ', 'St ', city), re.sub(r' Township$', '', city)):
        if (c.lower(), st) in pts: return pts[(c.lower(), st)]
    return None

def main(raw, cities_csv):
    names = {}
    for line in open(os.path.join(ROOT, 'data', 'teams.txt'), encoding='utf-8'):
        p = line.rstrip('\n').split('|')
        if len(p) >= 2: names[p[0]] = p[1]; names[p[1]] = p[1]
    pts = {}
    for r in csv.DictReader(open(cities_csv, encoding='utf-8')):
        pts.setdefault((r['CITY'].lower(), r['STATE_CODE']), (float(r['LATITUDE']), float(r['LONGITUDE'])))
    best = {}
    for year in range(2026, 2020, -1):
        f = os.path.join(raw, f'schedule-{year}.json')
        if not os.path.exists(f): continue
        seen = {}
        for g in json.load(open(f))['games']:
            if g.get('neutral') or not g.get('venue') or not g.get('state'): continue
            h = names.get(g['home_team'])
            if not h: continue
            seen.setdefault(h, Counter())[(g['venue'].strip(), g['city'].strip(), g['state'].strip())] += 1
        for h, c in seen.items(): best.setdefault(h, c.most_common(1)[0][0])
    missing = []
    for school in sorted(set(names.values())):
        if school in CITY_ONLY:
            city, st = CITY_ONLY[school]; p = point(pts, city, st)
            print(f'{school}||{city}, {AP[st]}|{p[0]:.2f}|{p[1]:.2f}'); continue
        if school not in best and school not in OVERRIDES: missing.append(school); continue
        venue, city, st = OVERRIDES.get(school, best[school])
        venue, city = NAMES.get(school) or tidy(venue), CITY_FIX.get(city, city)
        p = point(pts, city, st)
        ll = f'{p[0]:.2f}|{p[1]:.2f}' if p else '|'
        print(f'{school}|{venue}|{city}, {AP.get(st, st)}|{ll}')
    if missing: print('no home games found:', ', '.join(missing), file=sys.stderr)

if __name__ == '__main__':
    main(*sys.argv[1:3])
