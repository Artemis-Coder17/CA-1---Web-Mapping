// Flood Watch Ireland — map.js
// Leaflet handles all map rendering; Django/PostGIS does the spatial queries.

const MAP_CENTRE = [52.97, -6.35];
const MAP_ZOOM   = 10;

const map = L.map('map', { center: MAP_CENTRE, zoom: MAP_ZOOM, zoomControl: true });

// ── Tile layers ──────────────────────────────────────────────────────────────
const TILES = {
  osm: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
  }),
};
let activeTileKey = 'osm';
TILES.osm.addTo(map);

// ── Layer groups ─────────────────────────────────────────────────────────────
const floodZoneLayer = L.layerGroup().addTo(map);
const riverLayer     = L.layerGroup().addTo(map);
const assetLayer     = L.layerGroup().addTo(map);
const highlightLayer = L.layerGroup().addTo(map);
// Report markers use a cluster group so dense areas stay readable
const reportCluster  = L.markerClusterGroup({ maxClusterRadius: 50 }).addTo(map);

let heatLayer    = null;   // created on demand, removed when toggled off
let heatActive   = false;
let allReportPts = [];     // cached [lat, lng] pairs for the heatmap

// Prevents the map click handler (Q4) from firing right after a zone click (Q1–Q3)
let zoneClickHandled = false;
// Tracks the pending report position when the modal is open
let pendingReportLatLng = null;

// ── Legend ───────────────────────────────────────────────────────────────────
const legend = L.control({ position: 'bottomright' });
legend.onAdd = function () {
  const div = L.DomUtil.create('div', 'legend-control');
  div.innerHTML = `
    <div class="legend-title">
      Map Legend
      <button class="legend-toggle" title="Collapse legend" aria-label="Toggle legend">&#8964;</button>
    </div>
    <div class="legend-body">
      <div class="legend-row"><span class="legend-swatch" style="background:#d73027;"></span> Zone A — High Risk</div>
      <div class="legend-row"><span class="legend-swatch" style="background:#fc8d59;"></span> Zone B — Moderate</div>
      <div class="legend-row"><span class="legend-swatch" style="background:#fee090;"></span> Zone AO — Overtopping</div>
      <div class="legend-row" style="margin-top:6px;"><span class="legend-line" style="background:#1a6faf;"></span> Rivers</div>
      <div class="legend-row"><span style="width:14px;height:14px;border-radius:50%;background:#e74c3c;display:inline-block;flex-shrink:0;"></span> Fire Station</div>
      <div class="legend-row"><span style="width:14px;height:14px;border-radius:50%;background:#8e44ad;display:inline-block;flex-shrink:0;"></span> Hospital</div>
      <div class="legend-row"><span style="width:14px;height:14px;border-radius:50%;background:#2980b9;display:inline-block;flex-shrink:0;"></span> Garda Station</div>
      <div class="legend-row" style="margin-top:6px;"><span style="width:14px;height:14px;border-radius:3px;background:#d62828;display:inline-block;flex-shrink:0;"></span> Incident Report</div>
    </div>
  `;
  div.querySelector('.legend-toggle').addEventListener('click', function () {
    const body = div.querySelector('.legend-body');
    const collapsed = body.style.display === 'none';
    body.style.display = collapsed ? '' : 'none';
    this.innerHTML = collapsed ? '&#8964;' : '&#8963;';
    this.title = collapsed ? 'Collapse legend' : 'Expand legend';
  });
  return div;
};
legend.addTo(map);

// ── Geolocation control ───────────────────────────────────────────────────────
const LocateControl = L.Control.extend({
  options: { position: 'topleft' },
  onAdd() {
    const btn = L.DomUtil.create('div', 'leaflet-bar leaflet-control leaflet-control-locate');
    btn.innerHTML = '<a title="Find my location" href="#" role="button">📍</a>';
    L.DomEvent.on(btn, 'click', (e) => {
      L.DomEvent.stopPropagation(e);
      L.DomEvent.preventDefault(e);
      map.locate({ setView: true, maxZoom: 15 });
    });
    return btn;
  },
});
map.addControl(new LocateControl());

map.on('locationfound', (e) => {
  highlightLayer.clearLayers();
  L.circleMarker(e.latlng, { radius: 10, color: '#0096c7', fillColor: '#0096c7', fillOpacity: .7 })
    .bindPopup('You are here').addTo(highlightLayer).openPopup();
  showToast('Located you on the map');
});
map.on('locationerror', () => showToast('Could not get your location'));

// ── Zone styling ──────────────────────────────────────────────────────────────
const ZONE_STYLES = {
  A:  { fillColor: '#d73027', color: '#a50f15', fillOpacity: .45, weight: 1 },
  B:  { fillColor: '#fc8d59', color: '#e34a33', fillOpacity: .40, weight: 1 },
  AO: { fillColor: '#fee090', color: '#d95f0e', fillOpacity: .45, weight: 1 },
};
function zoneStyle(feature) {
  return ZONE_STYLES[feature.properties.risk_level] || ZONE_STYLES['A'];
}

// ── Asset icons ───────────────────────────────────────────────────────────────
const ASSET_COLOURS = { fire_station: '#e74c3c', hospital: '#8e44ad', garda: '#2980b9' };
const ASSET_ICONS   = { fire_station: 'bi-fire', hospital: 'bi-heart-pulse-fill', garda: 'bi-shield-fill' };

function assetIcon(type, highlighted = false) {
  const colour = highlighted ? '#f39c12' : (ASSET_COLOURS[type] || '#555');
  const cls    = ASSET_ICONS[type] || 'bi-geo-alt-fill';
  return L.divIcon({
    html: `<div style="background:${colour};width:28px;height:28px;border-radius:50%;
             display:flex;align-items:center;justify-content:center;
             border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)">
             <i class="${cls}" style="color:#fff;font-size:13px"></i></div>`,
    className: '', iconSize: [28, 28], iconAnchor: [14, 14],
  });
}

// ── Report marker icon — colour coded by severity ─────────────────────────────
const SEV_COLOURS = { low: '#2d6a4f', medium: '#e9c46a', high: '#f4a261', critical: '#d62828' };

function reportIcon(severity) {
  const colour = SEV_COLOURS[severity] || '#888';
  return L.divIcon({
    html: `<div style="background:${colour};width:26px;height:26px;border-radius:4px;
             display:flex;align-items:center;justify-content:center;
             border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);
             transform:rotate(45deg)">
             <i class="bi bi-exclamation" style="color:#fff;font-size:14px;transform:rotate(-45deg)"></i></div>`,
    className: '', iconSize: [26, 26], iconAnchor: [13, 13],
  });
}

// ── Stats ─────────────────────────────────────────────────────────────────────
function updateStats(zones, rivers, reports) {
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val ?? '—'; };
  set('statZones',      zones);   set('statZonesMob',   zones);
  set('statRivers',     rivers);  set('statRiversMob',  rivers);
  set('statReports',    reports); set('statReportsMob', reports);
}

// ── API helpers ───────────────────────────────────────────────────────────────
async function apiFetch(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data.results ?? data;
}

function apiUrl(endpoint, params = {}) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
  return `/api/${endpoint}/${qs.toString() ? '?' + qs : ''}`;
}

// ── Load layers ───────────────────────────────────────────────────────────────
async function loadFloodZones() {
  floodZoneLayer.clearLayers();
  const params = {};
  const risk   = document.getElementById('riskFilter').value;
  const county = document.getElementById('countyFilter').value;
  if (risk)   params.risk_level = risk;
  if (county) params.county     = county;

  try {
    const geojson  = await apiFetch(apiUrl('flood-zones', params));
    const features = geojson.features || [];

    L.geoJSON(geojson, {
      style: zoneStyle,
      onEachFeature(feature, layer) {
        const p  = feature.properties;
        const id = feature.id;
        layer.bindPopup(
          `<strong>${p.name}</strong><br>
           Risk: <b>${p.risk_level}</b> &mdash; ${p.county}<br>
           Catchment: ${p.river_catchment}<br>
           Area: ${p.area_km2} km²<br>
           <small style="color:#888">Click to run spatial queries</small>`
        );
        layer.on('mouseover', () => layer.setStyle({ ...zoneStyle(feature), fillOpacity: .75, weight: 2 }));
        layer.on('mouseout',  () => layer.setStyle(zoneStyle(feature)));
        layer.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          zoneClickHandled = true;
          runZoneQueries(id, p.name);
        });
      },
    }).addTo(floodZoneLayer);

    if (features.length > 0) {
      try { map.fitBounds(floodZoneLayer.getBounds(), { padding: [20, 20] }); } catch (_) {}
    }
    return features.length;
  } catch (err) {
    console.error('loadFloodZones:', err);
    return 0;
  }
}

async function loadRivers() {
  riverLayer.clearLayers();
  const county = document.getElementById('countyFilter').value;
  try {
    const geojson = await apiFetch(apiUrl('rivers', county ? { county } : {}));
    L.geoJSON(geojson, {
      style: { color: '#1a6faf', weight: 3, opacity: .8 },
      onEachFeature(feature, layer) {
        const p = feature.properties;
        layer.bindPopup(`<strong>${p.name}</strong><br>County: ${p.county}<br>Length: ${p.length_km} km`);
      },
    }).addTo(riverLayer);
    return (geojson.features || []).length;
  } catch (err) {
    console.error('loadRivers:', err);
    return 0;
  }
}

async function loadRiskAssets() {
  assetLayer.clearLayers();
  const params     = {};
  const county     = document.getElementById('countyFilter').value;
  const assetType  = document.getElementById('assetTypeFilter').value;
  if (county)    params.county     = county;
  if (assetType) params.asset_type = assetType;

  try {
    const geojson = await apiFetch(apiUrl('risk-assets', params));
    L.geoJSON(geojson, {
      pointToLayer: (f, ll) => L.marker(ll, { icon: assetIcon(f.properties.asset_type) }),
      onEachFeature(feature, layer) {
        const p = feature.properties;
        layer.bindPopup(
          `<strong>${p.name}</strong>
           ${p.is_critical ? '<span class="badge bg-danger ms-1">Critical</span>' : ''}<br>
           Type: ${p.asset_type.replace('_', ' ')}<br>
           County: ${p.county}<br>
           ${p.address ? p.address + '<br>' : ''}
           Population served: ${(p.population_served || 0).toLocaleString()}`
        );
      },
    }).addTo(assetLayer);
    return (geojson.features || []).length;
  } catch (err) {
    console.error('loadRiskAssets:', err);
    return 0;
  }
}

async function loadReports() {
  reportCluster.clearLayers();
  allReportPts = [];

  try {
    const geojson  = await apiFetch('/api/reports/?page_size=500');
    const features = geojson.features || [];

    features.forEach(f => {
      const p          = f.properties;
      const [lng, lat] = f.geometry.coordinates;
      allReportPts.push([lat, lng]);

      const marker = L.marker([lat, lng], { icon: reportIcon(p.severity) });
      const photoHtml = p.photo_url
        ? `<br><a href="${p.photo_url}" target="_blank"><img src="${p.photo_url}" style="max-width:100%;border-radius:6px;margin-top:6px;"></a>`
        : '';
      marker.bindPopup(
        `<strong>${p.severity.toUpperCase()} flood report</strong><br>
         ${p.reporter_name ? `By: ${p.reporter_name}<br>` : ''}
         ${p.description ? p.description + '<br>' : ''}
         ${p.flood_zone_name ? `Zone: ${p.flood_zone_name}<br>` : ''}
         <small style="color:#888">${new Date(p.reported_at).toLocaleString()}</small>
         ${photoHtml}`
      );
      reportCluster.addLayer(marker);
    });

    // Rebuild heatmap if it was active
    if (heatActive) refreshHeatmap();
    return features.length;
  } catch (err) {
    console.error('loadReports:', err);
    return 0;
  }
}

async function loadAllLayers() {
  const [zones, rivers] = await Promise.all([
    loadFloodZones(), loadRivers(), loadRiskAssets(),
  ]);
  const reports = await loadReports();
  updateStats(zones, rivers, reports);

  const overlay = document.getElementById('loadingOverlay');
  if (overlay) {
    overlay.classList.add('hidden');
    setTimeout(() => overlay.remove(), 500);
  }
}

// ── Heatmap ───────────────────────────────────────────────────────────────────
function refreshHeatmap() {
  if (heatLayer) map.removeLayer(heatLayer);
  if (allReportPts.length === 0) return;
  heatLayer = L.heatLayer(allReportPts, {
    radius: 35,
    blur: 20,
    maxZoom: 10,
    max: 1.0,
    gradient: { 0.2: '#0077b6', 0.5: '#f4a261', 1.0: '#d62828' },
  }).addTo(map);
}

// ── Spatial queries panel ─────────────────────────────────────────────────────
function showResults(title, html) {
  const el = document.getElementById('queryResults');
  if (!el) return;
  el.innerHTML = `
    <hr class="my-2">
    <div class="d-flex align-items-center justify-content-between mb-2">
      <span class="small fw-semibold">${title}</span>
      <button onclick="clearResults()" class="btn btn-sm btn-outline-secondary py-0 px-2" style="font-size:.7rem;">Clear</button>
    </div>
    ${html}`;
  el.classList.remove('d-none');

  // Auto-open the Spatial Queries accordion so results are visible
  const acc = document.getElementById('accQueries');
  if (acc && !acc.classList.contains('show')) {
    new bootstrap.Collapse(acc, { show: true });
  }
}

function clearResults() {
  const el = document.getElementById('queryResults');
  if (!el) return;
  el.classList.add('d-none');
  el.innerHTML = '';
}

function showLoading() {
  showResults('Running queries…',
    '<div class="text-center text-muted py-3"><div class="spinner-border spinner-border-sm me-1"></div> Querying PostGIS…</div>'
  );
}

// Q1 + Q2 + Q3 — zone queries run in parallel when a flood zone is clicked
async function runZoneQueries(zoneId, zoneName) {
  highlightLayer.clearLayers();
  showLoading();

  const radiusKm = parseFloat(document.getElementById('bufferRadius').value) || 2;

  const safeJson = async (url) => {
    const r    = await fetch(url);
    const text = await r.text();
    try { return JSON.parse(text); } catch { return { error: `HTTP ${r.status}` }; }
  };

  try {
    const [withinRes, riversRes, bufferRes] = await Promise.all([
      safeJson(`/api/flood-zones/${zoneId}/assets-within/`),
      safeJson(`/api/flood-zones/${zoneId}/intersecting-rivers/`),
      safeJson(`/api/flood-zones/${zoneId}/buffer/?radius_km=${radiusKm}`),
    ]);

    const withinFeats = withinRes.error ? [] : (withinRes.assets?.features || []);
    const riversList  = riversRes.error ? [] : (riversRes.rivers?.features || []);
    const bufferFeats = bufferRes.error ? [] : (bufferRes.assets?.features || []);

    bufferFeats.forEach(f => {
      const [lng, lat] = f.geometry.coordinates;
      L.marker([lat, lng], { icon: assetIcon(f.properties.asset_type, true) })
        .bindPopup(`<strong>${f.properties.name}</strong><br>${f.properties.distance_km} km from zone`)
        .addTo(highlightLayer);
    });

    const none = '<li class="list-group-item text-muted fst-italic py-1">None found</li>';
    const assetRows = (feats) => feats.length
      ? feats.map(f => `
          <li class="list-group-item d-flex justify-content-between align-items-start py-1 gap-2">
            <span>${f.properties.name}</span>
            <span class="badge bg-secondary rounded-pill flex-shrink-0">${f.properties.asset_type.replace('_',' ')}</span>
          </li>`).join('') : none;

    const riverRows = riversList.length
      ? riversList.map(r => `
          <li class="list-group-item d-flex justify-content-between align-items-start py-1 gap-2">
            <span>${r.properties.name}</span>
            <span class="badge bg-primary rounded-pill flex-shrink-0">${r.properties.length_km} km</span>
          </li>`).join('') : none;

    const bufferRows = bufferRes.error
      ? '<li class="list-group-item text-muted fst-italic py-1">Unavailable for this zone</li>'
      : (bufferFeats.length
          ? bufferFeats.map(f => `
              <li class="list-group-item d-flex justify-content-between align-items-start py-1 gap-2">
                <span>${f.properties.name}</span>
                <span class="badge bg-warning text-dark rounded-pill flex-shrink-0">${f.properties.distance_km} km</span>
              </li>`).join('')
          : none);

    showResults(zoneName, `
      <p class="text-muted mb-1" style="font-size:.7rem;text-transform:uppercase;font-weight:600;">Assets inside zone</p>
      <ul class="list-group list-group-flush mb-3" style="font-size:.8rem;">${assetRows(withinFeats)}</ul>

      <p class="text-muted mb-1" style="font-size:.7rem;text-transform:uppercase;font-weight:600;">Rivers crossing zone</p>
      <ul class="list-group list-group-flush mb-3" style="font-size:.8rem;">${riverRows}</ul>

      <p class="text-muted mb-1" style="font-size:.7rem;text-transform:uppercase;font-weight:600;">Assets within ${radiusKm} km</p>
      <ul class="list-group list-group-flush" style="font-size:.8rem;">${bufferRows}</ul>
    `);
  } catch (err) {
    showResults(zoneName, `<p class="text-danger small">Could not run queries: ${err.message}</p>`);
  }
}

// Q4 + Q5 — click anywhere: nearest assets (Q4) and nearby reports (Q5) in one panel
map.on('click', async function (e) {
  if (zoneClickHandled) { zoneClickHandled = false; return; }

  const { lat, lng } = e.latlng;
  highlightLayer.clearLayers();
  showLoading();

  L.circleMarker([lat, lng], {
    radius: 8, color: '#f39c12', fillColor: '#f39c12', fillOpacity: .9, weight: 2,
  }).bindPopup('Search point').addTo(highlightLayer);

  try {
    const limit    = parseInt(document.getElementById('proximityLimit').value) || 3;
    const radiusKm = parseFloat(document.getElementById('bufferRadius').value) || 2;

    // Run Q4 (nearest assets) and Q5 (nearby reports) in parallel
    const [assetRes, reportRes] = await Promise.all([
      fetch(`/api/risk-assets/nearest/?lat=${lat}&lng=${lng}&limit=${limit}`).then(r => r.json()).catch(() => ({ assets: null })),
      fetch(`/api/reports/nearby/?lat=${lat}&lng=${lng}&radius_km=${radiusKm}`).then(r => r.json()).catch(() => ({ features: [] })),
    ]);

    const assetFeats  = assetRes.assets?.features || [];
    const reportFeats = reportRes.reports?.features || [];

    assetFeats.forEach(f => {
      const [fLng, fLat] = f.geometry.coordinates;
      L.polyline([[lat, lng], [fLat, fLng]], { color: '#f39c12', weight: 2, dashArray: '5,5' }).addTo(highlightLayer);
      L.marker([fLat, fLng], { icon: assetIcon(f.properties.asset_type, true) })
        .bindPopup(`<strong>${f.properties.name}</strong><br>${f.properties.distance_km} km away`)
        .addTo(highlightLayer);
    });

    const none = '<li class="list-group-item text-muted fst-italic py-1">None found</li>';

    const assetRows = assetFeats.length
      ? assetFeats.map(f => `
          <li class="list-group-item d-flex justify-content-between align-items-start py-1 gap-2">
            <span>${f.properties.name}</span>
            <span class="badge bg-success rounded-pill flex-shrink-0">${f.properties.distance_km} km</span>
          </li>`).join('')
      : none;

    const SEV_BADGE = { low: '#2d6a4f', medium: '#e9c46a', high: '#f4a261', critical: '#d62828' };
    const reportRows = reportFeats.length
      ? reportFeats.map(f => {
          const p = f.properties;
          const col = SEV_BADGE[p.severity] || '#888';
          const dist = p.distance_km != null ? ` — ${p.distance_km} km` : '';
          return `<li class="list-group-item d-flex justify-content-between align-items-start py-1 gap-2">
            <span>${p.description || p.severity + ' incident'}${dist}</span>
            <span class="badge rounded-pill flex-shrink-0" style="background:${col};color:${p.severity==='medium'?'#333':'#fff'}">${p.severity}</span>
          </li>`;
        }).join('')
      : none;

    showResults(`Nearest to (${lat.toFixed(3)}, ${lng.toFixed(3)})`, `
      <p class="text-muted mb-1" style="font-size:.7rem;text-transform:uppercase;font-weight:600;">Nearest assets (Q4)</p>
      <ul class="list-group list-group-flush mb-3" style="font-size:.8rem;">${assetRows}</ul>
      <p class="text-muted mb-1" style="font-size:.7rem;text-transform:uppercase;font-weight:600;">Nearby flood reports within ${radiusKm} km (Q5)</p>
      <ul class="list-group list-group-flush" style="font-size:.8rem;">${reportRows}</ul>
    `);
  } catch (err) {
    showResults('Proximity query', `<p class="text-danger small">Query error: ${err.message}</p>`);
  }
});

// Q5 — right-click (desktop) opens the report modal at that location
map.on('contextmenu', (e) => {
  pendingReportLatLng = e.latlng;
  const coords = document.getElementById('reportCoords');
  if (coords) coords.textContent = `${e.latlng.lat.toFixed(5)}, ${e.latlng.lng.toFixed(5)}`;
  openReportModal();
});

// Long-press on mobile (600 ms hold) — same behaviour as right-click on desktop
let _longPressTimer = null;
map.on('touchstart', (e) => {
  if (e.originalEvent.touches.length !== 1) return;
  _longPressTimer = setTimeout(() => {
    const latlng = map.layerPointToLatLng(map.mouseEventToLayerPoint(e.originalEvent.touches[0]));
    pendingReportLatLng = latlng;
    const coords = document.getElementById('reportCoords');
    if (coords) coords.textContent = `${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}`;
    openReportModal();
  }, 600);
});
map.on('touchend touchmove', () => {
  clearTimeout(_longPressTimer);
  _longPressTimer = null;
});

// ── Report modal ──────────────────────────────────────────────────────────────
function openReportModal() {
  document.getElementById('reportBackdrop').classList.add('open');
}

function closeReportModal() {
  document.getElementById('reportBackdrop').classList.remove('open');
  document.getElementById('reportForm').reset();
  const fn = document.getElementById('photoFileName');
  if (fn) fn.textContent = '';
  pendingReportLatLng = null;
}

async function submitReport(e) {
  e.preventDefault();
  if (!pendingReportLatLng) return;

  const btn = document.getElementById('reportSubmit');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Submitting…';

  const severity    = document.querySelector('input[name="severity"]:checked').value;
  const description = document.getElementById('reportDesc').value.trim();
  const name        = document.getElementById('reportName').value.trim();
  const photoFile   = document.getElementById('reportPhotoInput').files[0];

  // Build a WKT point for the location field
  const wkt = `POINT(${pendingReportLatLng.lng} ${pendingReportLatLng.lat})`;

  const formData = new FormData();
  formData.append('location', wkt);
  formData.append('severity', severity);
  if (description) formData.append('description', description);
  if (name)        formData.append('reporter_name', name);
  if (photoFile)   formData.append('photo', photoFile);

  try {
    // Need the CSRF token for DRF's SessionAuthentication
    const csrfToken = getCsrfToken();
    const res = await fetch('/api/reports/', {
      method:  'POST',
      headers: csrfToken ? { 'X-CSRFToken': csrfToken } : {},
      body:    formData,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(JSON.stringify(err));
    }

    closeReportModal();
    showToast('Report submitted — thank you!');
    await loadReports();
    // Update the report count in the stats bar
    const count = document.getElementById('statReports');
    if (count) count.textContent = parseInt(count.textContent || 0) + 1;
  } catch (err) {
    console.error('submitReport:', err);
    showToast('Submission failed — check console');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="bi bi-send me-1"></i>Submit Report';
  }
}

// CSRF token for Django session auth — reads from the cookie
function getCsrfToken() {
  return document.cookie.split(';')
    .map(c => c.trim())
    .find(c => c.startsWith('csrftoken='))
    ?.split('=')?.[1] ?? null;
}

// ── Toast notification ────────────────────────────────────────────────────────
function showToast(msg) {
  const t = document.createElement('div');
  t.className = 'fw-toast';
  t.textContent = msg;
  document.body.appendChild(t);
  // The CSS animation removes itself; we clean up the DOM node after it's done
  setTimeout(() => t.remove(), 2900);
}

// ── County dropdown ───────────────────────────────────────────────────────────
async function populateCounties() {
  try {
    const data     = await fetch('/api/flood-zones/').then(r => r.json());
    const features = data.results?.features || [];
    const counties = [...new Set(features.map(f => f.properties.county).filter(Boolean))].sort();
    const sel      = document.getElementById('countyFilter');
    counties.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c; opt.textContent = c;
      sel.appendChild(opt);
    });
  } catch (err) {
    console.warn('populateCounties:', err);
  }
}

// ── DOMContentLoaded — wire up all UI ─────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {

  // Mobile sidebar + hamburger menu — fully manual, no Bootstrap Collapse API
  const sidebar       = document.getElementById('sidebar');
  const backdrop      = document.getElementById('sidebarBackdrop');
  const navMenu       = document.getElementById('mobileMenu');
  const menuToggleBtn = document.getElementById('mobileMenuToggle');

  const closeMenu   = () => { navMenu.classList.remove('menu-open'); menuToggleBtn?.setAttribute('aria-expanded', 'false'); };
  const toggleMenu  = () => { const open = navMenu.classList.toggle('menu-open'); menuToggleBtn?.setAttribute('aria-expanded', String(open)); };
  const openSidebar = () => { sidebar.classList.add('open'); backdrop.classList.add('open'); closeMenu(); };
  const closeSidebar = () => { sidebar.classList.remove('open'); backdrop.classList.remove('open'); };

  menuToggleBtn?.addEventListener('click', toggleMenu);
  document.getElementById('sidebarToggle')?.addEventListener('click', openSidebar);
  document.getElementById('sidebarClose')?.addEventListener('click', closeSidebar);
  backdrop?.addEventListener('click', closeSidebar);

  // Layer toggles
  document.getElementById('toggleFloodZones').addEventListener('change', function () {
    this.checked ? map.addLayer(floodZoneLayer) : map.removeLayer(floodZoneLayer);
  });
  document.getElementById('toggleRivers').addEventListener('change', function () {
    this.checked ? map.addLayer(riverLayer) : map.removeLayer(riverLayer);
  });
  document.getElementById('toggleAssets').addEventListener('change', function () {
    this.checked ? map.addLayer(assetLayer) : map.removeLayer(assetLayer);
  });
  document.getElementById('toggleReports').addEventListener('change', function () {
    this.checked ? map.addLayer(reportCluster) : map.removeLayer(reportCluster);
  });

  // Heatmap toggle
  document.getElementById('heatmapToggle').addEventListener('click', function () {
    heatActive = !heatActive;
    this.classList.toggle('active', heatActive);
    if (heatActive) {
      refreshHeatmap();
    } else if (heatLayer) {
      map.removeLayer(heatLayer);
      heatLayer = null;
    }
  });

  // Filter dropdowns reload all layers
  ['riskFilter', 'countyFilter', 'assetTypeFilter'].forEach(id => {
    document.getElementById(id).addEventListener('change', loadAllLayers);
  });

  // Reset
  document.getElementById('resetFilters').addEventListener('click', () => {
    ['riskFilter', 'countyFilter', 'assetTypeFilter'].forEach(id => {
      document.getElementById(id).value = '';
    });
    highlightLayer.clearLayers();
    clearResults();
    loadAllLayers();
  });

  // Report modal wiring
  document.getElementById('reportClose').addEventListener('click', closeReportModal);
  document.getElementById('reportBackdrop').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeReportModal();
  });
  document.getElementById('reportForm').addEventListener('submit', submitReport);
  document.getElementById('reportPhotoInput').addEventListener('change', function () {
    const fn = document.getElementById('photoFileName');
    if (fn) fn.textContent = this.files[0]?.name || '';
  });

  await populateCounties();
  await loadAllLayers();
});

// Register service worker for PWA install and offline support
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/static/js/sw.js').catch(console.warn);
  });
}
