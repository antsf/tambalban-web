/* TambalBan client boundary. One installation; DOM-keyed ownership, no page globals. */
(() => {
  'use strict';
  if (window.TambalBanUI) { window.TambalBanUI.init(); return; }
  const maps = new Map();
  let leafletPromise;
  let pagination = null;
  let bulkController = null;
  // The visitor's own position and what /daftar measures from: this page's memory only, never storage.
  let here = null;
  let listArea = null; // { at: [lat, lon], from? }; `from` names a searched place or city
  let listMemory = null; // what was typed and toggled on /daftar
  let listController = null;
  let listSearch = null;
  let listTimer = 0;
  let listAttempt = 0;
  const serverOrder = new WeakMap(); // a list's rows as the server sent them, before any sorting by distance
  let listObserver = null;
  let fromList = 0; // "Kembali ke 7 bengkel"
  const seenLists = new WeakSet();
  const seenDetails = new WeakSet();
  const GEO = { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 };
  const byId = id => document.getElementById(id);
  const text = (id, value) => { const el = byId(id); if (el) el.textContent = value; };
  const escape = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const inIndonesia = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && lat >= -11 && lat <= 6 && lon >= 95 && lon <= 141;
  const boostedLink = 'hx-boost="true" hx-target="#page-shell" hx-select="#page-shell" hx-swap="outerHTML"';
  const phone = () => window.matchMedia('(max-width: 959px)').matches;
  // The search placeholder types out examples of what can be searched.
  const HINTS = ['Tambal Ban Patanjung', 'Jalan Radio Dalam', 'Surabaya', 'JK Wheel', 'Tanjung Duren Raya', 'Bandung'];
  const HINT_IDLE = 'Nama, alamat, atau kota';
  const HINT_CHAR_MS = 80;
  const HINT_PAUSE_MS = 1600;
  const svg = paths => `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
  const turnIcon = svg('<path d="M9 19v-7a3 3 0 0 1 3-3h7"/><path d="m15 5 4 4-4 4"/>');
  const locateIcon = svg('<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>');
  const pinIcon = svg('<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>');
  const plusIcon = svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>');
  const chevron = svg('<path d="m9 5 7 7-7 7"/>');
  function kmBetween(a, lat, lon) {
    const rad = deg => deg * Math.PI / 180;
    const h = Math.sin(rad(lat - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(lat)) * Math.sin(rad(lon - a[1]) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  }
  // The inside of a distance post: "90 m", "1,2 km".
  function postInner(km) {
    const near = km < 0.95;
    const value = near ? String(Math.max(10, Math.round(km * 100) * 10)) : km.toLocaleString('id-ID', { maximumFractionDigits: km < 10 ? 1 : 0 });
    return `<b>${value}</b><small>${near ? 'm' : 'km'}</small>`;
  }
  // "sampai 2,3 km": rounded up, so a list never claims to reach less far than it does.
  function reach(km) {
    if (km <= 0.9) return `${Math.max(1, Math.ceil(km * 10)) * 100} m`;
    return `${(km < 10 ? Math.ceil(km * 10) / 10 : Math.ceil(km)).toLocaleString('id-ID')} km`;
  }
  // Already allowed, so reading the position shows no dialog. Otherwise it waits for a tap.
  const whenGranted = run => navigator.permissions?.query({ name: 'geolocation' }).then(status => { if (status.state === 'granted') run(); }, () => {});
  // Straight-line order once the driver shares a location; otherwise rows a driver can act on come first.
  function arrange(rows, origin) {
    const score = row => origin
      ? (Number.isFinite(row.lat) && Number.isFinite(row.lon) ? -kmBetween(origin, row.lat, row.lon) : -Infinity)
      : (row.phone || row.whatsapp ? 2 : 0) + (row.address ? 1 : 0);
    return rows.slice().sort((x, y) => score(y) - score(x));
  }
  function marker(className, size) {
    if (!window.L.divIcon) return {};
    // The submission pin points at its spot with its tip; round markers sit centred on theirs.
    const anchor = [size / 2, className === 'ban-pin' ? size : size / 2];
    return { icon: window.L.divIcon({ className, iconSize: [size, size], iconAnchor: anchor }) };
  }
  function markerLayer(map) {
    if (!window.L.markerClusterGroup) return window.L.layerGroup().addTo(map);
    return window.L.markerClusterGroup({
      showCoverageOnHover: false, maxClusterRadius: 64, animate: !reducedMotion(),
      iconCreateFunction: cluster => window.L.divIcon({ className: 'ban-cluster', html: `${cluster.getChildCount()}<span class="sr-only"> bengkel, perbesar peta</span>`, iconSize: [48, 48] })
    }).addTo(map);
  }
  const hasPoint = row => Number.isFinite(row.lat) && Number.isFinite(row.lon);
  const detailPath = row => `/workshops/${encodeURIComponent(row.id)}`;
  function routeLink(row, variant, label = 'Rute') {
    if (!hasPoint(row)) return '';
    return `<a class="btn route" data-variant="${variant}" href="https://www.google.com/maps/dir/?api=1&destination=${row.lat},${row.lon}" target="_blank" rel="noopener noreferrer" aria-label="Rute ke ${escape(row.name)}">${label}</a>`;
  }
  function distancePost(row, origin) {
    if (!origin || !Number.isFinite(row.lat) || !Number.isFinite(row.lon)) return '';
    return `<span class="patok">${postInner(kmBetween(origin, row.lat, row.lon))}</span>`;
  }
  // The chosen row shows the yellow Rute and Detail; the others a quiet Rute (CSS).
  function resultRow(row, origin) {
    const post = distancePost(row, origin);
    const where = post ? '' : escape([row.address, row.city].filter(Boolean).join(', '));
    return `<li class="result-row" data-workshop-id="${escape(row.id)}"><div class="result-top">${post}<div class="result-main"><a class="result-name" href="${detailPath(row)}" ${boostedLink}>${escape(row.name)}</a>${where ? `<p class="result-address">${where}</p>` : ''}</div>${routeLink(row, 'outline')}</div><div class="result-actions">${routeLink(row, 'primary', turnIcon + 'Rute')}<a class="btn" data-variant="outline" href="${detailPath(row)}" aria-label="Detail ${escape(row.name)}" ${boostedLink}>Detail</a></div></li>`;
  }
  function toast(message, error = false) {
    const target = byId('toast');
    if (target) target.innerHTML = `<div class="alert notice-${error ? 'error' : 'success'}" role="${error ? 'alert' : 'status'}"><p>${escape(message)}</p></div>`;
  }
  // The confirmation leaves by itself; the failure stays, it says what to do instead.
  function copyAddress(address) {
    navigator.clipboard.writeText(address).then(() => {
      toast('Alamat disalin.');
      const shown = byId('toast')?.firstElementChild; setTimeout(() => shown?.remove(), 4000);
    }, () => toast('Alamat tidak bisa disalin. Pilih teksnya, lalu salin.', true));
  }
  function alive(state) { return !state.disposed && state.container.isConnected && maps.get(state.container) === state; }
  function discovery() { return Array.from(maps.values()).find(state => state.kind === 'discovery'); }
  function picker() { return Array.from(maps.values()).find(state => state.kind === 'picker'); }
  function busy(value) { const el = byId('map-status'); if (el) el.setAttribute('aria-busy', String(value)); }
  // A size change alone must not reload the list: on a phone the panel's content sets the map's
  // height, so reloading would resize it again, forever (most visibly while requests fail).
  function resize(state) {
    if (!alive(state)) return;
    state.resizing = true;
    state.map.invalidateSize({ pan: state.kind === 'detail' || state.kind === 'drop' }); // fires moveend synchronously
    state.resizing = false;
  }
  // The chosen marker leaves its cluster, so it is always visible and stands out.
  function paintMarker(state, id, selected) {
    const pin = state.markers.get(id);
    if (!pin) return;
    if (pin.setIcon && window.L.divIcon) pin.setIcon(marker(selected ? 'ban-marker is-selected' : 'ban-marker', selected ? 40 : 32).icon);
    pin.setZIndexOffset?.(selected ? 1000 : 0);
    if (selected) { state.layer.removeLayer?.(pin); pin.addTo(state.map); }
    else { state.map.removeLayer(pin); state.layer.addLayer?.(pin); }
  }
  function markSelected(state, id) {
    if (state.selected !== id) paintMarker(state, state.selected, false);
    state.selected = id;
    paintMarker(state, id, true);
    document.querySelectorAll('[data-workshop-id]').forEach(row => row.classList.toggle('is-selected', row.dataset.workshopId === id));
  }
  // data-view picks what the panel shows: intro, results, or where ("Kamu di mana?").
  function setView(name) {
    const root = document.querySelector('.discovery');
    if (!root) return;
    root.dataset.view = name;
    // One yellow action per screen: once results are chosen from, their Rute is the yellow one.
    document.querySelector('.locate-cta')?.setAttribute('data-variant', name === 'intro' ? 'primary' : 'outline');
    const state = discovery();
    if (state) resize(state);
  }
  // A tapped marker or row becomes the chosen workshop. The map moves only if its marker is
  // covered: a move reloads the list under the driver's finger.
  function selectWorkshop(id) {
    const state = discovery(); const pin = state?.markers.get(id);
    if (!pin) return;
    setView('results');
    markSelected(state, id);
    if (pin.getLatLng) state.map.panInside?.(pin.getLatLng(), { paddingTopLeft: [32, 96], paddingBottomRight: [32, 48], animate: !reducedMotion() });
    document.querySelector('.result-row.is-selected')?.scrollIntoView({ block: 'nearest' });
  }
  function resultsHeading(state, count) {
    if (state.place) return `${count} bengkel di sekitar ${state.place.label}`;
    let near = false;
    if (state.origin) {
      const bounds = state.map.getBounds(); const [lat, lon] = state.origin;
      near = state.map.getZoom?.() >= 11 && lat >= bounds.getSouth() && lat <= bounds.getNorth() && lon >= bounds.getWest() && lon <= bounds.getEast();
    }
    return `${count} bengkel ${near ? 'di dekatmu' : 'di area peta'}`;
  }
  function addMe(state, at = state.origin) {
    if (window.L.divIcon) state.me = window.L.marker(at, { title: 'Lokasi Anda', alt: 'Lokasi Anda', interactive: false, keyboard: false, zIndexOffset: 2000, ...marker('user-dot', 18) }).addTo(state.map);
  }
  // Centre on the driver (place = null) or on a searched place; distances are measured from there.
  function showArea(state, at, place, zoom) {
    if (state.me) { state.map.removeLayer(state.me); state.me = null; }
    state.origin = at; state.place = place; state.widen = state.reselect = true;
    text('location-status', '');
    setView('results');
    // The list request sends the map's bounds: centre on ~100 m, so the exact position stays here (spec 7).
    state.map.setView(at.map(value => Math.round(value * 1000) / 1000), zoom, { animate: !reducedMotion() });
    schedule(state);
  }
  function schedule(state) {
    // Invalidate immediately, not after debounce: even a transport ignoring abort
    // cannot paint yesterday's search while a new user intent is pending.
    clearTimeout(state.timer);
    state.controller?.abort();
    state.sequence++;
    state.timer = setTimeout(() => load(state), 250);
  }
  async function load(state) {
    if (!alive(state)) return;
    clearTimeout(state.timer);
    state.controller?.abort();
    const controller = new AbortController();
    state.controller = controller;
    const sequence = ++state.sequence;
    const bounds = state.map.getBounds();
    const params = new URLSearchParams({
      minLat: Math.max(-90, bounds.getSouth()).toFixed(4), maxLat: Math.min(90, bounds.getNorth()).toFixed(4),
      minLng: Math.max(-180, bounds.getWest()).toFixed(4), maxLng: Math.min(180, bounds.getEast()).toFixed(4),
    });
    busy(true);
    text('map-hint', 'Memuat lokasi bengkel…');
    byId('map-status')?.classList.remove('has-error');
    const retry = byId('retry-map'); if (retry) retry.hidden = true;
    try {
      const response = await fetch('/api/workshops?' + params, { signal: controller.signal });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const rows = await response.json();
      if (!Array.isArray(rows)) throw new Error('Invalid workshop response');
      if (!alive(state) || sequence !== state.sequence) return;
      // A "nearest" list with one or two entries is not much help: widen until there is a choice.
      if (state.widen && rows.length < 5 && state.map.getZoom() > 9) { state.map.setZoom(Math.max(9, state.map.getZoom() - 2)); return; }
      state.widen = false;
      paintMarker(state, state.selected, false); // back into the cluster layer before it is cleared
      state.layer.clearLayers(); state.markers.clear();
      for (const row of rows) {
        if (!hasPoint(row)) continue;
        const pin = window.L.marker([row.lat, row.lon], { title: row.name, alt: row.name, ...marker('ban-marker', 32) }).addTo(state.layer);
        pin.on('click', () => selectWorkshop(row.id));
        state.markers.set(row.id, pin);
      }
      const sorted = arrange(rows, state.origin);
      // With a starting point the closest one is chosen, so Rute is one tap away.
      if (state.reselect || !state.markers.has(state.selected)) state.selected = state.origin ? sorted.find(hasPoint)?.id ?? null : null;
      state.reselect = false;
      text('count', resultsHeading(state, rows.length));
      text('distance-note', !state.origin ? '' : state.place ? `Garis lurus dari ${state.place.from}` : 'Garis lurus');
      text('map-hint', rows.length ? '' : 'Belum ada bengkel tercatat di area ini. Geser peta atau cari nama kota.');
      const list = byId('results-list');
      const ad = byId('ad-row')?.innerHTML ?? ''; // only there while ads are on
      if (list) { list.innerHTML = sorted.map((row, index) => resultRow(row, state.origin) + (index === 2 ? ad : '')).join(''); window.htmx?.process(list); }
      markSelected(state, state.selected);
    } catch (error) {
      if (!alive(state) || sequence !== state.sequence || error.name === 'AbortError') return;
      text('map-hint', 'Gagal memuat bengkel. Periksa koneksi dan coba lagi. Hasil sebelumnya mungkin tidak sesuai area baru.');
      byId('map-status')?.classList.add('has-error');
      if (!state.markers.size) text('count', 'Data belum tersedia');
      if (retry) retry.hidden = false;
    } finally {
      if (alive(state) && sequence === state.sequence) busy(false);
    }
  }
  function setPin(state, lat, lon, zoom = true, writeCoordinates = true) {
    if (!alive(state)) return;
    if (!inIndonesia(lat, lon)) { text('pick-note', 'Koordinat di luar Indonesia. Pilih lokasi di wilayah Indonesia.'); return; }
    if (state.pin) state.map.removeLayer(state.pin);
    const { pin, draggable, zoom: level } = state.container?.dataset || {};
    // Keyboard users set the position in the lat/lon fields: the pin itself is not a tab stop.
    state.pin = window.L.marker([lat, lon], { ...marker(pin || 'ban-marker', pin ? 40 : 30), draggable: draggable !== undefined, keyboard: false, title: 'Posisi bengkel' }).addTo(state.map);
    if (draggable !== undefined) state.pin.on?.('dragend', () => { const at = state.pin.getLatLng(); setPin(state, at.lat, at.lng, false); });
    if (writeCoordinates) {
      if (byId('lat')) byId('lat').value = lat.toFixed(6);
      if (byId('lon')) byId('lon').value = lon.toFixed(6);
    }
    text('pick-note', 'Titik dipilih: ' + lat.toFixed(5) + ', ' + lon.toFixed(5));
    const { oldLat, oldLon } = state.container?.dataset || {};
    if (oldLat !== undefined) text('pin-moved', 'Dipindah ' + Math.round(kmBetween([Number(oldLat), Number(oldLon)], lat, lon) * 1000) + ' m');
    if (zoom) state.map.setView([lat, lon], Number(level) || 15, { animate: !reducedMotion() });
  }
  function syncPin() {
    const state = picker();
    if (!state || !byId('lat')?.value || !byId('lon')?.value) return;
    // Manual fields are authoritative; update only the preview on commit.
    setPin(state, Number(byId('lat').value), Number(byId('lon').value), true, false);
  }
  // "Kamu di mana?": search and city shortcuts, plus a retry button only when retrying can work.
  function askWhere(message, retry = '') {
    setView('where');
    const status = byId('location-status'); if (status) status.innerHTML = message; // authored strings only
    const button = byId('where-retry'); if (button) button.hidden = !retry;
    text('where-retry-label', retry);
    // On the list, the retry link replaces the big button, which may no longer work.
    const cta = document.querySelector('#daftar .locate-cta'); if (cta) cta.hidden = true;
  }
  // Typing, a city, an address search or the position: each is a new choice of what the list shows,
  // so whatever is still pending for an earlier one is dropped, along with its "Mencari…" line.
  function listIntent() {
    listSearch?.abort();
    text('location-status', ''); text('suggest-note', '');
    return ++listAttempt;
  }
  // Used by the map screen and the list, which has no map to centre. The add form has locateForAdd().
  function locate() {
    if (document.querySelector('.add-flow')) { locateForAdd(); return; }
    const state = discovery();
    const list = state ? null : byId('daftar');
    const status = 'location-status';
    if (!state && !list) { text(status, 'Peta belum siap. Coba lagi setelah peta dimuat.'); return; }
    if (!navigator.geolocation) { askWhere('<strong>Lokasi tidak tersedia di peramban ini.</strong> Cari nama kota atau jalan.'); return; }
    const attempt = state ? ++state.locationAttempt : listIntent();
    const current = () => state ? alive(state) && attempt === state.locationAttempt : list.isConnected && attempt === listAttempt;
    text(status, 'Mencari lokasi Anda…');
    navigator.geolocation.getCurrentPosition(position => {
      if (!current()) return;
      const { latitude: lat, longitude: lon } = position.coords;
      if (!inIndonesia(lat, lon)) { askWhere('<strong>Lokasi Anda di luar Indonesia.</strong> Cari nama kota atau jalan.'); return; }
      here = [lat, lon]; listArea = null;
      if (list) {
        listArea = { at: here };
        text(status, '');
        const retry = byId('where-retry'); if (retry) retry.hidden = true;
        refreshList();
        return;
      }
      showArea(state, [lat, lon], null, 15);
      addMe(state);
    }, async error => {
      if (!current()) return;
      // Code 1 is "denied"; only the Permissions API knows whether the browser would ask again.
      let permission;
      if (error.code === 1) try { permission = (await navigator.permissions.query({ name: 'geolocation' })).state; } catch (_) { /* no Permissions API */ }
      if (!current()) return;
      if (error.code !== 1 || permission === 'granted') askWhere('<strong>Lokasi tidak ditemukan.</strong> Cari nama kota atau jalan.', 'Coba cari lokasi lagi');
      else if (permission === 'prompt') askWhere('<strong>Lokasi tidak bisa dipakai.</strong> Cari nama kota atau jalan.', 'Izinkan lokasi');
      else askWhere('<strong>Lokasi diblokir di peramban.</strong> Buka pengaturan situs, izinkan Lokasi, lalu muat ulang.');
    }, GEO);
  }
  // ---------- /daftar ----------
  const chips = () => Array.from(document.querySelectorAll('#daftar [data-filter]'));
  const pressed = () => chips().filter(chip => chip.getAttribute('aria-pressed') === 'true').map(chip => chip.dataset.filter);
  // Distances come from the exact position, which never leaves this page.
  function showList() {
    const root = byId('daftar'); const list = root?.querySelector('.daftar-list');
    if (!list) return;
    const rows = Array.from(list.querySelectorAll('li[data-lat]'));
    let summary = list.dataset.summary;
    if (!serverOrder.has(list)) serverOrder.set(list, rows);
    // A list restored from history may have nothing to measure from: no empty posts then.
    for (const row of rows) { const post = row.querySelector('.patok'); if (post) post.hidden = !listArea; }
    if (listArea && list.dataset.near !== undefined && rows.length) {
      const sorted = rows.map(row => [kmBetween(listArea.at, Number(row.dataset.lat), Number(row.dataset.lon)), row]).sort((a, b) => a[0] - b[0]);
      for (const [km, row] of sorted) { row.querySelector('.patok').innerHTML = postInner(km); row.parentElement.append(row); }
      placeAd(list);
      const far = reach(sorted[sorted.length - 1][0]); const from = listArea.from ? ` dari ${listArea.from}` : '';
      summary = list.dataset.more === undefined ? `${rows.length} bengkel dalam ${far}${from}, dari yang terdekat.` : `${rows.length} bengkel terdekat${from}, sampai ${far}.`;
    }
    text('daftar-summary', summary);
    const nearMe = byId('near-me'); if (nearMe) nearMe.hidden = !listArea?.from;
    const filters = root.querySelector('.daftar-filters'); if (filters) filters.hidden = !rows.length && !pressed().length;
  }
  // Re-ordering the rows leaves the ad behind: it belongs after the sixth.
  function placeAd(list) {
    const ad = list.querySelector('.ad-slot');
    if (ad) list.querySelectorAll('li[data-lat]')[5]?.after(ad);
  }
  // For the history snapshot, which goes to localStorage: the server's order and wording, nothing measured here.
  function unmeasureList() {
    const list = byId('daftar')?.querySelector('.daftar-list');
    if (!list) return;
    for (const row of serverOrder.get(list) || []) row.parentElement.append(row);
    placeAd(list);
    text('daftar-summary', list.dataset.summary);
  }
  // "+ Tambah" steps aside for the list's own row asking the same, and never covers an ad; a stuck search field gets its line.
  function watchList() {
    listObserver?.disconnect(); listObserver = null;
    const root = byId('daftar'); const fab = root?.querySelector('.fab');
    if (!fab) return;
    fab.hidden = false;
    if (typeof IntersectionObserver === 'undefined') return;
    const end = root.querySelector('.daftar-end'); const ad = root.querySelector('.ad-slot'); const search = byId('daftar-search');
    const inTheWay = new Set();
    listObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.target !== end && entry.target !== ad) { search?.classList.toggle('is-stuck', !entry.isIntersecting); continue; }
        if (entry.isIntersecting) inTheWay.add(entry.target); else inTheWay.delete(entry.target);
        fab.hidden = inTheWay.size > 0;
      }
    }, { rootMargin: '0px 0px -72px 0px' }); // the phone tabs cover the bottom
    for (const target of [root.querySelector('.daftar-mark'), end, ad]) if (target) listObserver.observe(target);
  }
  // Typing, filters and location replace only the rows: the address and history stay as they were.
  async function refreshList() {
    const results = byId('daftar-results');
    if (!results) return;
    clearTimeout(listTimer); listController?.abort();
    const controller = listController = new AbortController();
    const q = byId('daftar-q')?.value.trim() || ''; const filters = pressed();
    listMemory = { q, filters };
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (filters.length) params.set('saring', filters.join(','));
    // About 100 m: the exact position stays in this page (spec 7).
    if (listArea) params.set('dekat', listArea.at.map(value => value.toFixed(3)).join(','));
    const retry = byId('list-retry'); if (retry) retry.hidden = true;
    results.setAttribute('aria-busy', 'true');
    if (!results.querySelector('li')) text('daftar-summary', 'Memuat bengkel…');
    try {
      const response = await fetch('/daftar/hasil?' + params, { signal: controller.signal });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const html = await response.text();
      if (controller !== listController || !results.isConnected) return;
      results.innerHTML = html; // authored and escaped by the server
      window.htmx?.process(results);
      showList(); watchList();
    } catch (error) {
      if (controller !== listController || !results.isConnected || error.name === 'AbortError') return;
      text('daftar-summary', 'Daftar tidak bisa dimuat. Periksa koneksi, lalu coba lagi.');
      if (retry) retry.hidden = false;
    } finally {
      if (controller === listController) results.removeAttribute('aria-busy');
    }
  }
  function initList() {
    const root = byId('daftar');
    if (!root) return;
    const first = !seenLists.has(root);
    // Located elsewhere (the map) since this list was filled: its rows are for another area.
    const moved = first && !listArea && !!here;
    if (moved) listArea = { at: here };
    showList();
    watchList(); // again even for a list already seen: a history snapshot disconnects the observer
    if (!first) return;
    seenLists.add(root);
    const input = byId('daftar-q');
    // A signed-in page is not kept in history, so Back brings it empty: put the search and filters back.
    const restore = !!listMemory && !!input && !input.value && !pressed().length && !!(listMemory.q || listMemory.filters.length);
    if (restore) {
      input.value = listMemory.q;
      for (const chip of chips()) chip.setAttribute('aria-pressed', String(listMemory.filters.includes(chip.dataset.filter)));
    }
    if (restore || moved || (listArea && root.querySelector('.daftar-list')?.dataset.near === undefined)) refreshList();
    if (!listArea) whenGranted(() => { if (root.isConnected) locate(); });
  }
  // ---------- workshop page ----------
  // The visitor's dot on the detail map, with both in view when they are close.
  function showMe(state) {
    if (!here || state.me || !window.L.divIcon) return;
    addMe(state, here);
    const at = [Number(state.container.dataset.lat), Number(state.container.dataset.lon)];
    if (kmBetween(here, ...at) < 2) state.map.fitBounds([at, here], { padding: [48, 48], maxZoom: 17, animate: false });
  }
  function showDistance(page) {
    const post = page.querySelector('.detail-post');
    if (!post) return;
    post.innerHTML = postInner(kmBetween(here, Number(page.dataset.lat), Number(page.dataset.lon)));
    post.hidden = false;
    const straight = page.querySelector('.detail-straight'); if (straight) straight.hidden = false;
    for (const state of maps.values()) if (state.kind === 'detail') showMe(state);
  }
  // Distance only when the position is already known, or the browser already allows reading it.
  function initDetail() {
    const page = document.querySelector('.detail-page[data-lat]');
    if (!page) return;
    if (here) showDistance(page);
    if (seenDetails.has(page)) return;
    seenDetails.add(page);
    // Only a browser that can copy gets the button (that needs HTTPS).
    const copy = page.querySelector('[data-action="copy-address"]'); if (copy && navigator.clipboard) copy.hidden = false;
    // Kept on the page itself, so the count survives Back and Forward and no other page inherits it.
    if (fromList) { page.dataset.fromList = fromList; fromList = 0; }
    const back = page.querySelector('.page-back span');
    if (back && page.dataset.fromList) back.textContent = `Kembali ke ${page.dataset.fromList} bengkel`;
    if (!here) whenGranted(() => navigator.geolocation?.getCurrentPosition(position => {
      const { latitude: lat, longitude: lon } = position.coords;
      if (!page.isConnected || !inIndonesia(lat, lon)) return;
      here = [lat, lon]; showDistance(page);
    }, () => {}, GEO));
  }
  // The desktop map has room for the other workshops around, each opening its own page.
  async function showNeighbours(state) {
    const lat = Number(state.container.dataset.lat); const lon = Number(state.container.dataset.lon); const d = 0.02;
    const params = new URLSearchParams({ minLat: (lat - d).toFixed(4), maxLat: (lat + d).toFixed(4), minLng: (lon - d).toFixed(4), maxLng: (lon + d).toFixed(4) });
    try {
      const response = await fetch('/api/workshops?' + params);
      const rows = response.ok ? await response.json() : [];
      if (!alive(state)) return;
      const layer = markerLayer(state.map);
      for (const row of rows) {
        if (!hasPoint(row) || row.id === state.container.dataset.id) continue;
        window.L.marker([row.lat, row.lon], { title: row.name, alt: row.name, ...marker('ban-marker', 32) })
          .on('click', () => window.location.assign(detailPath(row))).addTo(layer);
      }
    } catch (_) { /* the workshop's own marker is enough */ }
  }
  // Search as you type, over every published workshop fetched once.
  // shortcut: filtering in the browser suits hundreds of rows (441, 32 KB gzipped, on 2026-12-25) and the API caps at 1000; search on the server before the data gets near that.
  let catalogue = null;
  function loadCatalogue() {
    catalogue ||= fetch('/api/workshops').then(response => { if (!response.ok) throw new Error('HTTP ' + response.status); return response.json(); })
      .catch(error => { catalogue = null; throw error; });
    return catalogue;
  }
  const plain = value => String(value ?? '').toLowerCase().replace(/\b(?:jalan|jl)\b\.?/g, 'jl ').replace(/\s+/g, ' ').trim();
  function findMatches(rows, query, origin) {
    const words = plain(query).split(' ');
    const has = value => { const all = plain(value); return words.every(word => all.includes(word)); };
    const rank = row => origin ? (hasPoint(row) ? kmBetween(origin, row.lat, row.lon) : Infinity) : has(row.name) ? 0 : 1;
    return rows.filter(row => has([row.name, row.address, row.district, row.city].join(' '))).sort((a, b) => rank(a) - rank(b));
  }
  function highlight(name, query) {
    const at = name.toLowerCase().indexOf(query.toLowerCase());
    return at < 0 ? escape(name) : `${escape(name.slice(0, at))}<mark>${escape(name.slice(at, at + query.length))}</mark>${escape(name.slice(at + query.length))}`;
  }
  function suggestion(row, query, origin) {
    const post = distancePost(row, origin);
    const where = post ? '' : escape([row.address, row.city].filter(Boolean).join(', '));
    return `<li><a href="${detailPath(row)}" ${boostedLink}>${post}<span class="suggest-name">${highlight(row.name, query)}${where ? `<small>${where}</small>` : ''}</span>${chevron}</a></li>`;
  }
  async function suggest() {
    const input = byId('q'); const box = byId('suggest'); if (!input || !box) return;
    const query = input.value.trim();
    const clear = byId('search-clear'); if (clear) clear.hidden = !input.value;
    if (query.length < 2) { box.hidden = true; box.innerHTML = ''; text('suggest-status', ''); return; }
    const current = () => input.isConnected && input.value.trim() === query;
    // The address lookup runs only when pressed: the geocoder allows 10 requests a minute.
    const place = label => `<button type="button" class="suggest-row" data-action="search-place">${pinIcon}<span>${label}</span>${chevron}</button><p id="suggest-note" class="suggest-note" role="status"></p>`;
    box.hidden = false;
    if (!box.innerHTML) box.innerHTML = '<p class="suggest-note">Mencari…</p>';
    let rows;
    try { rows = await loadCatalogue(); }
    catch (_) { if (current()) box.innerHTML = `<p class="suggest-note">Gagal memuat daftar bengkel. Periksa koneksi, lalu ketik lagi.</p>${place('Cari sebagai alamat atau kota')}`; return; }
    if (!current()) return;
    const origin = discovery()?.origin;
    const found = findMatches(rows, query, origin);
    box.innerHTML = found.length
      ? `<h2>Bengkel</h2><ul class="suggest-list">${found.slice(0, 8).map(row => suggestion(row, query, origin)).join('')}</ul>${place(`Cari “${escape(query)}” sebagai alamat atau kota`)}`
      : `<div class="suggest-empty"><h2>Belum tercatat</h2><p>Tidak ada bengkel bernama “${escape(query)}”. Cek ejaannya, atau lihat yang paling dekat.</p><button type="button" class="btn" data-variant="primary" data-action="locate">${locateIcon}Cari di sekitar saya</button></div>${place('Cari sebagai alamat atau kota')}<a class="suggest-row" href="/submit?name=${encodeURIComponent(query)}" ${boostedLink}>${plusIcon}<span>Tambah bengkel ini</span>${chevron}</a>`;
    window.htmx?.process(box);
    text('suggest-status', found.length ? `${found.length} bengkel cocok` : 'Belum tercatat');
  }
  // Phones search on a screen of its own; nothing behind it may take focus.
  function setSearching(on) {
    const root = document.querySelector('.discovery'); if (!root) return;
    root.classList.toggle('is-searching', on);
    document.querySelectorAll('.discovery .panel-head, .discovery .panel-body, .discovery .map-panel, .bottom-nav').forEach(element => { element.inert = on; });
  }
  function openSearch() {
    if (phone()) setSearching(true);
    byId('q')?.focus();
  }
  function closeSearch() {
    const input = byId('q'); if (!input) return;
    input.value = ''; suggest(); setSearching(false); input.blur?.();
    byId('discovery-panel')?.focus({ preventScroll: true });
  }
  // The map centres on what it finds; the list measures from there.
  async function searchPlace() {
    const state = discovery();
    const list = state ? null : byId('daftar');
    if (!state && !list) return;
    const query = byId(state ? 'q' : 'daftar-q')?.value.trim() || '';
    if (query.length < 3) { text('suggest-note', 'Ketik minimal 3 huruf untuk mencari alamat.'); return; }
    const controller = new AbortController();
    const attempt = state ? 0 : listIntent();
    state?.geocodeController?.abort();
    if (state) state.geocodeController = controller; else listSearch = controller;
    const current = () => state ? alive(state) && state.geocodeController === controller : list.isConnected && attempt === listAttempt;
    text('suggest-note', 'Mencari alamat…');
    try {
      const response = await fetch('/api/geocode?' + new URLSearchParams({ q: query }), { signal: controller.signal });
      if (response.status === 429) { if (current()) text('suggest-note', 'Terlalu banyak pencarian alamat. Tunggu sebentar, lalu coba lagi.'); return; }
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const [row] = await response.json();
      if (!current()) return;
      if (!row || !inIndonesia(row.lat, row.lon)) { text('suggest-note', 'Alamat tidak ditemukan. Coba nama jalan atau kota yang lebih spesifik.'); return; }
      if (state) { closeSearch(); showArea(state, [row.lat, row.lon], { label: query, from: query }, 14); return; }
      const input = byId('daftar-q'); if (input) input.value = '';
      const clear = byId('daftar-clear'); if (clear) clear.hidden = true;
      listArea = { at: [row.lat, row.lon], from: query };
      text('location-status', '');
      refreshList();
    } catch (error) {
      if (current() && error.name !== 'AbortError') text('suggest-note', 'Gagal mencari alamat. Periksa koneksi lalu coba lagi.');
    }
  }
  let hintTimer = 0;
  let hintInput = null;
  function stopHints() {
    clearTimeout(hintTimer);
    if (hintInput) hintInput.placeholder = HINT_IDLE;
    hintInput = null;
  }
  // Idle field only: not while focused, filled in, or with reduced motion. aria-label stays the name.
  function startHints() {
    const input = byId('q') || byId('daftar-q');
    if (!input || input === hintInput) return;
    stopHints();
    if (input.value || document.activeElement === input || reducedMotion()) return;
    hintInput = input;
    let word = 0, length = 0;
    const step = () => {
      if (input !== hintInput || !input.isConnected) return;
      input.placeholder = 'Cari ' + HINTS[word].slice(0, ++length); // reads as a hint, not as typed text
      const done = length === HINTS[word].length;
      if (done) { word = (word + 1) % HINTS.length; length = 0; }
      hintTimer = setTimeout(step, done ? HINT_PAUSE_MS : HINT_CHAR_MS);
    };
    hintTimer = setTimeout(step, HINT_PAUSE_MS);
  }
  async function geocode() {
    const query = byId('addr')?.value.trim();
    if (!adding()) return;
    const current = newLookup('Mencari alamat…');
    if (!query || query.length < 3) { text('geocode-msg', 'Masukkan minimal 3 karakter alamat atau nama kota.'); return; }
    const controller = new AbortController(); addSearch = controller;
    try {
      const response = await fetch('/api/geocode?' + new URLSearchParams({ q: query }), { signal: controller.signal });
      // 429 can now mean other visitors are ahead in the queue: the connection is fine.
      if (response.status === 429) { if (current()) text('geocode-msg', 'Terlalu banyak pencarian alamat. Tunggu sebentar, lalu coba lagi.'); return; }
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const rows = await response.json();
      if (!current()) return;
      if (!Array.isArray(rows) || !rows.length) { text('geocode-msg', 'Alamat tidak ditemukan. Coba nama jalan atau kota yang lebih spesifik.'); return; }
      const row = rows[0];
      if (!inIndonesia(row.lat, row.lon)) { text('geocode-msg', 'Hasil di luar Indonesia. Pilih titik di peta.'); return; }
      goToPoint([row.lat, row.lon]);
      text('geocode-msg', row.display_name || 'Alamat ditemukan. Periksa titik sebelum mengirim.');
    } catch (error) {
      if (current() && error.name !== 'AbortError') text('geocode-msg', 'Gagal mencari alamat. Periksa koneksi lalu coba lagi.');
    }
  }
  // ---------- add a workshop (/submit) ----------
  // The pin is the map's centre; the form's hidden lat/lon are its only record, so a restored draft brings it back.
  const SUBMISSION = 'form[hx-post="/api/submissions"]';
  const PIN_ZOOM = 15; // from here a pin can sit on one building
  const adding = () => document.querySelector('.add-flow');
  const addPoint = () => { const lat = byId('lat')?.value; const lon = byId('lon')?.value; return lat && lon ? [Number(lat), Number(lon)] : null; };
  const samePoint = point => byId('lat')?.value === point[0].toFixed(6) && byId('lon')?.value === point[1].toFixed(6);
  const roughly = point => point.map(part => part.toFixed(3)); // about 100 m: all that leaves before submitting (spec 7)
  const dropMap = () => Array.from(maps.values()).find(state => state.kind === 'drop');
  let addAttempt = 0; // whatever the contributor does next wins over a lookup still loading
  let addSearch = null;
  let addTimer = 0;
  let addLook = null; // the duplicate check for the current pin
  let addShown = []; // the ids the warning names
  let addDismissed = new Set(); // "Bukan, lanjut": those are not this one
  function choosePoint(point) {
    if (point && !inIndonesia(...point)) { text('pick-note', 'Pilih titik di wilayah Indonesia.'); point = null; }
    const [lat, lon] = point ? point.map(part => part.toFixed(6)) : ['', ''];
    const latField = byId('lat'); const lonField = byId('lon');
    if (!latField || !lonField || (latField.value === lat && lonField.value === lon)) return;
    latField.value = lat; lonField.value = lon;
    for (const id of ['city', 'district', 'province']) { const field = byId(id); if (field) field.value = ''; }
    text('pin-label', point ? 'Pin di ' + point[0].toFixed(5) + ', ' + point[1].toFixed(5) : 'Pin belum dipilih');
    if (point) text('pick-note', 'Geser peta sampai pin tepat di bengkel.');
    captureSubmissionDraft();
    showDuplicate([]);
    clearTimeout(addTimer);
    if (point) addTimer = setTimeout(() => look(point), 400);
  }
  // The contributor moved on: an address or position still loading must not move the pin, nor say it is looking.
  function dropLookups() {
    addAttempt++; addSearch?.abort(); addSearch = null;
    if (byId('geocode-msg')?.textContent.startsWith('Mencari ')) text('geocode-msg', '');
  }
  // Starts a lookup; the returned check turns false once the contributor has moved on.
  function newLookup(message) {
    dropLookups();
    const flow = adding(); const attempt = addAttempt;
    text('geocode-msg', message);
    return () => flow.isConnected && attempt === addAttempt;
  }
  const mapKey = event => { if (/^(Arrow|[-+=_]$)/.test(event.key)) dropLookups(); }; // Leaflet's pan and zoom keys
  // Also works without a map (it failed to load): the fields are what gets sent.
  function goToPoint(point) {
    choosePoint(point);
    dropMap()?.map.setView(point, 17, { animate: !reducedMotion() });
  }
  function nearbyWorkshops(point) {
    const key = point.join(',');
    if (addLook?.key !== key) {
      const [lat, lon] = roughly(point).map(Number);
      const box = new URLSearchParams({ minLat: (lat - 0.002).toFixed(3), maxLat: (lat + 0.002).toFixed(3), minLng: (lon - 0.002).toFixed(3), maxLng: (lon + 0.002).toFixed(3) });
      const found = fetch('/api/workshops?' + box, { signal: window.AbortSignal?.timeout?.(5000) })
        .then(response => { if (!response.ok) throw new Error('HTTP ' + response.status); return response.json(); })
        .then(rows => rows.map(row => ({ ...row, metres: kmBetween(point, row.lat, row.lon) * 1000 }))
          .filter(row => row.metres <= 100).sort((a, b) => a.metres - b.metres))
        // A failed check is not "no duplicate": forget it, so Lanjut asks again (the admin review warns too).
        .catch(() => { if (addLook?.found === found) addLook = null; return []; });
      addLook = { key, found };
    }
    return addLook.found;
  }
  // The ones still to ask about: the nearest three the contributor has not answered.
  const openDuplicates = async point => (await nearbyWorkshops(point)).filter(row => !addDismissed.has(row.id)).slice(0, 3);
  async function look(point) {
    const near = await openDuplicates(point);
    if (!adding() || !samePoint(point)) return;
    showDuplicate(near);
    if (!phone()) describePoint(point);
  }
  // One match is asked in the action bar; two or three are listed, each with its own "Ya, sama".
  function showDuplicate(near) {
    const box = byId('duplicate'); if (!box) return;
    addShown = near.map(row => row.id);
    const href = row => '/workshops/' + encodeURIComponent(row.id);
    const one = near.length === 1;
    box.innerHTML = !near.length ? '' : one
      ? `<p class="duplicate"><span><strong>${escape(near[0].name)}</strong> sudah tercatat ${Math.round(near[0].metres)} m dari pin. Bengkel yang sama?</span></p>`
      : `<div class="duplicate"><p>Sudah tercatat di dekat pin. Bengkel yang sama?</p><ul>${near.map(row =>
          `<li><span><strong>${escape(row.name)}</strong> ·&nbsp;${Math.round(row.metres)}&nbsp;m</span><a href="${href(row)}" aria-label="Ya, sama: ${escape(row.name)}">Ya, sama</a></li>`).join('')}</ul></div>`;
    const same = byId('duplicate-same'); if (same) { same.hidden = !one; if (one) same.href = href(near[0]); }
    const next = document.querySelector('[data-action="step-next"]'); if (next) next.textContent = near.length ? 'Bukan, lanjut' : 'Lanjut';
    byId('add-actions')?.classList.toggle('has-duplicate', near.length > 0);
    const state = dropMap();
    if (!state) return;
    state.duplicates?.forEach(pin => pin.remove?.());
    state.duplicates = near.map(row => window.L.marker([row.lat, row.lon], { interactive: false, keyboard: false, ...marker('ban-marker', 32) }).addTo(state.map));
  }
  // The area under the pin: stored with the submission and shown in words.
  async function describePoint(point) {
    const [lat, lon] = roughly(point);
    try {
      const response = await fetch('/api/geocode/reverse?' + new URLSearchParams({ lat, lon }));
      if (!response.ok) return;
      const area = await response.json();
      if (!adding() || !samePoint(point)) return;
      for (const id of ['city', 'district', 'province']) { const field = byId(id); if (field) field.value = area[id] || ''; }
      if (area.label) text('pin-label', 'Pin di sekitar ' + area.label);
      captureSubmissionDraft();
    } catch (_) { /* the chip keeps the coordinates, and an admin can fill the area */ }
  }
  function locateForAdd() {
    const current = newLookup('Mencari lokasi kamu…');
    if (!navigator.geolocation) { text('geocode-msg', 'Lokasi tidak tersedia di peramban ini. Cari alamat atau geser peta.'); return; }
    navigator.geolocation.getCurrentPosition(position => {
      if (!current()) return;
      const { latitude: lat, longitude: lon } = position.coords;
      if (!inIndonesia(lat, lon)) { text('geocode-msg', 'Lokasi kamu di luar Indonesia. Cari alamat atau pilih titik di peta.'); return; }
      goToPoint([lat, lon]);
      text('geocode-msg', 'Peta dipusatkan ke lokasi kamu. Posisi perangkat bisa kurang akurat.');
    }, error => {
      if (current()) text('geocode-msg', error.code === 1 ? 'Akses lokasi ditolak. Izinkan lokasi di peramban, atau cari dan geser peta.' : 'Lokasi tidak ditemukan. Coba lagi atau cari alamat.');
    }, { ...GEO, enableHighAccuracy: true, maximumAge: 0 });
  }
  // The phone shows one step at a time; from 960px both are on screen.
  function showStep(step) {
    const flow = adding(); if (!flow) return;
    if (step === 2) dropLookups(); // the pin is settled, also when Forward brings you here
    flow.dataset.step = String(step);
    text('add-count', step + ' dari 2');
    text('add-title', step === 2 ? 'Data bengkel' : 'Tambah bengkel');
    const state = dropMap(); if (step === 1 && state) resize(state);
    byId(step === 2 ? 'add-title' : 'where-title')?.focus?.({ preventScroll: true });
    window.scrollTo?.(0, 0);
  }
  async function stepNext(button) {
    const point = addPoint();
    if (!point) { text('pick-note', 'Perbesar peta, cari alamat, atau pakai lokasi saya dulu.'); return; }
    dropLookups(); // this pin is the one meant
    if (addShown.length) { addShown.forEach(id => addDismissed.add(id)); showDuplicate([]); } // "Bukan, lanjut"
    else {
      button.disabled = true;
      const near = await openDuplicates(point);
      button.disabled = false;
      if (!button.isConnected || !samePoint(point)) return;
      if (near.length) { showDuplicate(near); return; }
    }
    if (!phone()) { byId('name')?.focus(); return; }
    showStep(2);
    window.history.pushState({ tambahStep: 2 }, '');
    describePoint(point);
  }
  // Forward brings step 2 back without pressing Lanjut: do here what Lanjut does.
  async function resumeStep(point) {
    const near = await openDuplicates(point);
    if (!samePoint(point) || adding()?.dataset.step !== '2') return;
    if (near.length) { showDuplicate(near); window.history.back(); return; }
    describePoint(point);
  }
  const uploads = new Map();
  async function uploadPhoto(input) {
    const form = input.closest('form'); const file = input.files?.[0];
    if (!form || !byId('image_url')) return; // the add form and the suggestion form keep the address there
    uploads.get(form)?.abort(); uploads.delete(form);
    byId('image_url').value = '';
    if (!file) { text('photo-status', ''); return; }
    // Upload belongs to the contributor form, not a successfully loaded map.
    const controller = new AbortController(); uploads.set(form, controller);
    const current = () => form.isConnected && input.isConnected && uploads.get(form) === controller;
    const data = new FormData(); data.append('file', file);
    text('photo-status', 'Mengunggah foto…');
    try {
      const response = await fetch('/api/upload', { method: 'POST', body: data, signal: controller.signal });
      const result = await response.json();
      if (!current()) return;
      if (!response.ok || !result.url) throw new Error(result.error || 'Gagal mengunggah foto.');
      if (byId('image_url')) byId('image_url').value = result.url;
      text('photo-status', 'Foto diunggah.');
      captureSubmissionDraft();
    } catch (error) {
      if (!current() || error.name === 'AbortError') return;
      text('photo-status', error.message || 'Gagal mengunggah. Coba lagi.'); input.value = '';
    } finally { if (uploads.get(form) === controller) uploads.delete(form); }
  }
  function ensureLeaflet() {
    if (window.L) return Promise.resolve();
    if (leafletPromise) return leafletPromise;
    leafletPromise = new Promise((resolve, reject) => {
      if (!document.querySelector('link[data-leaflet]')) {
        const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; css.dataset.leaflet = ''; document.head.append(css);
      }
      const script = document.createElement('script'); script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      script.onload = () => {
        // Clustering is an enhancement: without it the map falls back to plain markers.
        const cluster = document.createElement('script'); cluster.src = '/vendor/markercluster/1.5.3/leaflet.markercluster.js';
        cluster.onload = () => resolve(); cluster.onerror = () => resolve(); document.head.append(cluster);
      }; script.onerror = () => { script.remove(); leafletPromise = null; reject(new Error('Leaflet unavailable')); }; document.head.append(script);
    });
    return leafletPromise;
  }
  function mount(container) {
    if (!container.isConnected || maps.has(container) || !window.L) return;
    // History may contain a serialized Leaflet id/class but never a live instance.
    container.replaceChildren(); container.classList.remove('leaflet-container');
    const kind = container.dataset.map;
    // A phone's detail map is a picture to glance at: dragging it would swallow the page scroll.
    const preview = kind === 'detail' && phone();
    // Admin maps carry the workshop's position in data-lat / data-lon.
    const at = container.dataset.lat !== undefined ? [Number(container.dataset.lat), Number(container.dataset.lon)] : null;
    const pinned = kind === 'drop' ? addPoint() : null; // a restored draft
    let view = pinned ? [...pinned, 17] : at ? [...at, 17] : kind === 'picker' || kind === 'drop' ? [-6.2, 106.8, 11] : [-2.5, 118, 5];
    if (kind !== 'detail' && !pinned) try { const cached = JSON.parse(container.dataset.mapView || 'null'); if (Array.isArray(cached) && cached.length === 3 && cached.every(Number.isFinite)) view = cached; } catch (_) { /* default view */ }
    const zoomButtons = window.L.control?.zoom;
    const map = window.L.map(container, { zoomControl: !zoomButtons && !preview, dragging: !preview, zoomAnimation: !reducedMotion(), fadeAnimation: !reducedMotion() }).setView(view.slice(0, 2), view[2]);
    // Bottom corner: within thumb reach and clear of the search field over the map.
    if (zoomButtons && !preview) zoomButtons({ position: 'bottomleft', zoomInTitle: 'Perbesar peta', zoomOutTitle: 'Perkecil peta' }).addTo(map);
    const state = { container, map, kind, markers: new Map(), sequence: 0, locationAttempt: 0, disposed: false, selected: container.dataset.selectedWorkshop || null };
    maps.set(container, state);
    const tiles = window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19 }).addTo(map);
    tiles.on('tileerror', () => {
      if (!alive(state)) return;
      if (kind === 'drop') text('pick-note', 'Latar peta belum tersedia. Periksa koneksi; cari alamat dan lokasi saya masih bisa dipakai.');
      else text(kind === 'picker' ? 'pick-note' : 'location-status', 'Latar peta belum tersedia. Periksa koneksi; daftar dan koordinat tetap dapat digunakan.');
    });
    if (kind === 'discovery') {
      state.layer = markerLayer(map); map.on('moveend', () => { if (!state.resizing) schedule(state); });
      // Back from a detail page: history restores the panel, so keep measuring from the same point.
      if (lastArea && document.querySelector('.discovery')?.dataset.view === 'results') { Object.assign(state, lastArea); if (!state.place) addMe(state); }
      load(state);
    }
    else if (kind === 'picker') {
      map.on('click', event => setPin(state, event.latlng.lat, event.latlng.lng, false)); syncPin();
      // An open pin request: show where it was as well as where it was put.
      const { oldLat, oldLon, lat, lon } = container.dataset;
      if (oldLat !== undefined && (oldLat !== lat || oldLon !== lon)) map.fitBounds([[Number(oldLat), Number(oldLon)], at], { padding: [56, 56], maxZoom: 17, animate: false });
    }
    else if (kind === 'compare') {
      const old = [Number(container.dataset.oldLat), Number(container.dataset.oldLon)];
      const put = (point, className, size, label, direction) => window.L.marker(point, { interactive: false, keyboard: false, ...marker(className, size) })
        .addTo(map).bindTooltip(label, { permanent: true, direction, offset: direction === 'top' ? [0, -40] : [0, 16] });
      put(old, 'ban-marker is-old', 30, 'Lama', 'bottom'); put(at, 'ban-pin', 40, 'Usulan', 'top');
      map.fitBounds([old, at], { padding: [56, 56], maxZoom: 18, animate: false });
    }
    else if (kind === 'drop') {
      map.on('click', event => map.setView(event.latlng, Math.max(map.getZoom(), 17), { animate: !reducedMotion() }));
      // Tap, drag, pinch, wheel, zoom button or key: all newer than a lookup still loading. Listened on
      // the element, because Leaflet's own events also fire when a script moves the map.
      for (const type of ['pointerdown', 'click', 'wheel']) container.addEventListener(type, dropLookups, { capture: true, passive: true });
      container.addEventListener('keydown', mapKey, true);
      map.on('moveend', () => {
        if (state.resizing) return;
        const near = map.getZoom() >= PIN_ZOOM; const centre = map.getCenter();
        choosePoint(near ? [centre.lat, centre.lng] : null);
        if (!near) text('pick-note', 'Perbesar peta sampai pin tepat di bengkel.');
      });
      if (pinned) look(pinned);
    }
    else if (kind === 'review') window.L.marker(at, { interactive: false, keyboard: false, ...marker('ban-pin', 40) }).addTo(map);
    else if (kind === 'detail') {
      window.L.marker(at, { interactive: false, keyboard: false, zIndexOffset: 1000, ...marker('ban-marker is-selected', 40) }).addTo(map);
      showMe(state);
      if (!phone()) showNeighbours(state);
    }
    if (kind === 'picker' && container.dataset.oldLat !== undefined) {
      window.L.marker([Number(container.dataset.oldLat), Number(container.dataset.oldLon)], { interactive: false, keyboard: false, ...marker('ban-marker is-old', 30) })
        .addTo(map).bindTooltip('Lama', { permanent: true, direction: 'bottom', offset: [0, 16] });
    }
    const { nearName, nearLat, nearLon } = container.dataset;
    if (nearLat !== undefined) {
      window.L.marker([Number(nearLat), Number(nearLon)], { interactive: false, keyboard: false, ...marker('ban-marker', 32) })
        .addTo(map).bindTooltip(escape(nearName), { permanent: true, direction: 'left', offset: [-14, 0] });
    }
    if (typeof ResizeObserver !== 'undefined') {
      let lastWidth = 0, lastHeight = 0;
      state.observer = new ResizeObserver(entries => {
        const size = entries[0]?.contentRect;
        if (!size || (size.width === lastWidth && size.height === lastHeight)) return;
        lastWidth = size.width; lastHeight = size.height; resize(state);
      });
      state.observer.observe(container);
    }
    requestAnimationFrame(() => resize(state));
  }
  // The driver's starting point stays in this page's memory, never in history HTML or storage.
  let lastArea = null;
  function destroy(state) {
    if (state.disposed) return;
    if (state.kind === 'discovery') lastArea = state.origin ? { origin: state.origin, place: state.place, selected: state.selected } : null;
    // Save only data, never Leaflet-managed DOM or JS instance ids in HTMX history.
    // Rounded to about 100 m: HTMX keeps this HTML in localStorage. The detail map may be
    // centred between the visitor and the workshop, and needs no saved view anyway.
    if (state.map.getCenter && state.kind !== 'detail') { const center = state.map.getCenter(); state.container.dataset.mapView = JSON.stringify([Math.round(center.lat * 1000) / 1000, Math.round(center.lng * 1000) / 1000, state.map.getZoom()]); }
    state.container.dataset.selectedWorkshop = state.selected || '';
    state.disposed = true; state.sequence++; state.locationAttempt++;
    clearTimeout(state.timer); state.controller?.abort(); state.geocodeController?.abort(); state.uploadController?.abort();
    state.observer?.disconnect(); state.map.off(); state.map.remove(); state.container.replaceChildren();
    maps.delete(state.container);
  }
  // Private pages stay hx-history=false. Keep contributor drafts only in this
  // live page's memory, not localStorage/history HTML; logout/full navigation clears it.
  let submissionDraft = null;
  let draftSearch = '';
  function captureSubmissionDraft() {
    const form = document.querySelector(SUBMISSION);
    if (!form) return;
    draftSearch = window.location.search;
    submissionDraft = {};
    for (const field of form.elements) {
      if (!field.name || field.type === 'file' || field.type === 'submit' || field.type === 'button' || /password|token|secret|csrf|authorization/i.test(field.name)) continue;
      submissionDraft[field.name] = { value: field.value, checked: field.checked };
    }
  }
  function restoreSubmissionDraft() {
    const form = document.querySelector(SUBMISSION);
    if (!form || form.dataset.draftRestored) return;
    form.dataset.draftRestored = 'true'; // once, when the form first appears
    // A new form knows nothing of the last one's lookups, duplicate check or "Bukan, lanjut".
    dropLookups(); addLook = null; addShown = []; addDismissed = new Set();
    // A reload at step 2 keeps that history state on a page that starts at step 1: Back would do nothing.
    if (window.history.state?.tambahStep === 2) window.history.replaceState(null, '');
    // "Tambah bengkel ini" from the map search starts afresh: an older draft must not replace its name.
    if (!submissionDraft || (new URLSearchParams(window.location.search).has('name') && window.location.search !== draftSearch)) return;
    for (const field of form.elements) {
      const saved = submissionDraft[field.name]; if (!saved || field.type === 'file') continue;
      field.value = saved.value;
      if (field.type === 'checkbox' || field.type === 'radio') field.checked = saved.checked;
    }
    if (byId('image_url')?.value) text('photo-status', 'Foto diunggah.');
  }
  function currentAdminFilters() {
    const form = document.querySelector('form[hx-target="#data-list"]');
    const params = form ? new URLSearchParams(new FormData(form)) : new URLSearchParams(window.location.search);
    for (const name of ['search', 'filter', 'source']) if (!params.get(name)) params.delete(name);
    params.delete('offset');
    return params.toString();
  }
  // Phones are invited to the app only on Android and outside the installed web app; a closed banner
  // stays closed for 30 days. CSS picks the banner that fits the width.
  const APP_CLOSED = 'tambalban-app-closed';
  function initAppBanners() {
    const root = document.documentElement;
    if (root.dataset.appBanner) return; // once a page load: a close stays closed even if it can't be stored
    const installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    root.dataset.phoneApp = !installed && /Android/i.test(navigator.userAgent) ? 'yes' : 'no';
    let closed = 0;
    try { closed = Number(window.localStorage.getItem(APP_CLOSED)) || 0; } catch (_) { /* storage blocked: show it */ }
    root.dataset.appBanner = Date.now() - closed < 30 * 864e5 ? 'closed' : 'open';
  }
  function closeAppBanner() {
    document.documentElement.dataset.appBanner = 'closed';
    try { window.localStorage.setItem(APP_CLOSED, String(Date.now())); } catch (_) { /* not remembered */ }
    byId('main')?.focus({ preventScroll: true }); // the button that had focus is gone
  }
  function init(options = {}) {
    initAppBanners();
    window.basecoat?.initAll(options);
    for (const [form, controller] of uploads) if (!form.isConnected) { controller.abort(); uploads.delete(form); }
    restoreSubmissionDraft();
    for (const state of maps.values()) { if (!state.container.isConnected) destroy(state); else resize(state); }
    const containers = Array.from(document.querySelectorAll('[data-map]'));
    if (window.L) containers.forEach(mount);
    else if (containers.length) ensureLeaflet().then(() => containers.forEach(mount)).catch(() => {
      text('map-hint', 'Gagal memuat peta. Periksa koneksi lalu coba lagi.'); const retry = byId('retry-map'); if (retry) retry.hidden = false;
      byId('map-status')?.classList.add('has-error');
      text('pick-note', adding() ? 'Peta gagal dimuat. Cari alamat atau pakai lokasi saya, atau muat ulang halaman.' : 'Peta gagal dimuat. Isi koordinat manual atau muat ulang halaman.'); busy(false);
    });
    startHints();
    initList();
    initDetail();
    const list = byId('data-list');
    if (list && pagination?.list !== list) {
      pagination?.controller?.abort();
      pagination = { list, busy: false, filtering: false, filters: list.dataset.filters ?? currentAdminFilters(), exhausted: list.dataset.exhausted === 'true' };
    }
    updateBulkBar();
  }
  function dispose(target) {
    for (const [form, controller] of uploads) if (!target || target === form || target.contains?.(form)) { controller.abort(); uploads.delete(form); }
    for (const state of Array.from(maps.values())) if (!target || target === state.container || target.contains?.(state.container)) destroy(state);
    if (!target || target.id === 'page-shell' || target.id === 'data-wrap') { pagination?.controller?.abort(); pagination = null; }
    if (!target || target.id === 'page-shell') {
      bulkController?.abort(); bulkController = null;
      clearTimeout(listTimer); listController?.abort(); listSearch?.abort(); listObserver?.disconnect(); listObserver = null;
    }
  }
  function selectedIds() { return Array.from(document.querySelectorAll('.q-cb:checked')).map(box => box.dataset.id); }
  function updateBulkBar() {
    const bar = byId('bulk-bar'); if (!bar) return;
    const ids = selectedIds(); bar.classList.toggle('hidden', !ids.length); text('bulk-count', ids.length + ' dipilih');
    const all = document.querySelector('[data-select-all]');
    if (all) { const total = document.querySelectorAll('.q-cb').length; all.checked = total > 0 && ids.length === total; all.indeterminate = ids.length > 0 && ids.length < total; }
  }
  async function bulk(action) {
    if (bulkController) return;
    const ids = selectedIds(); const queue = byId('queue'); if (!ids.length || !queue) return;
    if (action === 'remove' && !window.confirm('Hapus ' + ids.length + ' kiriman?\n\nKiriman dan datanya hilang permanen, dan tidak bisa dikembalikan. Pengirim tidak mendapat penjelasan.')) return;
    const controller = new AbortController(); bulkController = controller;
    const buttons = Array.from(document.querySelectorAll('#bulk-bar button')); buttons.forEach(button => { button.disabled = true; });
    try {
      const response = await fetch('/api/admin/bulk/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }), signal: controller.signal });
      if (!response.ok) throw new Error();
      if (!queue.isConnected || bulkController !== controller) return;
      queue.querySelectorAll('li[data-id]').forEach(row => { if (ids.includes(row.dataset.id)) row.remove(); });
      const count = queue.querySelectorAll('li[data-id]').length;
      text('queue-count', count + ' menunggu, terlama dulu');
      if (!count) queue.innerHTML = '<li class="queue-empty">Antrian kosong. <a href="/admin/data?filter=tanpa-nomor">Lihat data tanpa nomor</a></li>';
      updateBulkBar(); toast(ids.length + (action === 'publish' ? ' kiriman diterbitkan.' : ' kiriman dihapus.'));
    } catch (error) { if (queue.isConnected && error.name !== 'AbortError') toast('Gagal memproses kiriman. Muat ulang antrian dan coba lagi.', true); }
    finally { if (bulkController === controller) bulkController = null; buttons.forEach(button => { if (button.isConnected) button.disabled = false; }); }
  }
  async function loadMore() {
    const state = pagination; const button = byId('load-more');
    if (!state || state.busy || state.filtering || !button) return;
    // Pagination belongs to the rendered dataset, not an unapplied edit.
    const params = new URLSearchParams(state.filters);
    const limit = Number(state.list.dataset.limit) || 100;
    const next = (Number(state.list.dataset.offset) || 0) + state.list.querySelectorAll('tr[data-id]').length;
    params.set('offset', String(next)); params.set('limit', String(limit));
    const controller = new AbortController(); state.controller = controller; state.busy = true; button.disabled = true; button.textContent = 'Memuat…';
    try {
      const response = await fetch('/api/admin/workshops?' + params, { signal: controller.signal });
      if (!response.ok) throw new Error();
      const html = await response.text();
      if (state !== pagination || state.controller !== controller || !state.list.isConnected) return;
      // Server returns authored/escaped fragments for subsequent pages.
      const fragment = document.createElement('template'); fragment.innerHTML = html;
      const rows = fragment.content.querySelectorAll('tr[data-id]');
      if (rows.length) { state.list.insertAdjacentHTML('beforeend', html); window.htmx?.process(state.list); }
      state.exhausted = rows.length < limit; state.list.dataset.exhausted = String(state.exhausted);
      button.hidden = state.exhausted;
    } catch (error) { if (state === pagination && error.name !== 'AbortError') toast('Gagal memuat data. Coba lagi.', true); }
    finally {
      if (state === pagination && state.controller === controller) {
        state.busy = false; state.controller = null;
        if (button.isConnected) { button.disabled = state.filtering; button.textContent = 'Muat lebih banyak'; }
      }
    }
  }
  document.addEventListener('click', event => {
    const open = event.target.closest?.('[data-dialog-open]');
    if (open) { const dialog = byId(open.dataset.dialogOpen); if (dialog) { open.setAttribute('aria-expanded', 'true'); dialog.showModal(); } return; }
    const close = event.target.closest?.('[data-dialog-close]'); if (close) { close.closest('dialog')?.close(); return; }
    if (event.target.id === 'q' && phone()) setSearching(true);
    // Close before navigation so an outgoing modal never leaves a stale top layer.
    const navigation = event.target.closest?.('dialog a'); if (navigation) navigation.closest('dialog')?.close();
    const link = event.target.closest?.('a[href^="/workshops/"]');
    if (link) fromList = link.closest('#results-list, .daftar-rows')?.querySelectorAll('li:not(.ad-slot)').length || 0;
    const chip = event.target.closest?.('[data-filter]');
    if (chip) { event.preventDefault(); chip.setAttribute('aria-pressed', String(chip.getAttribute('aria-pressed') !== 'true')); refreshList(); return; }
    // Tapping a row (not its links) chooses that workshop on the map.
    const row = event.target.closest?.('.result-row');
    if (row && !event.target.closest('a, button')) { selectWorkshop(row.dataset.workshopId); return; }
    const button = event.target.closest?.('[data-action]'); if (!button) return;
    const action = button.dataset.action;
    if (action === 'retry-map') { init(); refresh(); }
    else if (action === 'locate') { if (button.closest?.('#suggest')) closeSearch(); locate(); }
    else if (action === 'search-open') openSearch();
    else if (action === 'search-close') closeSearch();
    else if (action === 'search-clear') {
      const input = byId('q') || byId('daftar-q');
      if (!input) return;
      input.value = '';
      if (input.id === 'q') suggest(); else { button.hidden = true; listIntent(); refreshList(); }
      input.focus();
    }
    else if (action === 'list-retry') { event.preventDefault(); refreshList(); }
    else if (action === 'search-place') searchPlace();
    else if (action === 'city') {
      const state = discovery(); const { city, lat, lon } = button.dataset;
      const at = [Number(lat), Number(lon)]; const from = 'pusat ' + city;
      if (state) showArea(state, at, { label: city, from }, 12);
      else if (byId('daftar')) { listIntent(); listArea = { at, from }; refreshList(); }
    }
    else if (action === 'geocode') geocode();
    else if (action === 'step-next') stepNext(button);
    else if (action === 'step-back') {
      if (!phone()) byId('pick')?.focus();
      else if (window.history.state?.tambahStep === 2) window.history.back();
      else showStep(1);
    }
    else if (action === 'copy-address') copyAddress(button.dataset.address);
    else if (action === 'app-close') closeAppBanner();
    else if (action === 'bulk-publish') bulk('publish');
    else if (action === 'bulk-remove') bulk('remove');
    else if (action === 'bulk-clear') { document.querySelectorAll('.q-cb').forEach(box => { box.checked = false; }); updateBulkBar(); }
    else if (action === 'load-more') loadMore();
    else if (action === 'toggle-password') { const input = byId(button.getAttribute('aria-controls')); if (input) { const visible = input.type === 'password'; input.type = visible ? 'text' : 'password'; button.setAttribute('aria-pressed', String(visible)); } }
  });
  // "Kembali" steps back when the previous page is ours: the browser says so, or (without the Navigation API)
  // this page was opened from a list. Otherwise its own link runs. Capture phase: before htmx.
  document.addEventListener('click', event => {
    const back = event.target.closest?.('a[data-action="back"]');
    if (!back || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (!(window.navigation ? window.navigation.canGoBack : back.closest('[data-from-list]'))) return;
    event.preventDefault(); event.stopPropagation(); window.history.back();
  }, true);
  if (navigator.serviceWorker) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  document.addEventListener('submit', event => {
    if (event.target.id === 'daftar-search') { event.preventDefault(); listIntent(); refreshList(); if (phone()) byId('daftar-q')?.blur?.(); return; }
    if (event.target.id !== 'discovery-search') return;
    event.preventDefault(); suggest();
    if (phone()) byId('q')?.blur?.(); // hide the keyboard, keep the results
  });
  const isSearch = id => id === 'q' || id === 'daftar-q';
  document.addEventListener('input', event => {
    if (event.target.form?.matches?.(SUBMISSION)) captureSubmissionDraft();
    if (event.target.id === 'q') { stopHints(); if (phone()) setSearching(true); suggest(); }
    if (event.target.id !== 'daftar-q') return;
    stopHints();
    const clear = byId('daftar-clear'); if (clear) clear.hidden = !event.target.value;
    // The list is the result: refresh it once typing pauses.
    listIntent(); listController?.abort(); clearTimeout(listTimer); listTimer = setTimeout(refreshList, 300);
  });
  // Not on focus alone: tabbing past the field must not make the rest of the page inert.
  document.addEventListener('focusin', event => { if (isSearch(event.target.id)) stopHints(); });
  document.addEventListener('focusout', event => { if (isSearch(event.target.id)) startHints(); });
  document.addEventListener('change', event => {
    if (['lat', 'lon'].includes(event.target.id)) syncPin();
    if (event.target.id === 'photo') uploadPhoto(event.target);
    if (event.target.matches?.('[data-select-all]')) document.querySelectorAll('.q-cb').forEach(box => { box.checked = event.target.checked; });
    if (event.target.matches?.('.q-cb, [data-select-all]')) updateBulkBar();
  });
  document.addEventListener('keydown', event => {
    if (event.target.id === 'addr' && event.key === 'Enter') { event.preventDefault(); geocode(); }
    else if (event.key === 'Escape' && (event.target.closest?.('.search-bar') || document.querySelector('.discovery.is-searching'))) {
      event.preventDefault();
      const input = byId('q');
      if (input?.value) { input.value = ''; suggest(); input.focus(); } else closeSearch();
    }
  });
  document.addEventListener('htmx:beforeRequest', event => {
    const adds = event.detail.elt?.matches?.(SUBMISSION);
    if (adds && !addPoint()) { event.preventDefault(); toast('Pilih titik bengkel di peta dulu.', true); if (phone()) showStep(1); return; }
    // Sending now would save without the photo.
    if (uploads.has(event.detail.elt)) { event.preventDefault(); toast('Foto masih diunggah. Tunggu sebentar, lalu kirim lagi.', true); return; }
    if (adds) dropLookups(); // sent with this pin: it stays, also if the server says no
    if (event.detail.elt?.closest?.('form[hx-target="#data-list"]')) {
      pagination?.controller?.abort();
      if (pagination) {
        pagination.controller = null; pagination.busy = false; pagination.filtering = true;
        pagination.filterXhr = event.detail.xhr; pagination.nextFilters = currentAdminFilters();
        const button = byId('load-more'); if (button) { button.disabled = true; button.textContent = 'Muat lebih banyak'; }
      }
    }
  });
  document.addEventListener('htmx:afterRequest', event => {
    if (pagination && pagination.filterXhr === event.detail.xhr) {
      pagination.filtering = false;
      const button = byId('load-more'); if (button) button.disabled = pagination.busy;
    }
  });
  document.addEventListener('htmx:afterSwap', event => {
    if (event.detail.target?.id === 'data-list' && pagination && pagination.filterXhr === event.detail.xhr) {
      pagination.filters = pagination.nextFilters; pagination.list.dataset.filters = pagination.filters;
      pagination.list.dataset.offset = '0';
    }
  });
  document.addEventListener('htmx:configRequest', event => {
    if (event.detail.path === '/api/admin/workshops') {
      for (const name of ['search', 'filter', 'source']) if (event.detail.parameters[name] === '') delete event.detail.parameters[name];
    }
  });
  document.addEventListener('htmx:beforeSwap', event => {
    // "Bengkel tidak ditemukan" is a page worth showing, not a failed load.
    if (event.detail.target?.id === 'page-shell' && event.detail.xhr?.status === 404) { event.detail.shouldSwap = true; event.detail.isError = false; }
    if (event.detail.shouldSwap === false) return;
    const target = event.detail.target;
    if (target?.id === 'data-list' && pagination?.filterXhr && event.detail.xhr !== pagination.filterXhr) {
      event.detail.shouldSwap = false; return;
    }
    if (target?.id === 'page-shell') {
      captureSubmissionDraft();
      document.querySelectorAll('dialog[open]').forEach(dialog => { dialog._destroy?.(); dialog.close(); });
    }
    dispose(target);
  });
  document.addEventListener('htmx:afterSettle', event => {
    init();
    if (event.detail.target?.id === 'data-list') {
      const count = byId('data-list')?.querySelectorAll('tr[data-id]').length || 0;
      const old = byId('load-more');
      if (pagination) {
        pagination.exhausted = count < (Number(pagination.list.dataset.limit) || 100);
        pagination.list.dataset.exhausted = String(pagination.exhausted);
        if (old) old.hidden = pagination.exhausted;
      }
    }
    if (event.detail.target?.id === 'page-shell') byId('main')?.focus({ preventScroll: true });
  });
  // Publish and unpublish replace a whole table row: put focus back on it.
  document.addEventListener('htmx:oobAfterSwap', event => { event.target.closest?.('tr[data-id]')?.querySelector('.data-actions a, .data-actions button')?.focus(); });
  document.addEventListener('htmx:beforeHistorySave', () => {
    // The snapshot goes to localStorage: no distances measured from the visitor in it (spec 7).
    for (const post of document.querySelectorAll('.patok')) post.replaceChildren();
    unmeasureList();
    for (const element of document.querySelectorAll('.detail-post, .detail-straight')) element.hidden = true;
    // Serialize clean map containers, then restore live DOM if no swap follows.
    for (const field of document.querySelectorAll('input, textarea, select')) {
      if (field.type === 'password' || field.type === 'file' || /password|token|secret|csrf|authorization/i.test(field.name || '') || /password/i.test(field.autocomplete || '')) continue;
      if (field.type === 'hidden' && field.name !== 'image_url') continue;
      if (field.type === 'checkbox' || field.type === 'radio') field.defaultChecked = field.checked;
      else if (field.tagName === 'SELECT') for (const option of field.options) option.defaultSelected = option.selected;
      else field.defaultValue = field.value;
    }
    captureSubmissionDraft();
    document.querySelectorAll('dialog[open]').forEach(dialog => { dialog._destroy?.(); dialog.close(); });
    dispose(); queueMicrotask(() => init({ force: true }));
  });
  document.addEventListener('htmx:historyRestore', () => init({ force: true }));
  // Step 2 of the add form is a history entry of its own. Caught before htmx, which would otherwise
  // reload /submit from the server when step 1's entry is one of its own.
  window.addEventListener('popstate', event => {
    const flow = adding(); if (!flow || window.location.pathname !== '/submit') return;
    const step = event.state?.tambahStep === 2 && addPoint() ? 2 : 1;
    if (String(step) === flow.dataset.step) return;
    event.stopImmediatePropagation(); showStep(step);
    if (step === 2) resumeStep(addPoint());
  }, true);
  document.addEventListener('htmx:sendError', () => toast('Koneksi terputus. Periksa koneksi dan coba lagi.', true));
  // A boosted page that answers 4xx/5xx is not swapped in, so say something.
  document.addEventListener('htmx:responseError', event => { if (event.detail.target?.id === 'page-shell') toast('Halaman tidak bisa dimuat. Coba lagi.', true); });
  window.addEventListener('resize', () => {
    if (!phone()) setSearching(false);
    for (const state of maps.values()) { resize(state); if (state.kind === 'discovery') schedule(state); }
  });
  function refresh() { const state = discovery(); if (state) load(state); }
  if (window.htmx) {
    // Only authored API form fragments accept 4xx/5xx. Never replace the shell
    // with an error body selected as if it were a successful page navigation.
    window.htmx.config.responseHandling = [{ code: '204', swap: false }, { code: '[23]..', swap: true }, { code: '[45]..', swap: false, error: true }, { code: '...', swap: false }];
    document.addEventListener('htmx:beforeSwap', event => {
      if (event.detail.target?.id !== 'toast') return;
      event.detail.shouldSwap = true; event.detail.isError = false;
      const path = event.detail.pathInfo?.requestPath || '';
      // A new tab keeps whatever is typed in the edit form.
      if (event.detail.xhr?.status === 401 && path.startsWith('/api/admin/') && !path.endsWith('/login')) {
        event.detail.serverResponse = '<div class="alert notice-error" role="alert"><p>Sesi admin sudah berakhir. <a href="/admin/login" target="_blank" rel="noopener">Masuk lagi di tab baru</a>, lalu coba lagi.</p></div>';
      }
    });
  }
  window.TambalBanUI = Object.freeze({ init, dispose, refresh });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => init()); else init();
})();
