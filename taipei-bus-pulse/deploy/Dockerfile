# Build from the project root:  docker build -f deploy/Dockerfile -t taipei-bus-pulse .
# Base images are pinned to an exact version and digest (reproducible builds; Dependabot
# keeps them up to date). Behind a Docker Hub rate limit, configure a registry mirror in the
# Docker daemon (e.g. "registry-mirrors": ["https://mirror.gcr.io"]); digests still apply.
FROM ghcr.io/astral-sh/uv:0.11.33@sha256:77280f2f771df71f90786c314fe1bbc1e023feac652969bbf139c280babf2eb7 AS uv

# ---------- build stage: resolve and install dependencies with uv
FROM python:3.15.3-slim-trixie@sha256:b70a7fb3e60ceaf202ec9643be7d05cfddd334840ec58c54cda64242d743e41d AS build
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project
COPY src ./src
RUN uv sync --frozen --no-dev --no-editable

# ---------- runtime stage: only the virtualenv, the web map and the scheduler script
FROM python:3.15.3-slim-trixie@sha256:b70a7fb3e60ceaf202ec9643be7d05cfddd334840ec58c54cda64242d743e41d
RUN useradd --create-home --uid 1000 --shell /usr/sbin/nologin tbp \
 && mkdir -p /app/data \
 && chown tbp:tbp /app/data
WORKDIR /app
COPY --from=build /app/.venv /app/.venv
COPY web ./web
COPY deploy/scheduler.sh ./deploy/scheduler.sh
ENV PATH=/app/.venv/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    TZ=Asia/Taipei \
    TBP_DATA_DIR=/app/data \
    TBP_WEB_DIR=/app/web
USER tbp
VOLUME ["/app/data"]
EXPOSE 8000
ENTRYPOINT ["tbp"]
CMD ["--help"]
