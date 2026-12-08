# Flood Watch Ireland

A Progressive Web App for exploring Irish flood risk zones, reporting live incidents, and running PostGIS spatial queries — all on an interactive Leaflet map. Built with Django/GeoDjango, served from DigitalOcean, with PostGIS hosted on Supabase.

**Live app:** http://209.97.138.241

**Documentation:**
- [User Guide](docs/user-guide.md) — how to use the map, spatial queries, reporting, PWA install
- [Database Schema](docs/database-schema.md) — all four spatial tables, indexes, and spatial query reference
- [Architecture](docs/architecture.md) — system deployment diagram and MVC request flow

---

## Screenshots

![Desktop map view](docs/screenshots/screenshot-desktop.png)
*Main map view showing flood zone polygons colour-coded by risk level (Zone A / B / AO), river linestrings, and clustered risk asset markers across Dublin and surrounding counties.*

![Flood report modal](docs/screenshots/screenshot-report.png)
*Flood incident report modal — triggered by right-clicking the map. The user sets severity, adds a description, optionally attaches a photo, and submits. The report is saved to PostGIS and the marker appears on the map immediately.*

![Spatial query results](docs/screenshots/screenshot-queries.png)
*Spatial query results panel after clicking a flood zone. Shows Q1 (assets inside the zone via ST_Within), Q2 (rivers intersecting via ST_Intersects), and Q3 (assets within the buffer radius via distance_lte), each with distance badges.*

<div style="display:flex;gap:12px;">

![Mobile layout](docs/screenshots/screenshot-mobile.png)
![Mobile map controls](docs/screenshots/mobile-page_map.png)

</div>

*Responsive mobile layout — the sidebar collapses behind a hamburger menu, the stats bar stays visible, and the full map fills the screen. All layer toggles and spatial queries are accessible from the mobile menu (right: map controls panel open).*

![Swagger API docs](docs/screenshots/screenshot-api.png)
*Auto-generated Swagger UI at `/api/docs/` via drf-spectacular. Shows all REST endpoints including the five spatial query actions — assets-within, intersecting-rivers, buffer, nearest, and nearby.*

![PWA installed](docs/screenshots/screenshot-pwa.png)
*Flood Watch Ireland installed as a Progressive Web App. The app launches in standalone mode — no browser chrome — with its own home screen icon, splash screen, and theme colour.*

![Django Admin](docs/screenshots/admin.png)
*Django Admin interface with full GIS support — flood zones, rivers, risk assets, and flood reports can be created, edited, and deleted with an interactive map widget. Reports can be verified and flood zone assignments reviewed.*

---

## Features

### Map Layers
- Flood zones (Zone A high risk, Zone B moderate, Zone AO overtopping) as colour-coded polygons
- Rivers and critical infrastructure — hospitals, fire stations, Garda stations
- Live flood incident reports submitted by users
- Filter by risk level, county, and asset type
- Toggle layers on/off from the sidebar

### Flood Incident Reporting (CA2)
- Right-click anywhere on the map (or long-press on mobile) to report a flood incident
- Set severity: Low / Medium / High / Critical
- Add a description, your name (optional), and attach a photo
- Report is saved to PostGIS with its exact GPS coordinates
- On save, Django automatically runs a spatial join to detect which flood zone the report falls inside (`ST_Within`)
- Submitted reports appear immediately on the map as coloured markers (green → red by severity)
- Markers cluster using Leaflet.markercluster when zoomed out

### Spatial Queries (5 total)
| # | Trigger | PostGIS Operation | What it returns |
|---|---|---|---|
| Q1 | Click a flood zone | `ST_Within` | Critical assets inside the zone |
| Q2 | Click a flood zone | `ST_Intersects` | Rivers crossing the zone |
| Q3 | Click a flood zone | `distance_lte` buffer | Assets within configurable radius (km) |
| Q4 | Click anywhere | `Distance` annotation | Nearest N assets ordered by distance |
| Q5 | Click anywhere | `ST_DWithin` | Nearby flood reports within radius |

Query results appear in the **Spatial Queries** sidebar panel with distance badges. Dashed orange lines connect your click point to the nearest assets on the map.

### Progressive Web App (PWA)
- `static/manifest.json` — app name, icons, `display: standalone`, `start_url: /`
- `static/js/sw.js` — service worker with:
  - **Cache-first** for static assets (CSS, JS, icons) — loads instantly offline
  - **Network-first** for API calls — always tries live data, falls back to cache
  - **Offline fallback** — `templates/offline.html` shown when navigation fails with no cache
- Installable on Android via Chrome "Add to Home Screen"

### Map Controls
- **Geolocation button** — "Locate Me" flies the map to your current GPS position
- **Heatmap toggle** — renders report density as a heat layer using Leaflet.heat
- **Layer toggles** — show/hide flood zones, rivers, assets, reports independently
- **Filters** — filter by risk level, county, asset type
- **Buffer radius** and **nearest N** controls for spatial queries

---

## Architecture

```
Browser (Leaflet.js)
        │
        │ HTTP
        ▼
DigitalOcean Droplet (209.97.138.241)
  ┌─────────────────────────────────┐
  │  nginx (port 80)                │
  │    │  reverse proxy             │
  │    ▼                            │
  │  Gunicorn / Django 5            │
  │    │  GeoDjango + DRF           │
  │    │  serves /api/ + /          │
  └────┼────────────────────────────┘
       │ psycopg2 (TCP 5432)
       ▼
  Supabase (aws-1-eu-west-2.pooler.supabase.com)
    PostgreSQL 15 + PostGIS 3.4
    ├── flood_zones_floodzone   (polygons)
    ├── flood_zones_river       (linestrings)
    ├── risk_assets_riskasset   (points)
    └── reports_floodreport     (points + photo path)
```

The app was originally built with a local PostGIS container. During deployment, the flood zone dataset (49 MB of polygon GeoJSON) caused OOM kills on the 1 GB droplet when Python tried to serialise it. Two solutions were applied:

1. **Moved PostGIS to Supabase** — offloads memory-intensive geometry processing to a managed database
2. **Built GeoJSON in PostGIS** — the flood zone `list` endpoint uses `json_build_object + ST_AsGeoJSON + json_agg` entirely in SQL, bypassing Python serialisation. See `api/views.py:37`

---

## Technology Stack

| Layer | Technology |
|---|---|
| Database | PostgreSQL 15 + PostGIS 3.4 (Supabase managed) |
| Backend | Django 5, GeoDjango, Django REST Framework |
| Serialisation | `rest_framework_gis` GeoFeatureModelSerializer |
| API Docs | drf-spectacular (Swagger UI at `/api/docs/`) |
| Frontend | Leaflet.js 1.9.4, Bootstrap 5.3, Bootstrap Icons |
| Plugins | Leaflet.markercluster, Leaflet.heat |
| PWA | Service Worker, Web App Manifest |
| Containerisation | Docker Compose |
| Reverse Proxy | Nginx |
| Cloud Hosting | DigitalOcean (Ubuntu 24.04, 1 GB RAM, London) |

---

## Project Structure

```
CA 1 - Web Mapping/
├── flood_watch/          # Django project — settings, URLs, WSGI
├── flood_zones/          # FloodZone and River models + data loading commands
├── risk_assets/          # RiskAsset model + data loading command
├── reports/              # FloodReport model (CA2) — spatial auto-detection on save
├── api/                  # DRF ViewSets, serializers, URL router
├── static/
│   ├── css/styles.css    # All custom CSS — sidebar, modals, severity badges
│   ├── js/map.js         # All Leaflet logic — layers, queries, report flow
│   ├── js/sw.js          # Service worker
│   └── manifest.json     # PWA manifest
├── templates/
│   ├── index.html        # Single-page app shell
│   └── offline.html      # PWA offline fallback
├── nginx/default.conf    # Reverse proxy config
├── compose.yaml          # Docker Compose (local dev)
└── Dockerfile
```

---

## Local Setup

### Prerequisites
- Docker Desktop installed and running
- Git

### 1. Clone the repository

```bash
git clone <your-repo-url>
cd "CA 1 - Web Mapping"
```

### 2. Create your environment file

```bash
cp .env.example .env
```

The defaults in `.env.example` work for local development.

### 3. Build and start all containers

```bash
docker compose up --build -d
```

This starts 3 services: `postgis` (database), `web` (Django/Gunicorn), `nginx` (port 80).

### 4. Run migrations and load data

```bash
docker compose exec web python manage.py migrate
docker compose exec web python manage.py load_flood_data
docker compose exec web python manage.py load_risk_assets
docker compose exec web python manage.py collectstatic --noinput
```

### 5. Create an admin user

```bash
docker compose exec web python manage.py createsuperuser
```

### 6. Access the application

| Service | URL |
|---|---|
| Map application | http://localhost |
| Django Admin | http://localhost/admin/ |
| REST API / Swagger | http://localhost/api/docs/ |

### PWA Install

Open the app in Chrome, then select **Add to Home Screen** from the browser menu (or use the install button in the address bar). The app installs as a standalone app with its own icon — no browser chrome.

---

## Cloud Deployment

The app is deployed on a DigitalOcean droplet with Supabase as the managed PostGIS database.

### Deployment Architecture
- **DigitalOcean**: Ubuntu 24.04, 1 GB RAM, London region
- **Supabase**: Managed PostgreSQL + PostGIS, EU West 2 (AWS)
- **Connection**: Django connects to Supabase via the IPv4 connection pooler

### Environment Variables (server `.env`)

```
SECRET_KEY=<django-secret-key>
DEBUG=False
ALLOWED_HOSTS=209.97.138.241,localhost
CORS_ALLOWED_ORIGINS=http://209.97.138.241
CSRF_TRUSTED_ORIGINS=http://209.97.138.241
DATABASE_HOST=aws-1-eu-west-2.pooler.supabase.com
DATABASE_PORT=5432
DATABASE_NAME=postgres
DATABASE_USER=postgres.<project-id>
DATABASE_PASSWORD=<password>
```

`CSRF_COOKIE_SECURE` and `SESSION_COOKIE_SECURE` are tied to an `HTTPS` env var (not `DEBUG`) so they stay off on HTTP deployments without disabling debug mode.

### Update the server after a git push

```bash
ssh root@209.97.138.241
cd CA-1---Web-Mapping
git pull origin main
docker compose -f compose.prod.yml up --build -d
docker compose -f compose.prod.yml exec web python manage.py collectstatic --noinput
```

---

## API Documentation

Full interactive docs at **http://209.97.138.241/api/docs/**

### Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/flood-zones/` | GeoJSON FeatureCollection of all flood zones |
| GET | `/api/flood-zones/?risk_level=A&county=Dublin` | Filter by risk level and/or county |
| GET | `/api/flood-zones/{id}/assets-within/` | **Q1** — `ST_Within` assets inside this zone |
| GET | `/api/flood-zones/{id}/intersecting-rivers/` | **Q2** — `ST_Intersects` rivers crossing this zone |
| GET | `/api/flood-zones/{id}/buffer/?radius_km=2` | **Q3** — assets within buffer radius |
| GET | `/api/rivers/` | GeoJSON of all river linestrings |
| GET | `/api/risk-assets/` | GeoJSON of all risk assets |
| GET | `/api/risk-assets/nearest/?lat=53.3&lng=-6.2&limit=3` | **Q4** — nearest assets ordered by distance |
| GET | `/api/reports/` | All flood reports as GeoJSON |
| POST | `/api/reports/` | Submit a new flood report (multipart — supports photo) |
| GET | `/api/reports/nearby/?lat=53.3&lng=-6.2&radius_km=5` | **Q5** — reports within radius |
| GET | `/api/docs/` | Swagger UI |
| GET | `/api/schema/` | Raw OpenAPI schema (JSON) |

### Example: Submit a flood report

```bash
curl -X POST http://209.97.138.241/api/reports/ \
  -F "location={\"type\":\"Point\",\"coordinates\":[-6.26,53.34]}" \
  -F "severity=high" \
  -F "description=Road flooded at junction" \
  -F "reporter_name=Test User"
```

### Example: Nearest assets to a point

```bash
curl "http://209.97.138.241/api/risk-assets/nearest/?lat=53.34&lng=-6.26&limit=3"
```

All list endpoints support `?search=`, `?county=`, `?ordering=` query parameters.

---

## Key Implementation Details

### Flood Zone GeoJSON — PostGIS serialisation (`api/views.py:37`)

The flood zone dataset is ~49 MB of polygon geometry. On a 1 GB server, Python serialisation caused the Gunicorn worker to be OOM-killed. The fix was to build the entire GeoJSON response inside PostGIS using `json_build_object + ST_AsGeoJSON + json_agg`, returning a single JSON string that Django passes straight through to the browser — no Python geometry objects are ever created.

### Spatial Auto-Detection on Report Save (`reports/models.py:36`)

When a flood report is saved, the model's `save()` override automatically finds which flood zone the GPS point falls inside:

1. `&&` operator — bounding box pre-filter using the GiST index (cheap, eliminates ~99% of zones instantly)
2. `ST_Within(point, ST_MakeValid(geometry))` — exact point-in-polygon check on the remaining candidates
3. `ST_MakeValid` is required because the OPW source data contains self-intersecting polygons

### Invalid OPW Geometries

All three zone-based spatial queries (Q1, Q2, Q3) wrap zone geometries in `ST_MakeValid()`. The OPW PFRA flood zone data contains self-intersections that cause a PostGIS `TopologyException` with standard `ST_Within` / `ST_Intersects`. This is handled at query time rather than by modifying the source data.

### GiST Indexes

Two GiST indexes are defined in `reports/models.py`:
- `floodreport_location_gist_idx` on `location` — speeds up `ST_DWithin` in the nearby reports query (Q5)
- Composite index on `(severity, reported_at)` — speeds up sidebar filtering

The flood zone and risk asset geometry columns also have GiST indexes defined in their respective migrations.

---

## Known Limitations

- **OPW geometry validity**: self-intersections in the source data are handled at query time with `ST_MakeValid`. A one-time `UPDATE flood_zones_floodzone SET geometry = ST_MakeValid(geometry)` would be cleaner but was not applied to avoid modifying source data.
- **No authentication on API**: all endpoints are open for read and write. Token-based auth would be the next step for a production version.
- **Static flood zone boundaries**: zones reflect historical OPW PFRA modelling, not live conditions. Integration with OPW live gauge data would make risk assessment more accurate.
- **Dataset scope**: covers Dublin and surrounding counties. Full national PFRA data was not publicly available in a usable format at development time.
