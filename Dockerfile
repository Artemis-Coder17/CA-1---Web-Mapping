FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# System dependencies for GeoDjango (GDAL, GEOS, PROJ)
RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
        binutils \
        gdal-bin \
        libgdal-dev \
        libgeos-dev \
        libproj-dev \
        gdal-data \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Bake static files into the image so the volume is always up to date on deploy
RUN SECRET_KEY=build-placeholder DATABASE_NAME=x DATABASE_USER=x DATABASE_PASSWORD=x \
    DATABASE_HOST=x DATABASE_PORT=5432 \
    python manage.py collectstatic --noinput

EXPOSE 8000

CMD ["gunicorn", "flood_watch.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "2"]
