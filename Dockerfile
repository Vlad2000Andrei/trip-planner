FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM lukemathwalker/cargo-chef:latest-rust-1-bookworm AS chef
WORKDIR /app/backend

FROM chef AS backend-planner
COPY backend/ ./
RUN cargo chef prepare --recipe-path recipe.json

FROM chef AS backend-builder
COPY --from=backend-planner /app/backend/recipe.json recipe.json
RUN cargo chef cook --release --locked --recipe-path recipe.json
COPY backend/ ./
RUN cargo build --release --locked --bin trip-planner-backend \
    && strip /app/backend/target/release/trip-planner-backend

FROM debian:bookworm-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN mkdir -p /data
COPY --from=backend-builder /app/backend/target/release/trip-planner-backend /usr/local/bin/trip-planner
COPY --from=frontend-builder /app/frontend/dist /app/static

ENV HOST=0.0.0.0 \
    PORT=19094 \
    DATABASE_URL=sqlite:///data/trip_planner.db \
    STATIC_DIR=/app/static \
    RUST_LOG=info

EXPOSE 19094
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["sh", "-c", "curl -fsS \"http://127.0.0.1:${PORT}/api/v1/health\" >/dev/null || exit 1"]

CMD ["/usr/local/bin/trip-planner"]
