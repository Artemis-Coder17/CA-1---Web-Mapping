# Architecture — Flood Watch Ireland

## System Architecture

![System Architecture](screenshots/architecture-system.png)
*Two-tier cloud deployment — DigitalOcean runs Nginx and Django/Gunicorn; Supabase hosts the managed PostGIS database. The database was moved to Supabase because the flood zone dataset (49 MB of polygon GeoJSON) caused OOM kills when Python serialised it on the 1 GB droplet. Building GeoJSON entirely in PostGIS via `json_build_object + ST_AsGeoJSON` solved both the memory and serialisation problem.*

### Two-Tier Cloud Deployment

| Tier | Service | Role |
|---|---|---|
| App server | DigitalOcean droplet (Ubuntu 24.04, 1 GB RAM) | Nginx reverse proxy + Gunicorn + Django |
| Database | Supabase managed PostgreSQL (AWS eu-west-2) | PostGIS spatial queries + photo path storage |

---

## MVC Architecture

![MVC Architecture](screenshots/architecture-mvc.png)
*Django MVT pattern — the URL router maps each endpoint to a DRF ViewSet. ViewSets run PostGIS spatial queries via GeoDjango and raw SQL, serialise results as GeoJSON FeatureCollections using `GeoFeatureModelSerializer`, and return them to the Leaflet frontend. The `FloodReport` model overrides `save()` to auto-detect the containing flood zone via a two-step PostGIS spatial join.*

### URL to ViewSet mapping

| URL | ViewSet | Spatial Operation |
|---|---|---|
| `/api/flood-zones/` | FloodZoneViewSet.list | `json_build_object + ST_AsGeoJSON` |
| `/api/flood-zones/{id}/assets-within/` | FloodZoneViewSet.assets_within | `ST_Within` (Q1) |
| `/api/flood-zones/{id}/intersecting-rivers/` | FloodZoneViewSet.intersecting_rivers | `ST_Intersects` (Q2) |
| `/api/flood-zones/{id}/buffer/` | FloodZoneViewSet.buffer_zone | `distance_lte` (Q3) |
| `/api/risk-assets/nearest/` | RiskAssetViewSet.nearest | `Distance` annotation (Q4) |
| `/api/reports/` | FloodReportViewSet.create | `MultiPartParser` + spatial join on save |
| `/api/reports/nearby/` | FloodReportViewSet.nearby | `ST_DWithin` (Q5) |

---

## Flood Report Submission — Sequence Diagram

![Sequence Diagram](screenshots/sequence-diagram.png)
*End-to-end flow for a user submitting a flood report. The key step is `FloodReport.save()` which runs a two-step PostGIS spatial join: a cheap `&&` bounding box pre-filter using the GiST index, followed by an exact `ST_Within + ST_MakeValid` check on the remaining candidates. The flood zone FK is set automatically before the row is inserted — no extra API call needed.*
