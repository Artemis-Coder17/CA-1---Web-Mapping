# User Guide — Flood Watch Ireland

## Getting Started

Open the app in your browser. The map loads automatically centred on Dublin with all layers visible.

![Desktop view](screenshots/screenshot-desktop.png)
*Main application on desktop — sidebar on the left, interactive map on the right*

---

## The Map

- **Zoom** — use the +/- buttons (top left) or scroll wheel
- **Pan** — click and drag
- **Popups** — click any flood zone, river, or asset marker to see details

### Flood Zone colours

| Colour | Risk Level |
|---|---|
| Red | Zone A — High Risk |
| Orange | Zone B — Moderate Risk |
| Yellow | Zone AO — Overtopping Risk |

### Asset icons

| Icon colour | Type |
|---|---|
| Red circle | Fire Station |
| Purple circle | Hospital |
| Blue circle | Garda Station |

### Report markers

| Colour | Severity |
|---|---|
| Green | Low |
| Yellow | Medium |
| Orange | High |
| Dark Red | Critical |

Report markers cluster automatically when zoomed out using Leaflet.markercluster.

---

## Sidebar Controls

### Layers

Toggle flood zones, rivers, risk assets, and flood reports on or off using the switches.

### Map Style

Toggle the **Report Heatmap** to visualise flood report density across the map as a heat layer (powered by Leaflet.heat).

### Filters

Narrow down what's shown on the map:

- **Risk Level** — filter zones by Zone A, B, or AO
- **County** — show only data for a specific county
- **Asset Type** — filter by fire station, hospital, or Garda station
- **Reset** — clears all filters and reloads everything

---

## Spatial Queries

Set the buffer radius (km) and nearest asset limit in the Spatial Queries panel, then interact with the map.

![Spatial queries panel](screenshots/screenshot-queries.png)
*Query results showing assets inside a zone, rivers crossing it, buffer search results, and nearby reports*

- **Click a flood zone** — runs three queries automatically:
  1. Which assets are inside the zone (ST_Within)
  2. Which rivers cross the zone (ST_Intersects)
  3. Which assets are within your chosen buffer radius of the zone boundary (distance_lte)
- **Click anywhere on the map** — runs two queries:
  1. Nearest N assets to that point ordered by PostGIS distance (Q4)
  2. Flood reports within the buffer radius of that point (ST_DWithin — Q5)

Results appear in the sidebar under Spatial Queries with green distance badges. Dashed orange lines connect your click point to the nearest assets on the map.

---

## Reporting a Flood Incident

![Report modal](screenshots/screenshot-report.png)
*Flood incident report modal with severity selector, description, and photo upload*

**To submit a report:**
1. **Right-click** anywhere on the map (desktop), or **long-press** (mobile)
2. Set the severity — Low / Medium / High / Critical
3. Add a description of what you're seeing
4. Optionally add your name and attach a photo
5. Click **Submit Report**

The report is saved to the database with its exact GPS coordinates. Django automatically detects which flood zone the point falls inside using a PostGIS spatial join. The marker appears on the map immediately without a page reload.

Photos are stored server-side under `/media/reports/YYYY/MM/`.

See the [sequence diagram](architecture.md#flood-report-submission--sequence-diagram) for the full technical flow from right-click to marker appearing on the map.

---

## Geolocation

Click the **Locate Me** button (top right of the map) to fly the map to your current GPS position. Useful for checking whether you are near a flood zone or reporting an incident at your exact location.

---

## Mobile

Tap the hamburger icon (top right of the navbar) to open the navigation menu with links to API Docs, Admin, and the map controls sidebar.

![Mobile view](screenshots/screenshot-mobile.png)
*Mobile layout — full screen map with slide-in sidebar*

Tap **Open Map Controls** to slide in the full sidebar with layers, filters, and spatial queries.

---

## PWA — Install as an App

![PWA installed](screenshots/screenshot-pwa.png)
*Flood Watch Ireland installed as a standalone app*

Open the app in Chrome and select **Add to Home Screen** from the browser menu (or tap the install button in the address bar). The app installs with its own home screen icon and launches in standalone mode — no browser chrome.

---

## Admin Panel

Go to `/admin/` to manage flood zones, rivers, assets, and reports through a full GIS-enabled interface. You can create, edit, and delete spatial features with an interactive map widget. Reports can be verified and managed here.

---

## REST API

Go to `/api/docs/` for the full interactive Swagger UI.

![Swagger API](screenshots/screenshot-api.png)
*Swagger UI — interactive API documentation with all CRUD and spatial query endpoints*

All endpoints support GET. Flood zones, rivers, risk assets, and reports also support POST, PUT, PATCH, and DELETE. The five spatial query endpoints (`assets-within`, `intersecting-rivers`, `buffer`, `nearest`, `nearby`) are documented with their parameters.
