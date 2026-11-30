(function () {
  if (typeof PLACES === 'undefined') {
    document.addEventListener('DOMContentLoaded', function () {
      var m = document.createElement('div');
      m.setAttribute('role', 'alert');
      m.style.cssText = 'position:fixed;inset:auto 1rem 1rem 1rem;z-index:99999;background:#b3261e;color:#fff;padding:1rem;border-radius:12px;font:600 16px system-ui';
      m.textContent = 'NepalEpedia: data.js was not found. Upload data.js to the same folder as index.html (file names are case-sensitive), or use the single-file version.';
      document.body.appendChild(m);
    });
    return;
  }
})();
/* =====================================================================
   NepalEpedia - application logic (no build step, no dependencies besides Leaflet)
   Data lives in data.js (PLACES). Paragraph placeholders live in index.html.
   ===================================================================== */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); };
  var root = document.documentElement;

  /* ---------- categories (layers) ---------- */
  var CATS = {
    Peak:      { label: 'Peaks',            emoji: '⛰️', color: '#6d4aa8' },
    Trek:      { label: 'Treks & trails',   emoji: '🥾', color: '#b34a0f' },
    Lake:      { label: 'Lakes',            emoji: '💧', color: '#1565a8' },
    Wildlife:  { label: 'Parks & wildlife', emoji: '🦏', color: '#2e7d32' },
    Nature:    { label: 'Nature & rivers',  emoji: '🌿', color: '#4a7c1f' },
    Adventure: { label: 'Adventure',        emoji: '🚣', color: '#c2185b' },
    Religious: { label: 'Religious sites',  emoji: '🛕', color: '#b07400' },
    UNESCO:    { label: 'UNESCO heritage',  emoji: '🏛️', color: '#00707f' },
    Heritage:  { label: 'Heritage & forts', emoji: '🏰', color: '#7b5a4a' },
    Cultural:  { label: 'Culture & towns',  emoji: '🏘️', color: '#455a64' },
    Viewpoint: { label: 'Viewpoints',       emoji: '🔭', color: '#3949ab' },
    City:      { label: 'Cities',           emoji: '🏙️', color: '#263238' }
  };
  var CAT_KEYS = Object.keys(CATS);
  var TYPE_LABEL = { D: 'District', M: 'Metropolitan city', S: 'Sub-metropolitan city' };
  var CONF_LABEL = { H: 'High', M: 'Medium', L: 'Approximate' };
  var CONF_HELP = { H: 'Well-known landmark; reliable to a few hundred metres.', M: 'Correct place; pin may be about 1–3 km off.', L: 'Lesser-known site; pin marks the general area only.' };
  var PROVINCES = ['Koshi', 'Madhesh', 'Bagmati', 'Gandaki', 'Lumbini', 'Karnali', 'Sudurpashchim'];

  /* ---------- rows (one per place per area) ---------- */
  var PLACE_BY_ID = {};
  var ROWS = [];
  var UNITS = {};
  PLACES.forEach(function (p) {
    PLACE_BY_ID[p.id] = p;
    p.in.forEach(function (m) {
      ROWS.push({ p: p, type: m[0], unit: m[1], prov: m[2], ukey: m[0] + '|' + m[1] });
      UNITS[m[0] + '|' + m[1]] = { type: m[0], unit: m[1], prov: m[2] };
    });
  });

  var state = {
    cats: new Set(CAT_KEYS), conf: new Set(['H', 'M', 'L']),
    q: '', scope: 'all', prov: 'all', unit: 'all',
    cluster: true, size: 50, shown: 50, sortKey: 'n', sortDir: 1
  };

  /* ---------- persistence (preferences only) ---------- */
  function store(k, v) { try { localStorage.setItem('nep-' + k, JSON.stringify(v)); } catch (e) {} }
  function load(k, d) { try { var v = localStorage.getItem('nep-' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }

  /* ---------- theme + accessibility ---------- */
  var manualBase = false;
  function setTheme(t, save) {
    root.setAttribute('data-theme', t);
    var dark = t === 'dark';
    $('#theme-ico').textContent = dark ? '☀️' : '🌙';
    $('#theme-txt').textContent = dark ? 'Day mode' : 'Night mode';
    $('#theme-btn').setAttribute('aria-label', dark ? 'Switch to day mode' : 'Switch to night mode');
    if (save) store('theme', t);
    if (map && !manualBase) setBase(dark ? 'dark' : 'street');
  }
  var a11y = load('a11y', { scale: 100, hc: false, dys: false, ul: false, rm: false });
  function applyA11y() {
    root.style.fontSize = a11y.scale + '%';
    root.classList.toggle('hc', !!a11y.hc);
    root.classList.toggle('dys', !!a11y.dys);
    root.classList.toggle('ul', !!a11y.ul);
    root.classList.toggle('rm', !!a11y.rm);
    $('#opt-hc').checked = !!a11y.hc; $('#opt-dys').checked = !!a11y.dys; $('#opt-ul').checked = !!a11y.ul; $('#opt-rm').checked = !!a11y.rm;
    store('a11y', a11y);
  }
  var prefersDark = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
  if (window.matchMedia && matchMedia('(prefers-contrast: more)').matches && load('a11y', null) === null) a11y.hc = true;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches && load('a11y', null) === null) a11y.rm = true;
  var initialTheme = load('theme', prefersDark ? 'dark' : 'light');

  /* ---------- map ---------- */
  var map = null, baseLayers = {}, currentBase = null, trails = null, clusterGroup = null, plainGroup = null, focusLayer = null, markers = {}, iconCache = {};
  var NEPAL_BOUNDS = [[26.3, 80.0], [30.5, 88.3]];

  function icon(cat) {
    if (!iconCache[cat]) {
      var c = CATS[cat];
      iconCache[cat] = L.divIcon({ className: 'pin-wrap', html: '<span class="pin" style="--c:' + c.color + '" aria-hidden="true">' + c.emoji + '</span>', iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -14] });
    }
    return iconCache[cat];
  }
  function whereText(p) {
    return p.in.map(function (m) { return esc(m[1]) + ' <small>(' + TYPE_LABEL[m[0]] + ')</small>'; }).join(', ');
  }
  function popupHtml(p) {
    var c = CATS[p.c];
    return '<h3>' + esc(p.n) + '</h3><span class="badge" style="--c:' + c.color + '">' + c.emoji + ' ' + esc(c.label) + '</span>' +
      '<p style="margin:.5rem 0 .3rem"><strong>In:</strong> ' + whereText(p) + '</p>' +
      '<p style="margin:0 0 .5rem"><small>Pin accuracy: ' + CONF_LABEL[p.cf] + '</small></p>' +
      '<button class="btn small" type="button" data-info="' + esc(p.id) + '">Details</button>';
  }
  function setBase(key) {
    if (!map || !baseLayers[key]) return;
    if (currentBase && map.hasLayer(baseLayers[currentBase])) map.removeLayer(baseLayers[currentBase]);
    baseLayers[key].addTo(map); currentBase = key;
    $('#f-base').value = key;
    setTimeout(function () { map.invalidateSize(); }, 50);
  }
  function initMap() {
    var holder = $('#nepal-map');
    if (typeof L === 'undefined') { $('#map-fallback').innerHTML = '<p>The map library could not be loaded (offline?). Use the table below to explore all places.</p>'; return; }
    holder.innerHTML = '';
    map = L.map(holder, { zoomControl: true, minZoom: 5, maxZoom: 18, worldCopyJump: false, maxBounds: [[20, 70], [36, 96]], maxBoundsViscosity: .6 }).fitBounds(NEPAL_BOUNDS);
    var osm = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
    baseLayers.street = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: osm });
    baseLayers.topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, subdomains: 'abc', attribution: osm + ', SRTM | © <a href="https://opentopomap.org">OpenTopoMap</a>' });
    baseLayers.sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: 'Tiles © Esri, Maxar, Earthstar Geographics' });
    baseLayers.dark = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'night-tiles', attribution: osm });
    Object.keys(baseLayers).forEach(function (k) { var errs = 0; baseLayers[k].on('tileerror', function () { if (++errs === 8) announce('Some map tiles are not loading. Check your connection or try another base map.'); }); });
    trails = L.tileLayer('https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png', { maxZoom: 18, opacity: .85, attribution: '© <a href="https://hiking.waymarkedtrails.org">Waymarked Trails</a>' });
    setBase(root.getAttribute('data-theme') === 'dark' ? 'dark' : 'street');

    plainGroup = L.layerGroup();
    clusterGroup = (L.markerClusterGroup) ? L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 45, chunkedLoading: true }) : null;
    PLACES.forEach(function (p) {
      var mk = L.marker([p.la, p.lo], { icon: icon(p.c), title: p.n + ' – ' + CATS[p.c].label, alt: p.n, keyboard: true, riseOnHover: true });
      mk.bindPopup(function () { return popupHtml(p); }, { maxWidth: 300 });
      markers[p.id] = mk;
    });
    map.on('popupopen', function (e) {
      var b = e.popup.getElement().querySelector('[data-info]');
      if (b) b.addEventListener('click', function () { openDetail(b.getAttribute('data-info')); });
    });
    map.on('locationfound', function (e) {
      L.circle(e.latlng, { radius: e.accuracy, color: '#1565a8', weight: 1 }).addTo(map);
      L.circleMarker(e.latlng, { radius: 7, color: '#fff', weight: 2, fillColor: '#1565a8', fillOpacity: 1 }).addTo(map).bindPopup('You are here (approx.)');
      announce('Your location was found and is shown on the map.');
    });
    map.on('locationerror', function () { announce('Could not get your location. Check your browser permission.'); });
  }

  /* ---------- filtering ---------- */
  function rowPass(r) {
    var p = r.p;
    if (!state.cats.has(p.c) || !state.conf.has(p.cf)) return false;
    if (state.scope !== 'all' && r.type !== state.scope) return false;
    if (state.prov !== 'all' && r.prov !== state.prov) return false;
    if (state.unit !== 'all' && r.ukey !== state.unit) return false;
    if (state.q) {
      var hay = (p.n + ' ' + r.unit + ' ' + r.prov + ' ' + CATS[p.c].label + ' ' + p.c).toLowerCase();
      var terms = state.q.toLowerCase().split(/\s+/).filter(Boolean);
      for (var i = 0; i < terms.length; i++) if (hay.indexOf(terms[i]) === -1) return false;
    }
    return true;
  }
  var filtered = [];
  function refreshUnitSelect() {
    var sel = $('#f-unit'), keep = state.unit;
    var list = Object.keys(UNITS).map(function (k) { return { key: k, u: UNITS[k] }; }).filter(function (o) {
      return (state.scope === 'all' || o.u.type === state.scope) && (state.prov === 'all' || o.u.prov === state.prov);
    });
    var groups = { D: [], M: [], S: [] };
    list.forEach(function (o) { groups[o.u.type].push(o); });
    var html = '<option value="all">All districts &amp; cities</option>';
    ['D', 'M', 'S'].forEach(function (t) {
      if (!groups[t].length) return;
      groups[t].sort(function (a, b) { return a.u.unit.localeCompare(b.u.unit); });
      html += '<optgroup label="' + TYPE_LABEL[t] + 's">' + groups[t].map(function (o) { return '<option value="' + esc(o.key) + '">' + esc(o.u.unit) + '</option>'; }).join('') + '</optgroup>';
    });
    sel.innerHTML = html;
    if (list.some(function (o) { return o.key === keep; })) sel.value = keep; else { sel.value = 'all'; state.unit = 'all'; }
  }
  function announce(msg) { $('#count').textContent = msg; }

  function update(opts) {
    opts = opts || {};
    filtered = ROWS.filter(rowPass);
    var ids = {}, n = 0;
    filtered.forEach(function (r) { if (!ids[r.p.id]) { ids[r.p.id] = 1; n++; } });
    announce(n + ' place' + (n === 1 ? '' : 's') + ' shown on the map · ' + filtered.length + ' table row' + (filtered.length === 1 ? '' : 's'));
    if (map) {
      clusterGroup && clusterGroup.clearLayers(); plainGroup.clearLayers();
      var target = (state.cluster && clusterGroup) ? clusterGroup : plainGroup;
      [clusterGroup, plainGroup].forEach(function (g) { if (g && map.hasLayer(g) && g !== target) map.removeLayer(g); });
      var arr = Object.keys(ids).map(function (id) { return markers[id]; });
      if (target === clusterGroup) clusterGroup.addLayers(arr); else arr.forEach(function (m) { m.addTo(plainGroup); });
      if (!map.hasLayer(target)) target.addTo(map);
      if (opts.zoom && arr.length) zoomTo(arr);
    }
    state.shown = state.size;
    renderTable();
  }
  function zoomTo(arr) {
    var b = L.latLngBounds(arr.map(function (m) { return m.getLatLng(); }));
    if (arr.length === 1) map.setView(b.getCenter(), 11); else map.fitBounds(b.pad(.15), { maxZoom: 11 });
  }

  /* ---------- table ---------- */
  var COLS = [
    { k: 'n', t: 'Place' }, { k: 'c', t: 'Category' }, { k: 'unit', t: 'District / city' }, { k: 'type', t: 'Area type' },
    { k: 'prov', t: 'Province' }, { k: 'la', t: 'Lat' }, { k: 'lo', t: 'Lon' }, { k: 'cf', t: 'Pin accuracy' }
  ];
  function val(r, k) {
    if (k === 'n' || k === 'la' || k === 'lo' || k === 'cf') return r.p[k];
    if (k === 'c') return CATS[r.p.c].label;
    if (k === 'type') return TYPE_LABEL[r.type];
    return r[k];
  }
  function buildHead() {
    $('#thead').innerHTML = COLS.map(function (c) {
      return '<th scope="col" aria-sort="none"><button type="button" data-sort="' + c.k + '">' + c.t + ' <span aria-hidden="true" class="arr">↕</span></button></th>';
    }).join('') + '<th scope="col">Actions</th>';
  }
  function renderTable() {
    var k = state.sortKey, d = state.sortDir;
    var rows = filtered.slice().sort(function (a, b) {
      var x = val(a, k), y = val(b, k);
      var r = (typeof x === 'number') ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true });
      return (r || a.p.n.localeCompare(b.p.n)) * d;
    });
    $$('#thead th').forEach(function (th) {
      var b = $('button', th); if (!b) return;
      var on = b.getAttribute('data-sort') === k;
      th.setAttribute('aria-sort', on ? (d === 1 ? 'ascending' : 'descending') : 'none');
      $('.arr', b).textContent = on ? (d === 1 ? '▲' : '▼') : '↕';
    });
    var vis = rows.slice(0, state.shown);
    $('#tbody').innerHTML = vis.map(function (r) {
      var p = r.p, c = CATS[p.c];
      return '<tr><th scope="row" style="font-weight:700">' + esc(p.n) + '</th>' +
        '<td><span class="catcell"><span aria-hidden="true">' + c.emoji + '</span>' + esc(c.label) + '</span></td>' +
        '<td>' + esc(r.unit) + '</td><td>' + TYPE_LABEL[r.type] + '</td><td>' + esc(r.prov) + '</td>' +
        '<td>' + p.la.toFixed(4) + '</td><td>' + p.lo.toFixed(4) + '</td>' +
        '<td><span class="cf ' + p.cf + '" title="' + esc(CONF_HELP[p.cf]) + '">' + CONF_LABEL[p.cf] + '</span></td>' +
        '<td><div class="row" style="flex-wrap:nowrap"><button class="btn small" type="button" data-act="map" data-id="' + esc(p.id) + '">Map</button>' +
        '<button class="btn small" type="button" data-act="info" data-id="' + esc(p.id) + '">Details</button></div></td></tr>';
    }).join('') || '<tr><td colspan="9">No places match the current filters.</td></tr>';
    $('#tbl-cap').textContent = 'Places (' + rows.length + ' rows' + (rows.length > vis.length ? ', showing ' + vis.length : '') + ')';
    $('#more').hidden = rows.length <= vis.length;
  }

  /* ---------- details dialog ---------- */
  var lastOpener = null;
  function openDetail(id) {
    var p = PLACE_BY_ID[id]; if (!p) return;
    var c = CATS[p.c];
    $('#d-title').textContent = p.n;
    var cat = $('#d-cat'); cat.textContent = c.emoji + ' ' + c.label; cat.style.setProperty('--c', c.color);
    var meta = '<dt>Located in</dt><dd>' + whereText(p) + '</dd>' +
      '<dt>Province</dt><dd>' + esc(p.in.map(function (m) { return m[2]; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', ')) + '</dd>' +
      '<dt>Coordinates</dt><dd>' + p.la.toFixed(4) + ', ' + p.lo.toFixed(4) + '</dd>' +
      '<dt>Pin accuracy</dt><dd>' + CONF_LABEL[p.cf] + ' – ' + esc(CONF_HELP[p.cf]) + '</dd>';
    if (p.el) meta += '<dt>Elevation</dt><dd>' + esc(p.el) + '</dd>';
    if (p.bt) meta += '<dt>Best time</dt><dd>' + esc(p.bt) + '</dd>';
    $('#d-meta').innerHTML = meta;
    $('#d-desc').innerHTML = p.d ? '<p>' + p.d + '</p>' : '<p class="fill">Add a description for “' + esc(p.n) + '” in data.js (field <code>d</code> of id “' + esc(p.id) + '”).</p>';
    var q = encodeURIComponent(p.n.replace(/\s*\(.*?\)/g, '') + ', Nepal');
    $('#d-links').innerHTML =
      '<a class="btn small" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&query=' + p.la + ',' + p.lo + '">Open pin in Google Maps</a>' +
      '<a class="btn small" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&query=' + q + '">Search by name</a>' +
      '<a class="btn small" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&destination=' + p.la + ',' + p.lo + '">Directions</a>' +
      '<a class="btn small" target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/?mlat=' + p.la + '&mlon=' + p.lo + '#map=13/' + p.la + '/' + p.lo + '">OpenStreetMap</a>' +
      '<button class="btn small" type="button" id="d-copy">Copy coordinates</button>';
    $('#d-copy').addEventListener('click', function () {
      var t = p.la + ', ' + p.lo;
      try { navigator.clipboard.writeText(t).then(function () { $('#d-copy').textContent = 'Copied ✓'; }); } catch (e) { window.prompt('Copy coordinates:', t); }
    });
    var dlg = $('#detail');
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }

  function showOnMap(id) {
    var p = PLACE_BY_ID[id]; if (!p) return;
    $('#explore').scrollIntoView({ behavior: root.classList.contains('rm') ? 'auto' : 'smooth', block: 'start' });
    if (!map) return;
    if (focusLayer) { map.removeLayer(focusLayer); focusLayer = null; }
    var c = CATS[p.c];
    var fi = L.divIcon({ className: 'pin-wrap', html: '<span class="pin focus" style="--c:' + c.color + '" aria-hidden="true">' + c.emoji + '</span>', iconSize: [40, 40], iconAnchor: [20, 20], popupAnchor: [0, -20] });
    focusLayer = L.marker([p.la, p.lo], { icon: fi, title: p.n, keyboard: true, zIndexOffset: 1000 }).addTo(map);
    focusLayer.bindPopup(popupHtml(p), { maxWidth: 300 });
    map.setView([p.la, p.lo], Math.max(map.getZoom(), 11));
    setTimeout(function () { focusLayer && focusLayer.openPopup(); }, 350);
  }

  /* ---------- CSV ---------- */
  function downloadCsv() {
    var head = ['Place', 'Category', 'District/City', 'Area type', 'Province', 'Latitude', 'Longitude', 'Pin accuracy'];
    var q = function (s) { return '"' + String(s).replace(/"/g, '""') + '"'; };
    var lines = [head.map(q).join(',')].concat(filtered.map(function (r) {
      return [r.p.n, CATS[r.p.c].label, r.unit, TYPE_LABEL[r.type], r.prov, r.p.la, r.p.lo, CONF_LABEL[r.p.cf]].map(q).join(',');
    }));
    var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'nepalepedia-places.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* ---------- UI wiring ---------- */
  function buildFilters() {
    var counts = {}; PLACES.forEach(function (p) { counts[p.c] = (counts[p.c] || 0) + 1; });
    $('#chips').innerHTML = CAT_KEYS.map(function (k) {
      var c = CATS[k];
      return '<label class="chip" style="--c:' + c.color + '"><input type="checkbox" value="' + k + '" checked><span><i aria-hidden="true">' + c.emoji + '</i>' + esc(c.label) + ' <b>' + (counts[k] || 0) + '</b></span></label>';
    }).join('');
    $('#f-prov').innerHTML = '<option value="all">All provinces</option>' + PROVINCES.map(function (p) { return '<option>' + p + '</option>'; }).join('');
    refreshUnitSelect();
  }
  function syncChips() { $$('#chips input').forEach(function (i) { i.checked = state.cats.has(i.value); }); }
  function resetFilters() {
    state.cats = new Set(CAT_KEYS); state.conf = new Set(['H', 'M', 'L']); state.q = ''; state.scope = 'all'; state.prov = 'all'; state.unit = 'all';
    $('#q').value = ''; $('#q2').value = ''; $('#f-scope').value = 'all'; $('#f-prov').value = 'all';
    $$('.conf').forEach(function (c) { c.checked = true; });
    syncChips(); refreshUnitSelect(); update({ zoom: true });
  }
  function focusArea(prov, ukey) {
    state.prov = prov; state.scope = 'all'; $('#f-scope').value = 'all'; $('#f-prov').value = prov;
    refreshUnitSelect(); state.unit = ukey || 'all'; $('#f-unit').value = state.unit;
    update({ zoom: true });
    $('#explore').scrollIntoView({ behavior: root.classList.contains('rm') ? 'auto' : 'smooth', block: 'start' });
  }
  function wire() {
    $('#chips').addEventListener('change', function (e) {
      if (e.target.type !== 'checkbox') return;
      e.target.checked ? state.cats.add(e.target.value) : state.cats.delete(e.target.value);
      update({ zoom: false });
    });
    $('#show-all').addEventListener('click', resetFilters);
    $('#hide-all').addEventListener('click', function () { state.cats.clear(); syncChips(); update(); announce('All pins hidden. Use the category buttons to show them again.'); });
    $('#reset-filters').addEventListener('click', resetFilters);
    var onQ = function (v) { state.q = v.trim(); $('#q').value = v; $('#q2').value = v; update({ zoom: !!state.q }); };
    $('#q').addEventListener('input', function (e) { onQ(e.target.value); });
    $('#q2').addEventListener('input', function (e) { onQ(e.target.value); });
    $('#f-scope').addEventListener('change', function (e) { state.scope = e.target.value; refreshUnitSelect(); update({ zoom: true }); });
    $('#f-prov').addEventListener('change', function (e) { state.prov = e.target.value; refreshUnitSelect(); update({ zoom: true }); });
    $('#f-unit').addEventListener('change', function (e) { state.unit = e.target.value; update({ zoom: true }); });
    $$('.conf').forEach(function (c) { c.addEventListener('change', function () { c.checked ? state.conf.add(c.value) : state.conf.delete(c.value); update(); }); });
    $('#f-base').addEventListener('change', function (e) { manualBase = true; setBase(e.target.value); });
    $('#f-trails').addEventListener('change', function (e) { if (!map) return; e.target.checked ? trails.addTo(map) : map.removeLayer(trails); });
    $('#f-cluster').addEventListener('change', function (e) { state.cluster = e.target.checked; update(); });
    $('#fit-nepal').addEventListener('click', function () { map && map.fitBounds(NEPAL_BOUNDS); });
    $('#fit-results').addEventListener('click', function () {
      if (!map) return; var ids = {}; filtered.forEach(function (r) { ids[r.p.id] = 1; });
      var arr = Object.keys(ids).map(function (i) { return markers[i]; }); if (arr.length) zoomTo(arr);
    });
    $('#locate').addEventListener('click', function () { if (map) map.locate({ setView: true, maxZoom: 12 }); });
    $('#pagesize').addEventListener('change', function (e) { state.size = parseInt(e.target.value, 10); state.shown = state.size; renderTable(); });
    $('#more').addEventListener('click', function () { state.shown += state.size; renderTable(); });
    $('#csv').addEventListener('click', downloadCsv);
    $('#thead').addEventListener('click', function (e) {
      var b = e.target.closest('[data-sort]'); if (!b) return; var k = b.getAttribute('data-sort');
      if (state.sortKey === k) state.sortDir *= -1; else { state.sortKey = k; state.sortDir = 1; }
      renderTable();
    });
    $('#tbody').addEventListener('click', function (e) {
      var b = e.target.closest('[data-act]'); if (!b) return;
      b.getAttribute('data-act') === 'map' ? showOnMap(b.getAttribute('data-id')) : openDetail(b.getAttribute('data-id'));
    });
    var dlg = $('#detail');
    $('#d-close').addEventListener('click', function () { dlg.close ? dlg.close() : dlg.removeAttribute('open'); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    // theme
    $('#theme-btn').addEventListener('click', function () { setTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark', true); manualBase = false; setBase(root.getAttribute('data-theme') === 'dark' ? 'dark' : 'street'); });
    // a11y
    var panel = $('#a11y-panel'), ab = $('#a11y-btn');
    ab.addEventListener('click', function () { var open = panel.hidden; panel.hidden = !open; ab.setAttribute('aria-expanded', String(open)); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) { panel.hidden = true; ab.setAttribute('aria-expanded', 'false'); ab.focus(); } });
    $('#ts-inc').addEventListener('click', function () { a11y.scale = Math.min(150, a11y.scale + 10); applyA11y(); });
    $('#ts-dec').addEventListener('click', function () { a11y.scale = Math.max(80, a11y.scale - 10); applyA11y(); });
    $('#ts-reset').addEventListener('click', function () { a11y.scale = 100; applyA11y(); });
    [['hc', '#opt-hc'], ['dys', '#opt-dys'], ['ul', '#opt-ul'], ['rm', '#opt-rm']].forEach(function (o) { $(o[1]).addEventListener('change', function (e) { a11y[o[0]] = e.target.checked; applyA11y(); }); });
    $('#a11y-reset').addEventListener('click', function () { a11y = { scale: 100, hc: false, dys: false, ul: false, rm: false }; applyA11y(); });
    // nav
    var mb = $('#menu-btn'), nav = $('#main-nav');
    mb.addEventListener('click', function () { var o = nav.classList.toggle('open'); mb.setAttribute('aria-expanded', String(o)); });
    $$('#main-nav a').forEach(function (a) { a.addEventListener('click', function () { nav.classList.remove('open'); mb.setAttribute('aria-expanded', 'false'); }); });
    // provinces
    $$('[data-show-province]').forEach(function (b) { b.addEventListener('click', function () { focusArea(b.getAttribute('data-show-province')); }); });
    $$('.dlist').forEach(function (box) {
      var prov = box.closest('[data-province]').getAttribute('data-province');
      var ds = Object.keys(UNITS).filter(function (k) { return UNITS[k].type === 'D' && UNITS[k].prov === prov; }).sort();
      box.innerHTML = ds.map(function (k) { return '<button class="btn small" type="button" data-ukey="' + esc(k) + '">' + esc(UNITS[k].unit) + '</button>'; }).join('');
      box.closest('[data-province]').querySelector('[data-pcount]').textContent = ds.length + ' districts';
    });
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ukey]'); if (!b) return;
      var k = b.getAttribute('data-ukey'); focusArea(UNITS[k].prov, k);
    });
    // scroll spy
    if ('IntersectionObserver' in window) {
      var links = $$('#main-nav a');
      var io = new IntersectionObserver(function (ents) {
        ents.forEach(function (en) { if (en.isIntersecting) links.forEach(function (a) { a.setAttribute('aria-current', a.getAttribute('href') === '#' + en.target.id ? 'true' : 'false'); }); });
      }, { rootMargin: '-35% 0px -60% 0px' });
      $$('main section[id]').forEach(function (s) { io.observe(s); });
    }
  }

  /* ---------- stats ---------- */
  function stats() {
    var set = function (k, v) { var el = $('[data-stat="' + k + '"]'); if (el) el.textContent = v; };
    set('places', PLACES.length);
    set('peaks', PLACES.filter(function (p) { return p.c === 'Peak'; }).length);
    set('unesco', PLACES.filter(function (p) { return p.c === 'UNESCO'; }).length);
    $('#year').textContent = new Date().getFullYear();
  }

  /* ---------- boot ---------- */
  buildHead(); buildFilters(); applyA11y(); stats();
  initMap(); setTheme(initialTheme, false); wire(); update({ zoom: false });
})();

/* ===== HERO 3D NEPAL (paste in a <script> before </body>) ===== */
(function () {
  var scene = document.getElementById('np-scene'); if (!scene) return;
  var NS = 'http://www.w3.org/2000/svg';
  // Stylised outline [lon, lat] - simplified, not a survey-accurate boundary.
  var OUT = [[80.55,30.45],[81.2,30.2],[81.8,30.35],[82.2,30.1],[82.7,29.7],[83.2,29.4],[83.9,29.3],[84.2,28.85],[84.5,28.75],[85.0,28.45],[85.4,28.2],[85.9,28.2],[86.4,28.1],[86.9,27.9],[87.4,27.85],[88.0,27.9],[88.2,27.8],[88.2,27.4],[88.1,26.5],[87.5,26.4],[86.5,26.45],[85.5,26.6],[84.8,27.0],[84.0,27.4],[83.3,27.35],[82.5,27.6],[81.7,28.1],[81.2,28.35],[80.6,28.75],[80.06,28.8],[80.15,29.2],[80.5,29.7],[80.2,30.1]];
  var PINS = [[85.32,27.72],[83.99,28.21],[83.28,27.47],[86.93,27.99],[85.93,26.73],[84.35,27.5],[82.09,29.53]];
  var X = function (lon) { return ((lon - 79.9) * 88 + 8).toFixed(1); };
  var Y = function (lat) { return ((30.7 - lat) * 100 + 8).toFixed(1); };
  var d = 'M' + OUT.map(function (p) { return X(p[0]) + ' ' + Y(p[1]); }).join(' L') + ' Z';
  function layer(z, fill, stroke, extra) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', 'layer'); s.setAttribute('viewBox', '0 0 740 460'); s.setAttribute('aria-hidden', 'true');
    s.style.transform = 'translateZ(' + z + 'px)';
    s.innerHTML = '<path d="' + d + '" fill="' + fill + '"' + (stroke ? ' stroke="' + stroke + '" stroke-width="9" stroke-linejoin="round"' : '') + '/>' + (extra || '');
    scene.appendChild(s);
  }
  // soft ground shadow
  var sh = document.createElementNS(NS, 'svg');
  sh.setAttribute('class', 'layer'); sh.setAttribute('viewBox', '0 0 740 460'); sh.setAttribute('aria-hidden', 'true');
  sh.style.transform = 'translateZ(-6px) translate(14px,18px)';
  sh.innerHTML = '<defs><filter id="npblur"><feGaussianBlur stdDeviation="9"/></filter></defs><path d="' + d + '" fill="rgba(0,0,0,.45)" filter="url(#npblur)"/>';
  scene.appendChild(sh);
  // extruded sides: stacked slices, dark blue edge -> crimson
  var N = 14;
  for (var i = 0; i < N; i++) layer(i * 3, i % 2 ? '#8f0f2b' : '#a3122f', '#00266b');
  // top face + glowing pins
  var pins = PINS.map(function (p) {
    var x = X(p[0]), y = Y(p[1]);
    return '<circle class="np-pin" cx="' + x + '" cy="' + y + '" r="7" fill="#fff"/><circle cx="' + x + '" cy="' + y + '" r="5.5" fill="#fff" stroke="#003893" stroke-width="2.5"/>';
  }).join('');
  layer(N * 3, '#dc143c', '#003893', '<path d="' + d + '" fill="url(#npshine)"/>' + pins +
    '<defs><linearGradient id="npshine" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".2"/></linearGradient></defs>');
  // sun rays on the flag
  var rays = document.getElementById('sunrays');
  if (rays) { var h = ''; for (var k = 0; k < 12; k++) { h += '<polygon points="-1.6,-8 1.6,-8 0,-13" transform="rotate(' + (k * 30) + ')"/>'; } rays.innerHTML = h; }
  // pointer tilt (off for reduced motion)
  var box = document.getElementById('hero3d');
  var still = function () { return document.documentElement.classList.contains('rm') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); };
  box.addEventListener('pointermove', function (e) {
    if (still()) return; var r = box.getBoundingClientRect();
    var x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    scene.style.setProperty('--rx', (44 - y * 12) + 'deg'); scene.style.setProperty('--rz', (-12 + x * 16) + 'deg');
  });
  box.addEventListener('pointerleave', function () { scene.style.removeProperty('--rx'); scene.style.removeProperty('--rz'); });
  // pause animations when hero is off-screen or tab hidden (saves GPU so the map stays smooth)
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (e) { box.classList.toggle('paused', !e[0].isIntersecting); }, { threshold: 0 }).observe(box);
  }
  document.addEventListener('visibilitychange', function () { box.classList.toggle('paused', document.hidden); });
})();
