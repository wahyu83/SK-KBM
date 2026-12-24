FROM rust:1-bookworm AS build
WORKDIR /app
COPY Cargo.toml Cargo.lock* ./
COPY src ./src
COPY migrations ./migrations
COPY templates ./templates
COPY static ./static
RUN cargo build --release

FROM debian:bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/target/release/sk-kbm-rust /usr/local/bin/sk-kbm-rust
RUN mkdir -p /app/storage/draft /app/storage/signed
ENV BIND_ADDR=0.0.0.0:8080
EXPOSE 8080
CMD ["sk-kbm-rust"]
