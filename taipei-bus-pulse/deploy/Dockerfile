# Build from the project root:  docker build -f deploy/Dockerfile -t taipei-bus-pulse .
# PYTHON_IMAGE can point at a registry mirror, e.g. mirror.gcr.io/library/python:3.12-slim
ARG PYTHON_IMAGE=python:3.12-slim

# ---------- build stage: resolve and install dependencies with uv
FROM ${PYTHON_IMAGE} AS build
RUN pip install --no-cache-dir "uv>=0.11,<0.12"
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project
COPY src ./src
RUN uv sync --frozen --no-dev --no-editable

# ---------- runtime stage: only the virtualenv, the web map and the scheduler script
FROM ${PYTHON_IMAGE}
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
