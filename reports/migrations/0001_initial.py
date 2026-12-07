import django.contrib.gis.db.models.fields
import django.contrib.postgres.indexes
import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        ("flood_zones", "0003_floodzone_floodzone_geometry_gist_idx_and_more"),
    ]

    operations = [
        migrations.CreateModel(
            name="FloodReport",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("location", django.contrib.gis.db.models.fields.PointField(srid=4326)),
                ("severity", models.CharField(choices=[("low", "Low"), ("medium", "Medium"), ("high", "High"), ("critical", "Critical")], max_length=8)),
                ("description", models.TextField(blank=True)),
                ("reporter_name", models.CharField(blank=True, max_length=100)),
                ("photo", models.ImageField(blank=True, null=True, upload_to="reports/%Y/%m/")),
                ("reported_at", models.DateTimeField(auto_now_add=True)),
                ("is_verified", models.BooleanField(default=False)),
                (
                    "flood_zone",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="reports",
                        to="flood_zones.floodzone",
                    ),
                ),
            ],
            options={
                "ordering": ["-reported_at"],
            },
        ),
        migrations.AddIndex(
            model_name="floodreport",
            index=django.contrib.postgres.indexes.GistIndex(fields=["location"], name="floodreport_location_gist_idx"),
        ),
        migrations.AddIndex(
            model_name="floodreport",
            index=models.Index(fields=["severity", "reported_at"], name="reports_flo_severit_idx"),
        ),
    ]
