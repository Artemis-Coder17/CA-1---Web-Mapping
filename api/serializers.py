from rest_framework import serializers
from rest_framework_gis.serializers import GeoFeatureModelSerializer
from drf_spectacular.utils import extend_schema_field
from flood_zones.models import FloodZone, River
from risk_assets.models import RiskAsset
from reports.models import FloodReport


class FloodZoneSerializer(GeoFeatureModelSerializer):
    # Returns flood zones as GeoJSON FeatureCollection for Leaflet
    class Meta:
        model = FloodZone
        geo_field = "geometry"
        fields = ["id", "name", "risk_level", "river_catchment", "county", "area_km2", "description"]


class RiverSerializer(GeoFeatureModelSerializer):
    # Returns river lines as GeoJSON for map display and intersection results
    class Meta:
        model = River
        geo_field = "geometry"
        fields = ["id", "name", "county", "length_km"]


class RiskAssetSerializer(GeoFeatureModelSerializer):
    # Used for standard asset responses and containment query results
    class Meta:
        model = RiskAsset
        geo_field = "location"
        fields = ["id", "name", "asset_type", "county", "address", "population_served", "is_critical"]


class RiskAssetWithDistanceSerializer(GeoFeatureModelSerializer):
    # Used for buffer and proximity queries — adds calculated distance_km field
    distance_km = serializers.SerializerMethodField()

    class Meta:
        model = RiskAsset
        geo_field = "location"
        fields = ["id", "name", "asset_type", "county", "address", "is_critical", "distance_km"]

    @extend_schema_field(serializers.FloatField(allow_null=True))
    def get_distance_km(self, obj):
        if hasattr(obj, "distance"):
            return round(obj.distance.km, 3)
        return None


class FloodReportSerializer(GeoFeatureModelSerializer):
    flood_zone_name = serializers.SerializerMethodField()
    photo_url = serializers.SerializerMethodField()
    distance_km = serializers.SerializerMethodField()

    class Meta:
        model = FloodReport
        geo_field = "location"
        fields = [
            "id", "severity", "description", "reporter_name",
            "reported_at", "flood_zone", "flood_zone_name",
            "is_verified", "photo", "photo_url", "distance_km",
        ]
        read_only_fields = ["reported_at", "flood_zone", "is_verified"]

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_flood_zone_name(self, obj):
        return obj.flood_zone.name if obj.flood_zone else None

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_photo_url(self, obj):
        if obj.photo:
            request = self.context.get("request")
            return request.build_absolute_uri(obj.photo.url) if request else obj.photo.url
        return None

    @extend_schema_field(serializers.FloatField(allow_null=True))
    def get_distance_km(self, obj):
        if hasattr(obj, "distance"):
            return round(obj.distance.km, 3)
        return None
