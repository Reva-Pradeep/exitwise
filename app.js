/* ExitWise — find the metro station and exit for any place in Bengaluru. */
(() => {
'use strict';

/* ---------- Config ---------- */
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const PHOTON = 'https://photon.komoot.io/api/';
const OSRM_FOOT = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot';
// OpenStreetMap's standard map: shops, bus stops, buildings and metro entrances are labelled, so the walk is easy to follow.
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const BLR = { s: 12.70, n: 13.30, w: 77.30, e: 77.90 };
const WALK_M_PER_MIN = 80;            // about 4.8 km/h
const FAR_WALK_M = 2500;              // beyond this, suggest an auto or bus
const NEAR_STOP_M = 450;              // GPS within this of a station counts as "at" it
const TRANSFER_COST = 5;              // a line change costs about five stops
const TRY = ['Chinnaswamy Stadium', 'Church Street', 'Orion Mall', 'Lalbagh Botanical Garden', 'Bangalore Palace', 'Phoenix Marketcity'];
// Google Maps. With no key, the map shows a pin at the place (Google's keyless embed).
// Optional: paste a free Maps Embed API key here to draw the walking route from the exit
// inside the map (console.cloud.google.com → enable "Maps Embed API" → create an API key).
const GMAPS_KEY = '';

const SHORT = {
  'Nadaprabhu Kempegowda Station, Majestic': 'Majestic',
  'Krantivira Sangolli Rayanna Railway Station': 'KSR Railway Station',
  'Dr. B. R. Ambedkar Station, Vidhana Soudha': 'Vidhana Soudha',
  'Sir M. Visvesvaraya Stn., Central College': 'Central College',
  'Sri Balagangadharanatha Swamiji Station, Hosahalli': 'Hosahalli',
  'Mahatma Gandhi Road': 'MG Road',
  'Rashtreeya Vidyalaya Road': 'RV Road',
  'Infosys Foundation Konappana Agrahara': 'Konappana Agrahara'
};
const ALIASES = {
  'Nadaprabhu Kempegowda Station, Majestic': ['kempegowda', 'kbs', 'majestic bus stand'],
  'Krantivira Sangolli Rayanna Railway Station': ['ksr', 'city railway station', 'bengaluru city'],
  'Mahatma Gandhi Road': ['mg road', 'm g road'],
  'Krishna Rajendra Market': ['kr market', 'k r market'],
  'Krishnarajapura': ['kr puram', 'kr pura'],
  'Swami Vivekananda Road': ['sv road'],
  'Yeshwantpur': ['yeshwanthpur', 'yesvantpur'],
  'Jaya Prakash Nagar': ['jp nagar'],
  'Whitefield (Kadugodi)': ['whitefield', 'kadugodi'],
  'Central Silk Board': ['silk board'],
  'Delta Electronics Bommasandra': ['bommasandra'],
  'Mantri Square Sampige Road': ['mantri mall', 'sampige road'],
  'Halasuru': ['ulsoor'],
  'Sri Sathya Sai Hospital': ['sathya sai']
};

/* ---------- Helpers ---------- */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
const rad = d => d * Math.PI / 180;
function hav(a, b, c, d) {
  const R = 6371000, p1 = rad(a), p2 = rad(c);
  const x = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(rad(d - b) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
function bearing(a, b, c, d) {
  const y = Math.sin(rad(d - b)) * Math.cos(rad(c));
  const x = Math.cos(rad(a)) * Math.sin(rad(c)) - Math.sin(rad(a)) * Math.cos(rad(c)) * Math.cos(rad(d - b));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const compassWord = deg => POINTS[Math.round(deg / 45) % 8];
const fmtDist = m => m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
const walkMin = m => Math.max(1, Math.round(m / WALK_M_PER_MIN));
const inBLR = (lat, lon) => lat > BLR.s && lat < BLR.n && lon > BLR.w && lon < BLR.e;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function store(key, val) { try { if (val === undefined) return JSON.parse(localStorage.getItem(key)); localStorage.setItem(key, JSON.stringify(val)); } catch (e) { return null; } }
function sstore(key, val) { try { if (val === undefined) return JSON.parse(sessionStorage.getItem(key)); sessionStorage.setItem(key, JSON.stringify(val)); } catch (e) { return null; } }
let toastTimer;
function toast(msg, ms = 3200) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
async function fetchJSON(url, ms = 12000) {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(timer); }
}

/* ---------- Data ---------- */
let DATA, ST = {}, LINES = {}, EXITS = [], INDEX = [];
const shortName = st => SHORT[st.name] || st.name;
const lineColor = id => (LINES[id] || {}).color || '#6C47D6';
const lineName = id => (LINES[id] || {}).name || id;
// Platform number for a train on this line, at this station, in this direction (from the GTFS timetable).
const platformOf = (line, code, forward) => (((LINES[line] || {}).pf || {})[forward ? '1' : '0'] || {})[code] || null;
const pfText = p => p ? `Platform ${p}` : '';
const termName = (line, last) => { const l = LINES[line]; return shortName(ST[last ? l.stations[l.stations.length - 1] : l.stations[0]]); };

function prepare(d) {
  DATA = d;
  d.lines.forEach(l => { LINES[l.id] = l; });
  d.stations.forEach(s => {
    ST[s.code] = s;
    const list = s.exits.length ? s.exits : [{ ref: '', label: '', lat: s.lat, lon: s.lon, wheelchair: '', pseudo: true }];
    list.forEach((e, i) => EXITS.push({ ...e, code: s.code, idx: s.exits.length ? i : -1 }));
    INDEX.push({ kind: 'Station', title: shortName(s), sub: [s.name !== shortName(s) ? s.name : '', s.lines.map(lineName).join(', ')].filter(Boolean).join(' · '),
      key: norm([s.name, shortName(s), s.alt, s.kn, ...(ALIASES[s.name] || [])].join(' ')), lat: s.lat, lon: s.lon });
    s.exits.forEach(e => {
      if (!e.label) return;
      INDEX.push({ kind: e.ref ? 'Exit ' + e.ref : 'Exit', title: e.label.replace(/\s+side$/i, ''), sub: `${e.ref ? 'Exit ' + e.ref : 'Exit'}, ${shortName(s)} station`,
        key: norm([e.label, e.alt].join(' ')), lat: e.lat, lon: e.lon, exit: true });
    });
  });
}

function offlineSearch(q) {
  const n = norm(q); if (n.length < 2) return [];
  const toks = n.split(' ');
  return INDEX.map(it => {
    if (!toks.every(t => it.key.includes(t))) return null;
    const score = (it.key.startsWith(n) ? 0 : 2) + (norm(it.title).startsWith(n) ? -1 : 0) + (it.exit ? 1 : 0);
    return { ...it, score };
  }).filter(Boolean).sort((a, b) => a.score - b.score || a.title.localeCompare(b.title)).slice(0, 6);
}

/* ---------- State ---------- */
let state = sstore('ew_state') || {};
const save = () => sstore('ew_state', state);

/* ---------- Maps ---------- */
const maps = {};
function makeMap(id) {
  if (maps[id]) return maps[id];
  const m = L.map(id, { zoomControl: true, attributionControl: true }).setView([12.9716, 77.5946], 12);
  L.tileLayer(TILES, { attribution: TILE_ATTR, maxZoom: 19 }).addTo(m);
  m._ew = L.layerGroup().addTo(m);
  maps[id] = m; return m;
}
const exitIcon = (ref, dim) => L.divIcon({ className: '', html: `<div class="pin-exit${dim ? ' dim' : ''}" style="width:${dim ? 26 : 30}px;height:${dim ? 26 : 30}px">${esc(ref || '•')}</div>`, iconSize: dim ? [26, 26] : [30, 30], iconAnchor: dim ? [13, 13] : [15, 15] });
// Your exit: a green exit sign with the letter and landmark, readable on the map itself.
const bestExitIcon = e => L.divIcon({ className: '', html: `<div class="pin-best"><b>${esc(e.ref || '→')}</b><span>${esc(e.label || (e.ref ? 'Exit ' + e.ref : 'Your exit'))}</span></div>`, iconSize: null, iconAnchor: [18, 18] });
const destIcon = (name) => L.divIcon({ className: '', html: `<div class="pin-dest-wrap"><div class="pin-dest"></div>${name ? `<span>${esc(name)}</span>` : ''}</div>`, iconSize: null, iconAnchor: [14, 30] });
const stationIcon = () => L.divIcon({ className: '', html: '<div class="pin-station" style="width:20px;height:20px"></div>', iconSize: [20, 20], iconAnchor: [10, 10] });

/* ---------- Google Maps view ---------- */
function gmapSrc(lat, lon, from) {
  if (GMAPS_KEY && from) return `https://www.google.com/maps/embed/v1/directions?key=${encodeURIComponent(GMAPS_KEY)}&origin=${from.lat},${from.lon}&destination=${lat},${lon}&mode=walking&language=en&region=IN`;
  if (GMAPS_KEY) return `https://www.google.com/maps/embed/v1/place?key=${encodeURIComponent(GMAPS_KEY)}&q=${lat},${lon}&zoom=17&language=en&region=IN`;
  return `https://maps.google.com/maps?q=${lat},${lon}&z=17&hl=en&output=embed`;
}
function setGmap(frame, src) { if (frame.getAttribute('src') !== src) frame.setAttribute('src', src); }
// Each .map-card has two views: Google Maps (default when online) and our own map of the exits.
function setMapTab(card, tab) {
  const google = tab === 'google';
  card.querySelectorAll('[data-maptab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.maptab === tab)));
  card.querySelector('.gmap').hidden = !google;
  const mapEl = card.querySelector('.map'); mapEl.hidden = google;
  card.dataset.tab = tab;
  if (!google && maps[mapEl.id]) {
    const m = maps[mapEl.id];
    setTimeout(() => { m.invalidateSize(); if (m._fit) m.fitBounds(m._fit, { maxZoom: 18 }); }, 30);
  }
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-maptab]'); if (!b) return;
  const card = b.closest('.map-card'); setMapTab(card, b.dataset.maptab);
  store('ew_maptab', b.dataset.maptab);
});
const preferredTab = () => (navigator.onLine === false ? 'exits' : (store('ew_maptab') || 'google'));

/* ---------- Router ---------- */
const views = [...document.querySelectorAll('.view')];
function route() {
  if (!DATA) return;
  const h = (location.hash || '#home').slice(1);
  let name = h, arg = '';
  if (h.startsWith('station-')) { name = 'station'; arg = h.slice(8); }
  if (!views.some(v => v.dataset.view === name)) name = 'home';
  if (name === 'result' && !state.dest) name = 'home';
  if (['ride', 'walk'].includes(name) && !state.result) name = state.dest ? 'result' : 'home';
  views.forEach(v => { v.hidden = v.dataset.view !== name; });
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === name || (name === 'station' && a.dataset.nav === 'stations') || (['result', 'pick', 'ride', 'walk'].includes(name) && a.dataset.nav === 'home')));
  if (name !== 'ride') stopRide();
  if (name !== 'walk') stopWalk();
  ({ home: showHome, pick: showPick, result: showResult, ride: showRide, walk: showWalk, stations: showStations, station: () => showStation(arg), about: showAbout }[name] || showHome)();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
const go = h => { if (location.hash === '#' + h) route(); else location.hash = h; };

/* ---------- Home and search ---------- */
function showHome() {
  $('#stepFree').checked = !!state.stepFree;
  $('#tryChips').innerHTML = TRY.map(t => `<button class="chip" data-try="${esc(t)}">${esc(t)}</button>`).join('');
  const rec = store('ew_recent') || [];
  $('#recentWrap').hidden = !rec.length;
  $('#recentChips').innerHTML = rec.map((r, i) => `<button class="chip" data-recent="${i}">${esc(r.name)}</button>`).join('');
}
function renderResults(items, note) {
  const box = $('#searchResults');
  box.innerHTML = items.map((it, i) => `<button type="button" class="result-item" data-i="${i}"><span class="kind${it.exit ? ' exit' : ''}">${esc(it.kind)}</span><span>${esc(it.title)}</span><small>${esc(it.sub)}</small></button>`).join('')
    + (note ? `<p class="note">${esc(note)}</p>` : '');
  box._items = items;
}
let searchSeq = 0;
// Words people add that map names often leave out ("Nexus Shantiniketan Mall" is mapped as "Nexus Shantiniketan").
const FILLER = /\b(mall|the|bengaluru|bangalore|blr|karnataka|india|near|opp|opposite)\b/gi;

// Photon: forgiving search (typos, partial names, shops and malls).
async function photonSearch(q) {
  const res = await fetchJSON(`${PHOTON}?q=${encodeURIComponent(q)}&limit=8&lang=en&bbox=${BLR.w},${BLR.s},${BLR.e},${BLR.n}`);
  return (res.features || []).map(f => {
    const p = f.properties || {}, [lon, lat] = f.geometry.coordinates;
    const sub = [p.street, p.district || p.locality, p.city].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ');
    return { kind: 'Place', title: p.name || p.street || 'Place', sub, lat, lon };
  }).filter(r => inBLR(r.lat, r.lon) && r.title);
}
// Nominatim: strict but thorough for addresses and areas.
async function nominatimSearch(q) {
  const url = `${NOMINATIM}/search?format=jsonv2&limit=6&countrycodes=in&bounded=1&viewbox=${BLR.w},${BLR.n},${BLR.e},${BLR.s}&accept-language=en&q=${encodeURIComponent(q)}`;
  const res = await fetchJSON(url);
  return res.map(r => {
    const parts = String(r.display_name || '').split(',').map(s => s.trim());
    return { kind: 'Place', title: r.name || parts[0], sub: parts.slice(1, 4).join(', '), lat: +r.lat, lon: +r.lon };
  }).filter(r => inBLR(r.lat, r.lon));
}
async function onlineSearch(q) {
  const lean = q.replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
  const tries = [photonSearch(q), nominatimSearch(q)];
  if (lean && lean.toLowerCase() !== q.toLowerCase()) tries.push(photonSearch(lean), nominatimSearch(lean));
  const settled = await Promise.allSettled(tries);
  if (settled.every(s => s.status === 'rejected')) throw new Error('search offline');
  const out = [];
  settled.forEach(s => { if (s.status === 'fulfilled') s.value.forEach(r => { if (!out.some(o => hav(o.lat, o.lon, r.lat, r.lon) < 80)) out.push(r); }); });
  return out.slice(0, 8);
}
// Plus Codes (Open Location Code), as Google Maps shows them: "XMXM+J7Q Bengaluru" or "7J4VXMXM+J7Q".
const OLC = '23456789CFGHJMPQRVWX';
function olcDecode(code) {
  code = code.replace('+', '');
  let lat = -90, lng = -180, res = 20;
  const pairs = Math.min(code.length, 10);
  for (let i = 0; i < pairs; i += 2) {
    lat += OLC.indexOf(code[i]) * res; lng += OLC.indexOf(code[i + 1]) * res;
    if (i + 2 < pairs) res /= 20;
  }
  let latRes = res, lngRes = res;
  for (let i = 10; i < code.length; i++) {
    latRes /= 5; lngRes /= 4; const d = OLC.indexOf(code[i]);
    lat += Math.floor(d / 4) * latRes; lng += (d % 4) * lngRes;
  }
  return { lat: lat + latRes / 2, lon: lng + lngRes / 2 };
}
function olcPrefix(lat, lng, len) {
  lat += 90; lng += 180; let s = '', res = 20;
  for (let i = 0; i < len; i += 2) { const a = Math.floor(lat / res), b = Math.floor(lng / res); s += OLC[a] + OLC[b]; lat -= a * res; lng -= b * res; res /= 20; }
  return s;
}
function parsePlusCode(q) {
  const m = q.toUpperCase().match(/(?:^|[^0-9A-Z])([23456789CFGHJMPQRVWX]{4,8})\+([23456789CFGHJMPQRVWX]{2,7})(?![0-9A-Z])/);
  if (!m || m[1].length % 2) return null;
  if (m[1].length === 8) return olcDecode(m[1] + m[2]);
  // Short code: fill in the missing start from the city centre, then pick the nearest match.
  const refLat = 12.9716, refLng = 77.5946, pad = 8 - m[1].length, res = Math.pow(20, 2 - pad / 2);
  const c = olcDecode(olcPrefix(Math.floor(refLat / res) * res, Math.floor(refLng / res) * res, pad) + m[1] + m[2]);
  if (refLat + res / 2 < c.lat) c.lat -= res; else if (refLat - res / 2 > c.lat) c.lat += res;
  if (refLng + res / 2 < c.lon) c.lon -= res; else if (refLng - res / 2 > c.lon) c.lon += res;
  return c;
}
// A Google Maps link, a Plus Code, a shared location or plain "12.97, 77.59".
function parseCoords(q) {
  const pc = parsePlusCode(q);
  if (pc && inBLR(pc.lat, pc.lon)) return pc;
  const pats = [/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /@(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i, /^\s*(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{2,3}\.\d+)\s*$/];
  for (const p of pats) { const m = q.match(p); if (m) { const lat = +m[1], lon = +m[2]; if (inBLR(lat, lon)) return { lat, lon }; if (inBLR(lon, lat)) return { lat: lon, lon: lat }; } }
  return null;
}
async function runSearch(q, autoPick) {
  q = q.trim(); if (q.length < 2) return;
  const c = parseCoords(q);
  if (c) {
    // "XMXM+J7Q Mahatharani Apartments, …" → name it after the first words that follow the code.
    const after = /^\s*[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,7}\s+([^,]{3,60})/i.exec(q);
    const name = after && !/^(bengaluru|bangalore)\b/i.test(after[1].trim()) ? after[1].trim() : 'Shared location';
    return pickDest({ name, ...c });
  }
  if (/maps\.app\.goo\.gl|goo\.gl\/maps/i.test(q)) {
    return renderResults([], 'Short Google Maps links can’t be read directly. Open the link, then copy the full address-bar link or the coordinates (like 12.97, 77.59) and paste them here.');
  }
  const seq = ++searchSeq;
  const local = offlineSearch(q);
  renderResults(local, 'Searching places…');
  let online = [], failed = false;
  try { online = await onlineSearch(q); } catch (e) { failed = true; }
  if (seq !== searchSeq) return;
  const all = [...online, ...local.filter(l => !online.some(o => hav(o.lat, o.lon, l.lat, l.lon) < 60))];
  if (autoPick && all.length) return pickDest(all[0]);
  renderResults(all, all.length ? (failed ? 'Couldn’t reach place search, so showing stations and exit landmarks only.' : '') :
    (failed ? 'Couldn’t reach place search. Check your connection and try again, or paste a Google Maps link, or pick on the map.' : 'Not found. Homes and small buildings often aren’t on the map: search the road or area, paste a Google Maps link or coordinates, or pick on the map.'));
}
// Suggestions as you type: stations and exit landmarks at once, then places from Photon after a short pause.
// (Nominatim's rules do not allow type-ahead, so it is only used when you press Search.)
let typeTimer = null;
$('#q').addEventListener('input', e => {
  const q = e.target.value.trim(); clearTimeout(typeTimer); const seq = ++searchSeq; activeIdx = -1;
  if (q.length < 2) return renderResults([]);
  if (parseCoords(q)) return renderResults([], 'Location found. Press Search or Enter to use it.');
  const local = offlineSearch(q);
  renderResults(local, 'Looking for places…');
  typeTimer = setTimeout(async () => {
    let online = [];
    try { online = await photonSearch(q); } catch (err) { if (seq === searchSeq) renderResults(local, local.length ? '' : 'Press Search to look this up.'); return; }
    if (seq !== searchSeq) return;
    const all = [...local.slice(0, 3), ...online.filter(o => !local.some(l => hav(o.lat, o.lon, l.lat, l.lon) < 60)), ...local.slice(3)].slice(0, 8);
    renderResults(all, all.length ? '' : 'No suggestions yet. Press Search to look harder.');
  }, 280);
});
// Arrow keys move through the suggestions; Enter picks the highlighted one.
let activeIdx = -1;
$('#q').addEventListener('keydown', e => {
  const btns = [...document.querySelectorAll('#searchResults .result-item')];
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!btns.length) return; e.preventDefault();
    activeIdx = (activeIdx + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length;
    btns.forEach((b, i) => b.classList.toggle('active', i === activeIdx));
    btns[activeIdx].scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter' && activeIdx >= 0 && btns[activeIdx]) {
    e.preventDefault(); pickDest($('#searchResults')._items[activeIdx]);
  } else if (e.key === 'Escape') { renderResults([]); activeIdx = -1; }
});
$('#searchForm').addEventListener('submit', e => { e.preventDefault(); clearTimeout(typeTimer); activeIdx = -1; runSearch($('#q').value); });
$('#searchResults').addEventListener('click', e => { const b = e.target.closest('.result-item'); if (b) pickDest(b.parentElement._items[+b.dataset.i]); });
$('#tryChips').addEventListener('click', e => { const b = e.target.closest('[data-try]'); if (b) { $('#q').value = b.dataset.try; runSearch(b.dataset.try, true); } });
$('#recentChips').addEventListener('click', e => { const b = e.target.closest('[data-recent]'); if (b) pickDest((store('ew_recent') || [])[+b.dataset.recent]); });
$('#stepFree').addEventListener('change', e => { state.stepFree = e.target.checked; save(); });

function pickDest(d) {
  if (!d) return;
  const dest = { name: d.title || d.name || 'Dropped pin', lat: +d.lat, lon: +d.lon };
  const rec = (store('ew_recent') || []).filter(r => r.name !== dest.name);
  store('ew_recent', [dest, ...rec].slice(0, 5));
  state.dest = dest; state.result = null; state.journey = null; save();
  go('result');
}

/* ---------- Pick on map ---------- */
let pickPin = null, pickLL = null;
function showPick() {
  const m = makeMap('pickMap');
  setTimeout(() => m.invalidateSize(), 50);
  if (!m._pickBound) {
    m._pickBound = true;
    m.on('click', ev => {
      pickLL = ev.latlng;
      if (!pickPin) pickPin = L.marker(pickLL, { icon: destIcon() }).addTo(m); else pickPin.setLatLng(pickLL);
      const ok = inBLR(pickLL.lat, pickLL.lng);
      $('#pickConfirm').disabled = !ok;
      $('#pickHint').textContent = ok ? 'Got it. Tap “Find my exit”, or tap again to move the pin.' : 'That’s outside Bengaluru. Pick a point in the city.';
    });
  }
}
$('#pickConfirm').addEventListener('click', async () => {
  if (!pickLL) return;
  const btn = $('#pickConfirm'); btn.disabled = true; btn.textContent = 'Finding…';
  let name = 'Dropped pin';
  try {
    const r = await fetchJSON(`${NOMINATIM}/reverse?format=jsonv2&zoom=17&accept-language=en&lat=${pickLL.lat}&lon=${pickLL.lng}`, 5000);
    const a = r.address || {};
    name = r.name || [a.road, a.suburb || a.neighbourhood].filter(Boolean).join(', ') || name;
  } catch (e) { /* keep the generic name */ }
  btn.textContent = 'Find my exit';
  pickDest({ name, lat: pickLL.lat, lon: pickLL.lng });
});

/* ---------- Finding the exit ---------- */
async function walkRoute(e, dest) {
  const straight = hav(e.lat, e.lon, dest.lat, dest.lon);
  try {
    const r = await fetchJSON(`${OSRM_FOOT}/${e.lon},${e.lat};${dest.lon},${dest.lat}?overview=full&geometries=geojson`, 7000);
    const rt = r.routes && r.routes[0];
    if (!rt) throw new Error('no route');
    return { m: Math.max(rt.distance, straight), routed: true, geom: rt.geometry.coordinates.map(c => [c[1], c[0]]) };
  } catch (err) {
    return { m: straight * 1.3, routed: false, geom: null };
  }
}
async function computeResult(dest, stepFree) {
  let pool = EXITS;
  if (stepFree) pool = EXITS.filter(e => e.wheelchair === 'yes' || e.wheelchair === 'limited');
  const ranked = pool.map(e => ({ e, d: hav(e.lat, e.lon, dest.lat, dest.lon) })).sort((a, b) => a.d - b.d);
  const cands = ranked.slice(0, 5);
  const routes = await Promise.all(cands.map(c => walkRoute(c.e, dest)));
  const opts = cands.map((c, i) => ({ code: c.e.code, idx: c.e.idx, straight: c.d, ...routes[i] })).sort((a, b) => a.m - b.m);
  return { dest, stepFree: !!stepFree, best: opts[0], alts: opts.slice(1, 4), at: Date.now() };
}
function exitOf(o) {
  const s = ST[o.code];
  return o.idx >= 0 ? s.exits[o.idx] : { ref: '', label: '', lat: s.lat, lon: s.lon, wheelchair: '', pseudo: true };
}
// Short name for an exit: "Exit D", or for exits with no letter, its landmark.
const exitTitle = e => e.pseudo ? 'the station entrance' : e.ref ? `Exit ${e.ref}` : e.label ? `the ${e.label} exit` : 'the unmarked exit';
// Full phrase for sentences: "Exit D · Church Street Side".
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
const exitPhrase = e => e.ref && e.label ? `Exit ${e.ref} · ${e.label}` : exitTitle(e);
const pinTip = x => x.ref ? `Exit ${x.ref}${x.label ? ': ' + x.label : ''}` : (x.label ? x.label + ' exit' : 'Exit (no letter mapped)');

async function showResult() {
  const dest = state.dest;
  $('#destName').textContent = dest.name;
  const m = makeMap('resultMap');
  setMapTab($('#resultMapCard'), preferredTab());
  setGmap($('#gmapFrame'), gmapSrc(dest.lat, dest.lon));
  setTimeout(() => m.invalidateSize(), 50);
  if (!state.result || state.result.stepFree !== !!state.stepFree) {
    $('#loadingCard').hidden = false; $('#exitCard').innerHTML = ''; $('#altBox').innerHTML = ''; $('#journeyBox').hidden = true;
    m._ew.clearLayers(); L.marker([dest.lat, dest.lon], { icon: destIcon() }).addTo(m._ew); m._fit = null; m.setView([dest.lat, dest.lon], 15);
    const res = await computeResult(dest, state.stepFree);
    if (state.dest !== dest) return;
    state.result = res; save();
    $('#loadingCard').hidden = true;
  }
  renderResult();
}

function renderResult() {
  const r = state.result, o = r.best, s = ST[o.code], e = exitOf(o), dest = r.dest;
  const m = makeMap('resultMap'); m._ew.clearLayers();
  const path = o.geom || [[e.lat, e.lon], [dest.lat, dest.lon]];
  // Walking route: white casing under a solid green line, so it stands out on a busy street map.
  L.polyline(path, { color: '#fff', weight: 10, opacity: .95, lineCap: 'round', lineJoin: 'round' }).addTo(m._ew);
  L.polyline(path, { color: '#0A7B47', weight: 6, opacity: 1, lineCap: 'round', lineJoin: 'round', dashArray: o.geom ? null : '2 10' }).addTo(m._ew);
  // The station itself, lightly shaded, so riders see where the exits sit around it.
  L.circle([s.lat, s.lon], { radius: 60, color: '#0F2233', weight: 1, opacity: .5, fillColor: '#0F2233', fillOpacity: .08, interactive: false }).addTo(m._ew);
  s.exits.forEach((x, i) => {
    if (i === o.idx) return;
    const mk = L.marker([x.lat, x.lon], { icon: exitIcon(x.ref, true), title: pinTip(x) }).addTo(m._ew);
    mk.bindTooltip(pinTip(x) + ' · tap to use this exit');
    mk.on('click', () => chooseExit(o.code, i));
  });
  if (!s.exits.length) L.marker([s.lat, s.lon], { icon: stationIcon() }).addTo(m._ew);
  if (!e.pseudo) L.marker([e.lat, e.lon], { icon: bestExitIcon(e), zIndexOffset: 1000, title: exitPhrase(e), keyboard: false }).addTo(m._ew);
  L.marker([dest.lat, dest.lon], { icon: destIcon(dest.name), title: dest.name, zIndexOffset: 900, keyboard: false }).addTo(m._ew);
  m._fit = L.latLngBounds([...path, [s.lat, s.lon]]).pad(0.25);
  if (!$('#resultMap').hidden) m.fitBounds(m._fit, { maxZoom: 18 });
  setGmap($('#gmapFrame'), gmapSrc(dest.lat, dest.lon, e));
  $('#mapNote').innerHTML = `<span class="key"><i class="k-exit"></i>Your exit</span><span class="key"><i class="k-route"></i>Walk, ${esc(fmtDist(o.m))}</span><span class="key"><i class="k-other"></i>Other exits</span><span class="key"><i class="k-dest"></i>Destination</span>`;

  const wc = { yes: 'Step-free', limited: 'Partly step-free', no: 'Stairs only' }[e.wheelchair] || 'Not mapped';
  const label = e.label ? esc(e.label) : (e.pseudo ? 'No exits are mapped for this station yet' : 'No landmark name mapped');
  const far = o.m > FAR_WALK_M;
  $('#exitCard').innerHTML = `
    <article class="card exit-card">
      <p class="getoff">Get off at</p>
      <h2 class="station">${esc(shortName(s))}</h2>
      ${s.name !== shortName(s) ? `<p class="sub" style="font-size:14px">${esc(s.name)}</p>` : ''}
      <div class="lines">${s.lines.map(l => `<span class="line-pill"><span class="line-dot" style="background:${lineColor(l)}"></span>${esc(lineName(l))}</span>`).join('')}</div>
      <div class="sign" role="img" aria-label="${esc(exitTitle(e) + '. ' + (e.label || ''))}">
        <div class="letter"><small>${e.pseudo ? 'ENTRANCE' : 'EXIT'}</small>${esc(e.ref ? e.ref + ' →' : '→')}</div>
        <div class="label">${label}</div>
        <div class="label-sub">${e.alt && e.alt !== e.label ? esc(e.alt) : 'Walk ' + compassWord(bearing(e.lat, e.lon, dest.lat, dest.lon)) + ' after you come out'}</div>
      </div>
      <div class="facts">
        <div class="fact"><b>${fmtDist(o.m)}</b><span>${o.routed ? 'walk' : 'walk, estimated'}</span></div>
        <div class="fact"><b>${walkMin(o.m)} min</b><span>on foot</span></div>
        <div class="fact"><b style="font-size:16px;white-space:normal">${wc}</b><span>access</span></div>
      </div>
      ${e.note ? `<p class="warn">Note from mappers: ${esc(e.note)}</p>` : ''}
      ${far ? `<p class="warn">That’s a long walk. Consider an auto or bus from ${esc(exitTitle(e))}.</p>` : ''}
      ${r.stepFree ? '<p class="fine">Showing step-free exits only.</p>' : ''}
      <div class="actions">
        <a class="btn btn-exit" href="#walk">Walk-out Arrow</a>
        <a class="btn btn-ghost" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&origin=${e.lat},${e.lon}&destination=${dest.lat},${dest.lon}&travelmode=walking">Walking directions</a>
        <a class="btn btn-ghost" target="_blank" rel="noopener" href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${e.lat},${e.lon}">See the exit (Street View)</a>
      </div>
    </article>`;

  $('#altBox').innerHTML = r.alts.length ? `<div class="card alts"><h3>Other options</h3>${r.alts.map((a, i) => {
    const ae = exitOf(a);
    return `<button class="alt" data-alt="${i}"><span><span class="tag">${esc(ae.ref || '•')}</span>${esc(shortName(ST[a.code]))}${ae.label ? ' · ' + esc(ae.label) : ''}</span><span class="meta">${fmtDist(a.m)} · ${walkMin(a.m)} min</span></button>`;
  }).join('')}</div>` : '';
  renderJourney();
}
$('#altBox').addEventListener('click', e => {
  const b = e.target.closest('[data-alt]'); if (!b) return;
  const r = state.result, i = +b.dataset.alt;
  const a = r.alts[i]; r.alts[i] = r.best; r.best = a;
  r.alts.sort((x, y) => x.m - y.m); state.journey = null; save(); renderResult();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});
async function chooseExit(code, idx) {
  const r = state.result;
  if (r.best.code === code && r.best.idx === idx) return;
  const all = [r.best, ...r.alts];
  let o = all.find(x => x.code === code && x.idx === idx);
  if (!o) { const e = ST[code].exits[idx]; o = { code, idx, straight: hav(e.lat, e.lon, r.dest.lat, r.dest.lon), ...(await walkRoute(e, r.dest)) }; }
  r.alts = all.filter(x => x !== o).sort((x, y) => x.m - y.m).slice(0, 3); r.best = o; state.journey = null; save(); renderResult();
}

/* ---------- Journey: line changes from a start station ---------- */
function planJourney(from, to) {
  if (from === to) return null;
  const dist = {}, prev = {}, Q = [];
  const key = (c, l) => c + '|' + l;
  ST[from].lines.forEach(l => { dist[key(from, l)] = 0; Q.push([0, from, l]); });
  let endKey = null;
  while (Q.length) {
    Q.sort((a, b) => a[0] - b[0]);
    const [d, c, l] = Q.shift(); const k = key(c, l);
    if (d > dist[k]) continue;
    if (c === to) { endKey = k; break; }
    const seq = LINES[l].stations, i = seq.indexOf(c);
    const nb = [[seq[i - 1], l, 1], [seq[i + 1], l, 1], ...ST[c].lines.filter(x => x !== l).map(x => [c, x, TRANSFER_COST])];
    nb.forEach(([nc, nl, w]) => {
      if (!nc) return; const nk = key(nc, nl);
      if (dist[nk] === undefined || d + w < dist[nk]) { dist[nk] = d + w; prev[nk] = k; Q.push([d + w, nc, nl]); }
    });
  }
  if (!endKey) return null;
  const path = []; for (let k = endKey; k; k = prev[k]) { const [c, l] = k.split('|'); path.unshift({ code: c, line: l }); }
  const legs = [];
  path.forEach(p => {
    const last = legs[legs.length - 1];
    if (last && last.line === p.line) last.stations.push(p.code);
    else legs.push({ line: p.line, stations: [p.code] });
  });
  const clean = legs.filter(l => l.stations.length > 1);
  clean.forEach(l => { const seq = LINES[l.line].stations, fwd = seq.indexOf(l.stations[1]) > seq.indexOf(l.stations[0]); l.towards = termName(l.line, fwd); l.pf = platformOf(l.line, l.stations[0], fwd); });
  return { from, to, legs: clean };
}
function stopsOf(j) {
  const out = [];
  j.legs.forEach((leg, li) => leg.stations.forEach((c, i) => {
    if (li > 0 && i === 0) { out[out.length - 1].change = { line: leg.line, towards: leg.towards, pf: leg.pf }; return; }
    out.push({ code: c, line: leg.line });
  }));
  return out;
}
function renderJourney() {
  const box = $('#journeyBox'); box.hidden = false;
  const to = state.result.best.code;
  const opts = DATA.stations.slice().sort((a, b) => shortName(a).localeCompare(shortName(b)))
    .map(s => `<option value="${esc(s.code)}"${state.from === s.code ? ' selected' : ''}>${esc(shortName(s))}</option>`).join('');
  let body = '';
  if (state.from) {
    const j = planJourney(state.from, to);
    if (!j) body = `<p class="sub" style="margin-top:12px">You’re already at ${esc(shortName(ST[to]))}. Head straight for ${esc(exitTitle(exitOf(state.result.best)))}.</p>`;
    else {
      state.journey = j; save();
      const nStops = j.legs.reduce((n, l) => n + l.stations.length - 1, 0);
      const hasPf = j.legs.some(l => l.pf);
      body = `<p class="journey-sum">${nStops} stop${nStops > 1 ? 's' : ''}${j.legs.length > 1 ? ', ' + (j.legs.length - 1) + ' change' + (j.legs.length > 2 ? 's' : '') : ', no changes'}</p>
        <ol class="legs">${j.legs.map((l, i) => `
        <li class="leg${i > 0 ? ' change' : ''}" style="--c:${lineColor(l.line)}">
          <div class="leg-head"><b>${i === 0 ? 'Board at' : 'Change at'} ${esc(shortName(ST[l.stations[0]]))}</b>${l.pf ? `<span class="pf">${esc(pfText(l.pf))}</span>` : ''}</div>
          <span>${i === 0 ? '' : 'Go to ' + (l.pf ? esc(pfText(l.pf)) + ' for ' : '')}${i === 0 ? 'The' : 'the'} ${esc(lineName(l.line))} towards ${esc(l.towards)}, ${l.stations.length - 1} stop${l.stations.length > 2 ? 's' : ''}</span></li>`).join('')}
        <li class="leg end" style="--c:${lineColor(j.legs[j.legs.length - 1].line)}"><div class="leg-head"><b>Get off at ${esc(shortName(ST[to]))}</b></div><span>Take ${esc(exitPhrase(exitOf(state.result.best)))}</span></li></ol>
        ${hasPf ? '<p class="fine">Platform numbers come from the open BMRCL timetable. If the station signs say otherwise, follow the signs.</p>' : ''}
        <div class="actions"><a class="btn btn-primary" href="#ride">Start ride with Next Stop Buzz</a></div>`;
    }
  }
  box.className = 'card journey';
  box.innerHTML = `<h3>Where are you starting?</h3>
    <div class="from-row"><label for="fromSel" class="sr">Starting station</label>
      <select id="fromSel"><option value="">Choose your starting station</option>${opts}</select>
      <button id="fromGps" class="btn btn-ghost">Nearest to me</button></div>${body}`;
}
$('#journeyBox').addEventListener('change', e => { if (e.target.id === 'fromSel') { state.from = e.target.value || null; state.journey = null; save(); renderJourney(); } });
$('#journeyBox').addEventListener('click', e => {
  if (e.target.id !== 'fromGps') return;
  if (!navigator.geolocation) return toast('Location is not available on this device.');
  e.target.textContent = 'Locating…';
  navigator.geolocation.getCurrentPosition(p => {
    const { latitude: la, longitude: lo } = p.coords;
    const near = DATA.stations.map(s => ({ s, d: hav(la, lo, s.lat, s.lon) })).sort((a, b) => a.d - b.d)[0];
    state.from = near.s.code; state.journey = null; save(); renderJourney();
    toast(`Nearest station: ${shortName(near.s)}, ${fmtDist(near.d)} away`);
  }, () => { e.target.textContent = 'Nearest to me'; toast('Couldn’t get your location. Choose your station from the list.'); }, { enableHighAccuracy: true, timeout: 10000 });
});

/* ---------- Ride mode: Next Stop Buzz ---------- */
let ride = { idx: 0, timer: null, watch: null, wake: null, audio: null, buzzed: {} };
function showRide() {
  if (!state.journey) { toast('Choose your starting station first.'); return go('result'); }
  ride.idx = 0; ride.buzzed = {};
  $('#rideAlert').hidden = true;
  $('#rideTitle').textContent = 'To ' + shortName(ST[state.journey.to]);
  renderRide();
}
function renderRide() {
  const stops = stopsOf(state.journey), n = stops.length, e = exitOf(state.result.best);
  const left = n - 1 - ride.idx;
  $('#rideCount').textContent = left > 0 ? `${left} stop${left > 1 ? 's' : ''} to go` : 'You’ve arrived';
  $('#rideStatus').textContent = left > 0 ? `Get off at ${shortName(ST[state.journey.to])} and take ${exitTitle(e)}.` : `Take ${exitPhrase(e)}.`;
  $('#rideStops').innerHTML = stops.map((s, i) => `<li class="stop${i < ride.idx ? ' passed' : ''}${i === ride.idx ? ' here' : ''}${i === n - 1 ? ' last' : ''}" style="--c:${lineColor(s.line)}">
    <b>${esc(shortName(ST[s.code]))}</b>${s.change ? `<span class="chg">Change: ${s.change.pf ? `<b class="pf">${esc(pfText(s.change.pf))}</b> ` : ''}${esc(lineName(s.change.line))} towards ${esc(s.change.towards)}</span>` : ''}${i === n - 1 ? `<span class="chg" style="color:var(--exit)">${esc(exitPhrase(e))}</span>` : ''}</li>`).join('');
  const here = $('#rideStops .here'); if (here && ride.timer) here.scrollIntoView({ block: 'center', behavior: 'smooth' });
  checkBuzz(stops);
}
function beep() {
  try {
    ride.audio = ride.audio || new (window.AudioContext || window.webkitAudioContext)();
    const ctx = ride.audio, t = ctx.currentTime;
    [0, .35, .7].forEach(dt => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; g.gain.setValueAtTime(.0001, t + dt); g.gain.exponentialRampToValueAtTime(.3, t + dt + .02); g.gain.exponentialRampToValueAtTime(.0001, t + dt + .25);
      o.connect(g).connect(ctx.destination); o.start(t + dt); o.stop(t + dt + .3);
    });
  } catch (e) { /* sound not available */ }
}
function buzz(msg, key) {
  if (ride.buzzed[key]) return; ride.buzzed[key] = true;
  const a = $('#rideAlert'); a.textContent = msg; a.hidden = false;
  a.style.animation = 'none'; void a.offsetWidth; a.style.animation = '';
  if (navigator.vibrate) navigator.vibrate([400, 150, 400, 150, 700]);
  beep();
  try { if ('Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) navigator.serviceWorker.ready.then(r => r.showNotification('ExitWise', { body: msg, tag: 'exitwise-ride' })); } catch (e) { /* ignore */ }
}
function checkBuzz(stops) {
  const n = stops.length, e = exitOf(state.result.best), here = stops[ride.idx];
  if (ride.idx === n - 1) {
    buzz(`You’re at ${shortName(ST[here.code])}. Take ${exitPhrase(e)}.`, 'arrived');
    stopRide();
    $('#rideAlert').insertAdjacentHTML('beforeend', '<div class="actions" style="margin-top:12px"><a class="btn btn-ghost" style="background:#fff" href="#walk">Open the Walk-out Arrow</a></div>');
  } else if (ride.idx === n - 2) buzz(`Next stop is yours: ${shortName(ST[stops[n - 1].code])}. Get ready for ${exitTitle(e)}.`, 'next');
  else if (here.change) buzz(`Change here. ${here.change.pf ? 'Go to ' + pfText(here.change.pf) + ' for' : 'Take'} the ${lineName(here.change.line)}, towards ${here.change.towards}.`, 'chg' + ride.idx);
  else if (stops[ride.idx + 1] && stops[ride.idx + 1].change) buzz(`Next stop: ${shortName(ST[stops[ride.idx + 1].code])}. Change trains there${stops[ride.idx + 1].change.pf ? ', at ' + pfText(stops[ride.idx + 1].change.pf) : ''}.`, 'prechg' + ride.idx);
}
function armRide() {
  $('#rideLive').hidden = true; $('#rideDemo').hidden = true; $('#rideStop').hidden = false;
  try { navigator.wakeLock && navigator.wakeLock.request('screen').then(l => { ride.wake = l; }).catch(() => {}); } catch (e) { /* ignore */ }
  beep(); // unlocks audio on iPhone, which needs a tap first
}
function stopRide() {
  clearInterval(ride.timer); ride.timer = null;
  if (ride.watch != null && navigator.geolocation) navigator.geolocation.clearWatch(ride.watch);
  ride.watch = null;
  try { ride.wake && ride.wake.release(); } catch (e) { /* ignore */ }
  ride.wake = null;
  $('#rideLive').hidden = false; $('#rideDemo').hidden = false; $('#rideStop').hidden = true;
}
$('#rideDemo').addEventListener('click', () => {
  armRide(); ride.idx = 0; ride.buzzed = {}; $('#rideAlert').hidden = true; renderRide();
  ride.timer = setInterval(() => { const n = stopsOf(state.journey).length; if (ride.idx < n - 1) { ride.idx++; renderRide(); } }, 2200);
});
$('#rideLive').addEventListener('click', () => {
  if (!navigator.geolocation) return toast('Location is not available on this device. Try the demo ride.');
  armRide();
  try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch (e) { /* ignore */ }
  $('#rideStatus').textContent = 'Tracking your position…';
  ride.watch = navigator.geolocation.watchPosition(p => {
    const stops = stopsOf(state.journey);
    const { latitude: la, longitude: lo } = p.coords;
    let bestI = -1, bestD = Infinity;
    stops.forEach((s, i) => { if (i < ride.idx) return; const d = hav(la, lo, ST[s.code].lat, ST[s.code].lon); if (d < bestD) { bestD = d; bestI = i; } });
    if (bestI >= 0 && bestD < NEAR_STOP_M && bestI !== ride.idx) { ride.idx = bestI; renderRide(); }
  }, () => { toast('Couldn’t read your location. Allow location access, or use the demo ride.'); stopRide(); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
});
$('#rideStop').addEventListener('click', () => stopRide());

/* ---------- Walk-out Arrow ---------- */
let walk = { watch: null, pos: null, heading: null, onOri: null };
function showWalk() {
  const d = state.result.dest, e = exitOf(state.result.best);
  walk.pos = { lat: e.lat, lon: e.lon }; walk.heading = null;
  $('#walkDest').textContent = d.name;
  $('#walkMaps').href = `https://www.google.com/maps/dir/?api=1&destination=${d.lat},${d.lon}&travelmode=walking`;
  $('#walkStart').hidden = false;
  updateWalk();
  $('#walkHint').textContent = `${cap('From ' + exitTitle(e))}, head ${compassWord(bearing(e.lat, e.lon, d.lat, d.lon))}. Tap Start to point the arrow with your phone’s compass.`;
}
function updateWalk() {
  const d = state.result.dest, p = walk.pos;
  const dist = hav(p.lat, p.lon, d.lat, d.lon), b = bearing(p.lat, p.lon, d.lat, d.lon);
  const arrow = $('#walkArrow'), rose = $('#walkRose');
  if (dist < 25) {
    arrow.classList.add('arrived'); arrow.style.transform = 'none';
    $('#walkDist').textContent = 'You’re here'; $('#walkHint').textContent = `You’ve reached ${d.name}.`;
    return;
  }
  arrow.classList.remove('arrived');
  $('#walkDist').textContent = fmtDist(dist);
  if (walk.heading == null) { rose.style.transform = 'none'; arrow.style.transform = `rotate(${b}deg)`; }
  else { rose.style.transform = `rotate(${-walk.heading}deg)`; arrow.style.transform = `rotate(${b - walk.heading}deg)`; }
  if (walk.watch != null) $('#walkHint').textContent = walk.heading == null
    ? `No compass reading, so north is up. Head ${compassWord(b)}, about ${walkMin(dist)} min.`
    : `Follow the arrow, about ${walkMin(dist)} min.`;
}
function onOrientation(ev) {
  let h = null;
  if (typeof ev.webkitCompassHeading === 'number') h = ev.webkitCompassHeading;
  else if (ev.absolute && typeof ev.alpha === 'number') h = 360 - ev.alpha;
  if (h == null) return;
  const so = (screen.orientation && screen.orientation.angle) || 0;
  walk.heading = (h + so + 360) % 360; updateWalk();
}
$('#walkStart').addEventListener('click', async () => {
  try {
    if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission(); if (r !== 'granted') toast('Compass not allowed. North is up instead.');
    }
  } catch (e) { /* iOS refuses outside a tap; fall back to north-up */ }
  walk.onOri = onOrientation;
  window.addEventListener('deviceorientationabsolute', walk.onOri);
  window.addEventListener('deviceorientation', walk.onOri);
  if (navigator.geolocation) {
    walk.watch = navigator.geolocation.watchPosition(p => { walk.pos = { lat: p.coords.latitude, lon: p.coords.longitude }; updateWalk(); },
      () => toast('Couldn’t read your location. The arrow points from your exit.'), { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 });
  }
  if (walk.watch == null) walk.watch = -1;
  $('#walkStart').hidden = true; updateWalk();
});
function stopWalk() {
  if (walk.watch != null && walk.watch >= 0 && navigator.geolocation) navigator.geolocation.clearWatch(walk.watch);
  walk.watch = null;
  if (walk.onOri) { window.removeEventListener('deviceorientationabsolute', walk.onOri); window.removeEventListener('deviceorientation', walk.onOri); walk.onOri = null; }
}

/* ---------- Stations ---------- */
let stTab = 'PURPLE';
function showStations() {
  const nEx = EXITS.filter(e => e.idx >= 0).length;
  $('#stationsSummary').textContent = `${DATA.stations.length} stations and ${nEx} mapped exits on the ${DATA.lines.map(l => l.name).join(', ')}.`;
  $('#lineTabs').innerHTML = DATA.lines.map(l => `<button class="tab" role="tab" data-tab="${esc(l.id)}" aria-selected="${l.id === stTab}"><span class="line-dot" style="background:${l.color}"></span> ${esc(l.name)}</button>`).join('');
  renderStationList();
}
function renderStationList() {
  const f = norm($('#stFilter').value);
  let rows;
  if (f) rows = DATA.stations.filter(s => norm([s.name, shortName(s), s.alt, ...(ALIASES[s.name] || [])].join(' ')).includes(f)).map(s => ({ s, c: lineColor(s.lines[0]) }));
  else rows = LINES[stTab].stations.map(c => ({ s: ST[c], c: LINES[stTab].color }));
  $('#lineTabs').hidden = !!f;
  $('#stationList').innerHTML = rows.length ? rows.map(({ s, c }) => `<li style="--c:${c}"><a href="#station-${esc(s.code)}"><span>${esc(shortName(s))}${s.lines.length > 1 ? ' <small class="sub">· interchange</small>' : ''}</span><span class="cnt">${s.exits.length ? s.exits.length + ' exit' + (s.exits.length > 1 ? 's' : '') : 'exits not mapped'}</span></a></li>`).join('')
    : '<li style="--c:transparent"><p class="sub" style="padding:12px 0">No station matches that name.</p></li>';
}
$('#lineTabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { stTab = b.dataset.tab; showStations(); } });
$('#stFilter').addEventListener('input', renderStationList);

function showStation(code) {
  const s = ST[code]; if (!s) return go('stations');
  $('#stName').textContent = shortName(s);
  $('#stSub').innerHTML = [s.name !== shortName(s) ? esc(s.name) : '', s.kn ? esc(s.kn) : '', s.lines.map(l => `<span class="line-pill"><span class="line-dot" style="background:${lineColor(l)}"></span>${esc(lineName(l))}</span>`).join(' ')].filter(Boolean).join(' · ');
  $('#stExits').innerHTML = s.exits.length ? s.exits.map(e => `<li><span class="tag">${esc(e.ref || '•')}</span><span><b>${esc(e.label || 'No landmark name mapped')}</b>${e.alt && e.alt !== e.label ? ' · ' + esc(e.alt) : ''}</span>
    <small>${esc({ yes: 'Step-free', limited: 'Partly step-free', no: 'Stairs only' }[e.wheelchair] || 'Access not mapped')}${e.note ? ' · ' + esc(e.note) : ''} · <a target="_blank" rel="noopener" href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${e.lat},${e.lon}">Street View</a></small></li>`).join('')
    : '<li><span class="tag">?</span><span>No exits are mapped for this station yet.</span><small>You can add them on OpenStreetMap as railway=subway_entrance.</small></li>';
  setMapTab($('#stationMapCard'), preferredTab());
  setGmap($('#stGmapFrame'), gmapSrc(s.lat, s.lon));
  // Platforms at this station, by line and direction
  $('#stPlatforms').innerHTML = s.lines.map(l => {
    const L1 = LINES[l], rows = [[true, termName(l, true)], [false, termName(l, false)]]
      .filter(([f, t]) => platformOf(l, code, f) && t !== shortName(s));
    return rows.map(([f, t]) => `<li style="--c:${lineColor(l)}"><span class="pf">${esc(pfText(platformOf(l, code, f)))}</span><span>${esc(L1.name)} towards <b>${esc(t)}</b></span></li>`).join('');
  }).join('');
  $('#stPlatformsWrap').hidden = !$('#stPlatforms').innerHTML;
  const m = makeMap('stationMap'); setTimeout(() => m.invalidateSize(), 50);
  m._ew.clearLayers();
  L.marker([s.lat, s.lon], { icon: stationIcon() }).addTo(m._ew).bindTooltip(shortName(s));
  s.exits.forEach(e => L.marker([e.lat, e.lon], { icon: exitIcon(e.ref) }).addTo(m._ew).bindTooltip(pinTip(e)));
  const pts = [[s.lat, s.lon], ...s.exits.map(e => [e.lat, e.lon])];
  m._fit = pts.length > 1 ? L.latLngBounds(pts).pad(0.4) : L.latLngBounds([pts[0], pts[0]]).pad(0.002);
  if (pts.length > 1) m.fitBounds(m._fit, { maxZoom: 18 }); else m.setView(pts[0], 17);
}

function showAbout() {
  $('#aboutCoverage').textContent = `${DATA.stations.length} stations on the ${DATA.lines.map(l => l.name).join(', ')}, with ${EXITS.filter(e => e.idx >= 0).length} mapped exits. Data as of ${DATA.updated}.`;
}

/* ---------- Start ---------- */
fetch('data/metro.json').then(r => r.json()).then(d => { prepare(d); route(); })
  .catch(() => { document.getElementById('app').innerHTML = '<div class="wrap"><h1>Couldn’t load station data</h1><p class="sub">Check your connection and reload the page.</p></div>'; });

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
})();
