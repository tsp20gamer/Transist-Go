# Prepared configuration only. Building/running or publishing is an explicit operator action.
FROM node:24-bookworm-slim AS web
WORKDIR /build
ARG VITE_TRANSITGO_RASTER_TILES
ENV VITE_TRANSITGO_RASTER_TILES=${VITE_TRANSITGO_RASTER_TILES}
COPY frontend/package*.json frontend/
RUN cd frontend && npm ci
COPY frontend frontend
COPY shared shared
RUN cd frontend && npm run build
FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 TRANSITGO_MODE=schedule TRANSITGO_EXPERIMENTAL=0 TRANSITGO_HISTORY_ENABLED=0
WORKDIR /app
COPY backend/requirements.lock.txt backend/requirements.lock.txt
RUN pip install --no-cache-dir -r backend/requirements.lock.txt && useradd --uid 10001 --create-home transitgo
COPY backend backend
COPY tools tools
COPY data/tgsrtc.zip /app/seeds/tgsrtc.zip
COPY data/corridor data/corridor
COPY --from=web /build/frontend/dist frontend/dist
COPY deploy/entrypoint.py deploy/entrypoint.py
RUN mkdir -p /app/data && chown -R transitgo:transitgo /app
USER transitgo
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:3000/health/ready',timeout=4)"
CMD ["python","deploy/entrypoint.py"]
