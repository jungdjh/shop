"""Fetch one free-licence photo per guide item from Wikimedia Commons.
Usage: python3 tools/fetch_photos.py [id ...]   (overrides in tools/photo_picks.json: id -> "File:Title.jpg")
Writes img/<id>.jpg (400px) and photos.js with credits."""
import json, re, sys, os, urllib.request, urllib.parse, html, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = {'User-Agent': 'GrabShoppingList/1.0 (personal grocery list; build-time photo fetch)'}
API = 'https://commons.wikimedia.org/w/api.php?'
def fetch(url):
    for n in range(6):
        time.sleep(1.2)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429: raise
            time.sleep(10 * (n + 1))
    raise RuntimeError('rate limited: ' + url)
def get(params):
    params.update(format='json')
    return json.loads(fetch(API + urllib.parse.urlencode(params)))
def rows():
    src = open(os.path.join(ROOT, 'guide.js'), encoding='utf8').read()
    for m in re.finditer(r"^\['([a-z_]+)','((?:[^'\\]|\\.)*)','((?:[^'\\]|\\.)*)','(?:[^'\\]|\\.)*','(?:[^'\\]|\\.)*','((?:[^'\\]|\\.)*)','(\w+)'\]", src, re.M):
        yield m.group(1), m.group(4)
BAD = ['plant','plants','field','flower','flowers','blossom','market','noodle','noodles','salad','dish','soup','restaurant','menu','store','shop','garden','seed','seeds','leaf.jpg','drawing','illustration','map','logo','museum','festival','farm','tree','harvest','cooking','recipe','meal','sandwich','pizza','burger','kimbap']
def clean(md, k): return html.unescape(re.sub('<[^>]+>', '', md.get(k, {}).get('value', ''))).strip()
def candidates(q, titles=None):
    if titles:
        d = get(dict(action='query', titles='|'.join(titles), prop='imageinfo', iiprop='url|mime|extmetadata', iiurlwidth=330))
    else:
        d = get(dict(action='query', generator='search', gsrsearch=q + ' filetype:bitmap', gsrnamespace=6, gsrlimit=12,
                     prop='imageinfo', iiprop='url|mime|extmetadata', iiurlwidth=330))
    out = []
    for p in d.get('query', {}).get('pages', {}).values():
        if 'imageinfo' not in p: continue
        ii = p['imageinfo'][0]; md = ii.get('extmetadata', {})
        if ii.get('mime') not in ('image/jpeg', 'image/png', 'image/webp') or not ii.get('thumburl'): continue
        out.append(dict(title=p['title'], thumb=ii['thumburl'], page=ii.get('descriptionurl'), lic=clean(md, 'LicenseShortName'),
                        by=clean(md, 'Artist')[:80], idx=p.get('index', 0)))
    return out
def score(c, q):
    t = re.sub(r'[^a-z ]', ' ', c['title'].lower())
    words = [w for w in q.lower().split() if len(w) > 2]
    s = sum(3 for w in words if w in t) - sum(4 for b in BAD if b in t and b not in q.lower()) - c['idx'] * 0.2
    return s
picks = json.load(open(os.path.join(ROOT, 'tools/photo_picks.json'))) if os.path.exists(os.path.join(ROOT, 'tools/photo_picks.json')) else {}
out_p = os.path.join(ROOT, 'tools/photos.json')
out = json.load(open(out_p)) if os.path.exists(out_p) else {}
only = set(sys.argv[1:])
for pid, q in rows():
    if only and pid not in only: continue
    if not only and pid in out and pid not in picks: continue
    if not only and pid in out and str(picks.get(pid,'')).startswith('q:') and out[pid].get('q') == picks[pid]: continue
    if picks.get(pid) == 'none':
        out.pop(pid, None)
        if os.path.exists(os.path.join(ROOT, 'img', pid + '.jpg')): os.remove(os.path.join(ROOT, 'img', pid + '.jpg'))
        continue
    pk = picks.get(pid)
    if pk and pk.startswith('q:'): q, pk = pk[2:], None
    cs = candidates(q, [pk] if pk else None)
    if not cs: print('NONE', pid, q, flush=True); continue
    got = cs[0] if pk else max(cs, key=lambda c: score(c, q))
    f = pid + '.jpg'
    open(os.path.join(ROOT, 'img', f), 'wb').write(fetch(got['thumb']))
    out[pid] = dict(f=f, t=got['title'], by=got['by'], lic=got['lic'], page=got['page'], q=picks.get(pid, ''))
    print('ok', pid, got['title'], flush=True)
    json.dump(out, open(out_p, 'w'), ensure_ascii=False, indent=1)
json.dump(out, open(out_p, 'w'), ensure_ascii=False, indent=1)
open(os.path.join(ROOT, 'photos.js'), 'w').write('window.PHOTOS=' + json.dumps({k: {'f': v['f']} for k, v in out.items()}) + ';\n')
