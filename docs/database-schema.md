# Database Schema — Flood Watch Ireland

## Entity Relationship Diagram

![ERD Diagram](screenshots/erd-diagram.png)

---

## Overview

Four spatial tables, all using SRID 4326 (WGS84 — standard GPS coordinates matching Leaflet click coordinates). Each geometry column has an explicit GiST index for fast PostGIS spatial query performance.

---

## Table: flood_zones_floodzone

Stores flood risk zone polygons sourced from OPW Ireland PFRA data.

| Column | Type | Nullable | Notes |
|---|---|---|---|
| id | integer | NOT NULL | Auto primary key |
| name | varchar(255) | NOT NULL | Zone name |
| risk_level | varchar(2) | NOT NULL | A, B, or AO |
| river_catchment | varchar(255) | NOT NULL | River catchment name |
| county | varchar(100) | NOT NULL | Irish county |
| area_km2 | float | NOT NULL | Zone area in km² |
| description | text | YES | Optional description |
| geometry | MultiPolygon | NOT NULL | SRID 4326 |

**Indexes:**
- `floodzone_geometry_gist_idx` — GiST on `geometry` (spatial queries)
- `flood_zones_risk_le_54f0d3_idx` — BTree on `(risk_level, county)` (filter queries)

---

## Table: flood_zones_river

Stores river line geometries for rivers across Irish flood risk counties.

| Column | Type | Nullable | Notes |
|---|---|---|---|
| id | integer | NOT NULL | Auto primary key |
| name | varchar(255) | NOT NULL | River name |
| county | varchar(100) | NOT NULL | Irish county |
| length_km | float | NOT NULL | Length in km |
| geometry | MultiLineString | NOT NULL | SRID 4326 |

**Indexes:**
- `river_geometry_gist_idx` — GiST on `geometry` (spatial queries)
- `flood_zones_county_86bb07_idx` — BTree on `county` (filter queries)

---

## Table: risk_assets_riskasset

Stores critical infrastructure points — hospitals, fire stations, and Garda stations.

| Column | Type | Nullable | Notes |
|---|---|---|---|
| id | integer | NOT NULL | Auto primary key |
| name | varchar(255) | NOT NULL | Facility name |
| asset_type | varchar(20) | NOT NULL | fire_station, hospital, or garda |
| county | varchar(100) | NOT NULL | Irish county |
| address | varchar(255) | YES | Street address |
| population_served | integer | NOT NULL | Estimated population (default 0) |
| is_critical | boolean | NOT NULL | Critical infrastructure flag |
| location | Point | NOT NULL | SRID 4326 |

**Indexes:**
- `riskasset_location_gist_idx` — GiST on `location` (spatial queries)
- `risk_assets_asset_t_a98002_idx` — BTree on `(asset_type, county)` (filter queries)

---

## Table: reports_floodreport (CA2)

Stores user-submitted flood incident reports with optional photos. Added for CA2.

| Column | Type | Nullable | Notes |
|---|---|---|---|
| id | integer | NOT NULL | Auto primary key |
| location | Point | NOT NULL | SRID 4326 — WGS84 GPS coordinates from map click |
| severity | varchar(8) | NOT NULL | low, medium, high, or critical |
| description | text | YES | Reporter's description |
| reporter_name | varchar(100) | YES | Optional — anonymous if blank |
| photo | varchar(255) | YES | Path under `/media/reports/YYYY/MM/` |
| reported_at | datetime | NOT NULL | Auto-set on first save |
| flood_zone_id | integer | YES | FK to flood_zones_floodzone — auto-detected on save |
| is_verified | boolean | NOT NULL | Admin verification flag (default false) |

**Indexes:**
- `floodreport_location_gist_idx` — GiST on `location` (speeds up ST_DWithin nearby query — Q5)
- `reports_floodrepo_severit_idx` — BTree on `(severity, reported_at)` (sidebar filtering)

**Auto spatial join on save:** when a new report is inserted, `save()` runs a two-step PostGIS lookup to find the containing flood zone:
1. `&&` bounding box pre-filter — uses the GiST index to discard non-candidate zones cheaply
2. `ST_Within(point, ST_MakeValid(geometry))` — exact point-in-polygon check on remaining candidates

---

## Spatial Queries

| # | Trigger | PostGIS Operation | Tables |
|---|---|---|---|
| Q1 | Click flood zone | `ST_Within + ST_MakeValid` | floodzone → riskasset |
| Q2 | Click flood zone | `ST_Intersects + ST_MakeValid` | floodzone → river |
| Q3 | Click flood zone | `distance_lte + D(km)` | floodzone → riskasset |
| Q4 | Click map | `Distance annotation + order_by` | riskasset |
| Q5 | Click map | `ST_DWithin (distance_lte)` | floodreport |
| Auto | Report save | `&& + ST_Within + ST_MakeValid` | floodreport → floodzone |

> **Note on OPW geometry validity:** Some flood zone geometries from OPW PFRA contain self-intersections (invalid polygons). `ST_MakeValid()` is called at query time on all zone-based spatial operations to prevent a PostGIS `TopologyException`.

---

## Migrations

| App | Migration | Description |
|---|---|---|
| flood_zones | 0001_initial | Create FloodZone and River tables |
| flood_zones | 0002_... | Rename indexes |
| flood_zones | 0003_... | Add explicit GiST indexes |
| risk_assets | 0001_initial | Create RiskAsset table |
| risk_assets | 0002_... | Rename indexes |
| risk_assets | 0003_... | Update asset_type choices |
| risk_assets | 0004_... | Add explicit GiST index |
| reports | 0001_initial | Create FloodReport table with GiST index and composite index |
