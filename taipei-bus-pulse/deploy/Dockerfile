# Build from the project root:  docker build -f deploy/Dockerfile -t taipei-bus-pulse .
# Base images are pinned to an exact version and digest (reproducible builds; Dependabot
# keeps them up to date). Behind a Docker Hub rate limit, configure a registry mirror in the
# Docker daemon (e.g. "registry-mirrors": ["https://mirror.gcr.io"]); digests still apply.
FROM ghcr.io/astral-sh/uv:0.13.12@sha256:9a080616fc96583cc7014041433121eec66b0e00d255a25b4d9ba81397716fbb AS uv

# ---------- build stage: resolve and install dependencies with uv
FROM python:3.12.16-slim-trixie@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016 AS build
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
FROM python:3.12.16-slim-trixie@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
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
