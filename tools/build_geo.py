"""Adds every home city in data/sites.txt to the CITIES table in js/geo.js.

  python3 tools/build_geo.py

Cities already in the table are left alone. Run it after build_sites.py.
"""
import os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AP = {'Ala.': 'AL', 'Alaska': 'AK', 'Ariz.': 'AZ', 'Ark.': 'AR', 'Calif.': 'CA', 'Colo.': 'CO', 'Conn.': 'CT', 'Del.': 'DE', 'D.C.': 'DC',
      'Fla.': 'FL', 'Ga.': 'GA', 'Hawaii': 'HI', 'Idaho': 'ID', 'Ill.': 'IL', 'Ind.': 'IN', 'Iowa': 'IA', 'Kan.': 'KS', 'Ky.': 'KY',
      'La.': 'LA', 'Maine': 'ME', 'Md.': 'MD', 'Mass.': 'MA', 'Mich.': 'MI', 'Minn.': 'MN', 'Miss.': 'MS', 'Mo.': 'MO', 'Mont.': 'MT',
      'Neb.': 'NE', 'Nev.': 'NV', 'N.H.': 'NH', 'N.J.': 'NJ', 'N.M.': 'NM', 'N.Y.': 'NY', 'N.C.': 'NC', 'N.D.': 'ND', 'Ohio': 'OH',
      'Okla.': 'OK', 'Ore.': 'OR', 'Pa.': 'PA', 'R.I.': 'RI', 'S.C.': 'SC', 'S.D.': 'SD', 'Tenn.': 'TN', 'Texas': 'TX', 'Utah': 'UT',
      'Vt.': 'VT', 'Va.': 'VA', 'Wash.': 'WA', 'W.Va.': 'WV', 'Wis.': 'WI', 'Wyo.': 'WY'}
norm = lambda x: re.sub(r'[.\s]', '', x.lower())

path = os.path.join(ROOT, 'js', 'geo.js')
src = open(path, encoding='utf-8').read()
start = src.index('const CITIES = [')
end = src.index('];', start)
have = {(norm(c), st) for c, st in re.findall(r"\['([^']+)', '([A-Z]{2})',", src[start:end])}
add = []
for line in open(os.path.join(ROOT, 'data', 'sites.txt'), encoding='utf-8'):
    school, stadium, city, lat, lng = line.rstrip('\n').split('|')
    if not lat: continue
    name, st = city.rsplit(', ', 1)
    code = AP[st]
    if (norm(name), code) in have: continue
    have.add((norm(name), code))
    add.append(f"[{name!r}, '{code}', {float(lat):.2f}, {float(lng):.2f}]".replace('"', "'") if "'" not in name else f'["{name}", \'{code}\', {float(lat):.2f}, {float(lng):.2f}]')
if add:
    rows = ['  ' + ', '.join(add[i:i + 4]) + ',' for i in range(0, len(add), 4)]
    body = src[start:end].rstrip() + '\n  // NCAA Softball home cities (tools/build_geo.py)\n' + '\n'.join(rows) + '\n'
    src = src[:start] + body + src[end:]
    open(path, 'w', encoding='utf-8').write(src)
print('added', len(add), 'cities')
