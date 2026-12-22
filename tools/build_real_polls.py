"""The real USA Today/NFCA Division I Top 25 Coaches Poll for the real seasons.

  python3 tools/build_real_polls.py <pear raw dir> <nfca cache dir> [years]

Downloads every Division I poll for each season from nfca.org (pages are
kept in the cache dir, outside the repo; they're fetched again only if
missing), and writes js/real/polls.js. The pages have no dates, so each poll
is dated by when its records match the real results in the PEAR schedules,
and placed in the app's week (weeks run Thursday to Wednesday).
"""
import collections, datetime as dt, html, json, os, re, subprocess, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = 'https://nfca.org/index.php?option=com_nfca&top25=1&list=1&year={y}&pdiv=div1&pnum={n}'
# NFCA spellings that differ from data/teams.txt.
FIX = {'FAU': 'Florida Atlantic', 'USF': 'South Florida', 'Fullerton': 'Cal State Fullerton', 'Iowa state': 'Iowa State', 'McNeese State': 'McNeese',
       'Miami': 'Miami (OH)', 'Miami (Ohio)': 'Miami (OH)', 'Miami University': 'Miami (OH)', 'Middle Tennessee State': 'Middle Tennessee',
       'No. 23 Wichita State': 'Wichita State', 'Saint Mary’s': "Saint Mary's", 'Texas state': 'Texas State'}


def page(cache, y, n):
    p = os.path.join(cache, f'{y}-{n:02d}.html')
    if not os.path.exists(p):
        r = subprocess.run(['curl', '-sS', '-L', '-m', '40', URL.format(y=y, n=n)], capture_output=True, check=True)
        open(p, 'wb').write(r.stdout); time.sleep(2)
    return open(p, encoding='utf-8', errors='replace').read()


def parse(s):
    title = html.unescape(re.search(r'<h2>(.*?)</h2>', s).group(1)) if re.search(r'<h2>(.*?)</h2>', s) else ''
    tbl = s[s.find('<table class="list">'):s.find('</table>', s.find('<table class="list">'))]
    rows, last = [], 0
    for tr in re.findall(r'<tr class="(?:odd|even)">(.*?)</tr>', tbl, re.S):
        td = [html.unescape(re.sub(r'<[^>]+>', '', x)).strip() for x in re.findall(r'<td[^>]*>(.*?)</td>', tr, re.S)]
        if len(td) < 4 or not td[1]: continue
        r = re.sub(r'\D', '', td[0]); rank = int(r) if r else last; last = rank   # a blank rank is a tie
        m = re.match(r'(.*?)\s*\((\d+)\)$', td[1])
        rows.append([(m.group(1) if m else td[1]).strip(), rank, int(re.sub(r'\D', '', td[3]) or 0), int(m.group(2)) if m else 0, td[2]])
    others = []
    m = re.search(r'Others receiving votes:(.*?)(?:</p>|All Polls)', s, re.S)
    if m:
        txt = html.unescape(re.sub(r'<[^>]+>', ' ', m.group(1)))
        others = [[t.strip(), int(p)] for t, p in re.findall(r'([^,;]+?)\s*\((\d+)\)', txt) if t.strip()]
    pages = [int(x) for x in re.findall(r'pnum[,=](\d+)', s)]
    return title, rows, others, max(pages) if pages else 1


def main(pear, cache, years):
    os.makedirs(cache, exist_ok=True)
    names = {}
    for l in open(os.path.join(ROOT, 'data', 'teams.txt'), encoding='utf-8'):
        p = l.rstrip('\n').split('|')
        if len(p) > 2: names[p[0]] = p[1]; names[p[1]] = p[1]
    app = lambda t: FIX.get(t) or names.get(t)
    out = {}
    for y in years:
        opening = dt.date.fromisoformat(re.search(r'opening: "([\d-]+)"', open(os.path.join(ROOT, 'js', 'real', f'{y}.js')).read()).group(1))
        games = [g for g in json.load(open(os.path.join(pear, f'schedule-{y}.json')))['games'] if g['home_score'] is not None]
        days = sorted({g['Date'] for g in games})
        first = parse(page(cache, y, 1))
        polls = []
        for n in range(1, first[3] + 1):
            title, rows, others, _ = parse(page(cache, y, n))
            if not rows: continue
            unknown = [r[0] for r in rows if not app(r[0])] + [o[0] for o in others if not app(o[0])]
            if unknown: raise SystemExit(f'{y} poll {n}: add these to FIX: {unknown}')
            rows = [[app(r[0])] + r[1:] for r in rows]; others = [[app(o[0]), o[1]] for o in others]
            kind = 'pre' if 'Preseason' in title or n == 1 else 'final' if 'Final' in title else 'week'
            week = 0 if kind == 'pre' else None
            if kind != 'pre':
                # The day whose records (Division I games) best match the poll's.
                want = {r[0]: tuple(map(int, re.match(r'(\d+)-(\d+)', r[4]).groups())) for r in rows if re.match(r'\d+-\d+', r[4])}
                best, wl, gi = None, collections.defaultdict(lambda: [0, 0]), 0
                gs = sorted(games, key=lambda g: g['Date'])
                for d in days:
                    while gi < len(gs) and gs[gi]['Date'] <= d:
                        g = gs[gi]; gi += 1
                        h, a = names.get(g['home_team']), names.get(g['away_team'])
                        hw = g['home_score'] > g['away_score']
                        if h: wl[h][0 if hw else 1] += 1
                        if a: wl[a][1 if hw else 0] += 1
                    sc = sum(2 * (tuple(wl[t]) == r) + (wl[t][0] <= r[0] and wl[t][1] <= r[1] and sum(r) - sum(wl[t]) <= 2) for t, r in want.items())
                    if best is None or sc > best[0]: best = (sc, d)
                asof = dt.date.fromisoformat(best[1])
                if kind == 'week': week = (asof - opening).days // 7 + 1
            label = {'pre': 'Preseason', 'final': 'Final'}.get(kind) or f'Week {week}'
            polls.append({'n': n, 'kind': kind, 'week': 'final' if kind == 'final' else week, 'label': label,
                          'asOf': None if kind == 'pre' else asof.isoformat(), 'ranks': rows, 'others': others})
        out[y] = polls
        print(y, [(p['label'], p['asOf']) for p in polls], file=sys.stderr)
    with open(os.path.join(ROOT, 'js', 'real', 'polls.js'), 'w', encoding='utf-8') as f:
        f.write('// The real USA Today/NFCA Division I Top 25 Coaches Poll (nfca.org), built by\n'
                '// tools/build_real_polls.py. By season: each poll\'s app week (0 = preseason,\n'
                '// "final"), the date its records run through, and ranks as\n'
                '// [school, rank, points, first-place votes, record]; others as [school, points].\n')
        f.write('export default {\n')
        for y, polls in out.items():
            f.write(f'  {y}: [\n')
            for p in polls:
                f.write('    ' + json.dumps({k: p[k] for k in ('week', 'label', 'asOf', 'ranks', 'others')}, ensure_ascii=False, separators=(',', ':')) + ',\n')
            f.write('  ],\n')
        f.write('};\n')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], [int(y) for y in sys.argv[3:]] or list(range(2021, 2027)))
