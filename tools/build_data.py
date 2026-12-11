import csv, json, math, sys
from collections import defaultdict
repo = sys.argv[1]; out = sys.argv[2]
g = repo + '/gtfs/g/'
stops = list(csv.DictReader(open(g + 'stops.txt', encoding='utf-8')))
geo = json.load(open(repo + '/geojson/export.geojson', encoding='utf-8'))['features']
gent = [f for f in geo if f['properties'].get('railway') == 'subway_entrance']
gst = {f['properties']['code']: f['properties'] for f in geo if f['properties'].get('railway') == 'station'}
trips = {r['trip_id']: r for r in csv.DictReader(open(g + 'trips.txt'))}
seqs = defaultdict(list)
for r in csv.DictReader(open(g + 'stop_times.txt')):
    seqs[r['trip_id']].append((int(r['stop_sequence']), r['stop_id']))
best = {}
for t, s in seqs.items():
    k = (trips[t]['route_id'], trips[t]['direction_id'])
    if k not in best or len(s) > len(best[k]): best[k] = s
parent = {s['stop_id']: s['parent_station'] for s in stops}
lines = {}
meta = {'GREEN': ('Green', '#009933'), 'PURPLE': ('Purple', '#8C2877'), 'YELLOW': ('Yellow', '#E0B400')}
for (rid, d), s in best.items():
    if d != '1' or rid not in meta: continue  # lines not yet covered (Pink) are skipped
    order = [parent[x] for _, x in sorted(s)]
    lines[rid] = {'id': rid, 'name': meta[rid][0] + ' Line', 'color': meta[rid][1], 'stations': order, 'pf': {'0': {}, '1': {}}}
# Platform numbers: for each line and direction, the platform a train stops at in each station.
# Direction '1' runs forward along lines[...]['stations'], direction '0' backward.
stop_by_id = {s['stop_id']: s for s in stops}
for (rid, d), s in best.items():
    if rid not in lines: continue
    for _, sid in s:
        p = stop_by_id[sid]
        if p.get('platform_code'): lines[rid]['pf'][d][p['parent_station']] = p['platform_code']
def hav(a, b, c, d):
    R = 6371000; p1, p2 = math.radians(a), math.radians(c)
    x = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(d - b) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(x))
stations = []
for s in stops:
    if s['location_type'] != '1': continue
    code = s['stop_id']; p = gst.get(code, {})
    on = [rid for rid, l in lines.items() if code in l['stations']]
    if not on: continue  # stations only on lines not yet covered
    stations.append({'code': code, 'name': s['stop_name'], 'kn': p.get('name:kn', ''), 'alt': p.get('alt_name', ''),
        'lat': round(float(s['stop_lat']), 6), 'lon': round(float(s['stop_lon']), 6), 'lines': on, 'exits': []})
byc = {s['code']: s for s in stations}
matched = 0
for s in stops:
    if s['location_type'] != '2': continue
    lat, lon = float(s['stop_lat']), float(s['stop_lon'])
    best_f, bd = None, 1e9
    for f in gent:
        flon, flat = f['geometry']['coordinates']
        d = hav(lat, lon, flat, flon)
        if d < bd: bd, best_f = d, f
    p = best_f['properties'] if bd < 3 else {}
    if p: matched += 1
    letter = s['stop_id'].split('_', 1)[1]
    name = p.get('name', '') or ''
    label = name
    if ':' in name: label = name.split(':', 1)[1].strip()
    if label.lower() in ('', 'entrance') or 'station entrance' in label.lower() or label.lower().startswith('exit') or label.lower().startswith('entrance'): label = ''
    wc = {'yes': 'yes', 'limited': 'limited', 'no': 'no'}.get(p.get('wheelchair', ''), '')
    if not wc and s['wheelchair_boarding'] in ('1', '2'): wc = 'yes' if s['wheelchair_boarding'] == '1' else 'no'
    import re
    ref = p.get('ref', '') if p else letter   # only OpenStreetMap carries real exit letters
    if not re.fullmatch(r'[A-Z][0-9]?', ref or ''): ref = ''   # GTFS fills gaps with ids like E_2; keep only real exit letters
    e = {'ref': ref, 'label': label, 'alt': p.get('alt_name', ''), 'lat': round(lat, 6), 'lon': round(lon, 6), 'wheelchair': wc}
    if p.get('note'): e['note'] = p['note']
    if p.get('conveying') or p.get('highway') == 'elevator': e['lift'] = True
    if s['parent_station'] in byc: byc[s['parent_station']]['exits'].append(e)
for st in stations: st['exits'].sort(key=lambda e: (e['ref'] == '', e['ref']))
data = {'source': 'BMRCL GTFS (unofficial, github.com/Vonter/bmrcl-gtfs, feed 2026-08-17) and OpenStreetMap contributors (ODbL)',
        'updated': '2026-08-17', 'lines': list(lines.values()), 'stations': sorted(stations, key=lambda s: s['name'])}
json.dump(data, open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('stations', len(stations), 'exits', sum(len(s['exits']) for s in stations), 'matched', matched,
      'labelled', sum(1 for s in stations for e in s['exits'] if e['label']), 'no exits', [s['name'] for s in stations if not s['exits']])
print({k: len(v['stations']) for k, v in lines.items()})
