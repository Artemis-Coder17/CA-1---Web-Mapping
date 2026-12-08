from django.contrib import admin
from django.urls import path, include
from django.views.generic import TemplateView
from django.conf import settings
from django.conf.urls.static import static

admin.site.site_header = "Flood Watch Ireland Admin"
admin.site.site_title  = "Flood Watch Admin"
admin.site.index_title = "Site Administration"


class HomeView(TemplateView):
    template_name = "index.html"

    def get_context_data(self, **kwargs):
        ctx = super().get_context_data(**kwargs)
        ctx["CARTO_API_KEY"] = settings.CARTO_API_KEY
        return ctx


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("api.urls")),
    path("offline/", TemplateView.as_view(template_name="offline.html"), name="offline"),
    path("", HomeView.as_view(), name="home"),
]

if settings.DEBUG:
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
