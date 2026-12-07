from django.contrib.gis import admin
from .models import FloodReport


@admin.register(FloodReport)
class FloodReportAdmin(admin.GISModelAdmin):
    list_display = ["id", "severity", "reporter_name", "flood_zone", "reported_at", "is_verified"]
    list_filter = ["severity", "is_verified", "reported_at"]
    list_editable = ["is_verified"]
    search_fields = ["reporter_name", "description"]
    readonly_fields = ["reported_at", "flood_zone"]
