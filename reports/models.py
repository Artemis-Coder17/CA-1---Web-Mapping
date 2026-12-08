from django.contrib.gis.db import models
from django.contrib.postgres.indexes import GistIndex


class FloodReport(models.Model):
    SEVERITY_CHOICES = [
        ("low", "Low"),
        ("medium", "Medium"),
        ("high", "High"),
        ("critical", "Critical"),
    ]

    location = models.PointField(srid=4326)          # WGS84 — same CRS as Leaflet click coords
    severity = models.CharField(max_length=8, choices=SEVERITY_CHOICES)
    description = models.TextField(blank=True)
    reporter_name = models.CharField(max_length=100, blank=True)
    photo = models.ImageField(upload_to="reports/%Y/%m/", blank=True, null=True)  # organised by date in /media/
    reported_at = models.DateTimeField(auto_now_add=True)  # set automatically on first save
    # FK set automatically in save() — which flood zone does this report fall inside?
    flood_zone = models.ForeignKey(
        "flood_zones.FloodZone",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="reports",
    )
    is_verified = models.BooleanField(default=False)

    class Meta:
        indexes = [
            GistIndex(fields=["location"], name="floodreport_location_gist_idx"),  # speeds up ST_DWithin nearby queries
            models.Index(fields=["severity", "reported_at"]),  # speeds up filtering by severity in the sidebar
        ]
        ordering = ["-reported_at"]

    def save(self, *args, **kwargs):
        # Auto-assign flood_zone on insert. The && bounding-box pre-filter uses the
        # GiST index to discard non-candidate rows cheaply before the exact
        # ST_Within + ST_MakeValid check (OPW data has self-intersections).
        if not self.pk and self.flood_zone_id is None:
            from django.db import connection
            pt_wkt = self.location.wkt
            with connection.cursor() as cursor:
                cursor.execute("SET LOCAL statement_timeout = '5s'")
                cursor.execute(
                    """
                    SELECT id FROM flood_zones_floodzone
                    WHERE geometry && ST_GeomFromText(%s, 4326)
                      AND ST_Within(
                            ST_GeomFromText(%s, 4326),
                            ST_MakeValid(geometry)
                          )
                    ORDER BY area_km2 ASC
                    LIMIT 1
                    """,
                    [pt_wkt, pt_wkt],
                )
                row = cursor.fetchone()
                if row:
                    self.flood_zone_id = row[0]
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.get_severity_display()} report at {self.reported_at:%Y-%m-%d %H:%M}"
