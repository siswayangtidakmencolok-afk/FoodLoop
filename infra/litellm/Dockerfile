
# Official LiteLLM image, pinned by digest (main-stable on 2026-12-12) so redeploys are reproducible.
FROM ghcr.io/berriai/litellm:main-stable@sha256:64fa7b0363586fbf7bb4498d602cc41fe1b9419d2dda0851a3ff269ff11a3dbb

WORKDIR /app

COPY config.yaml /app/config.yaml

EXPOSE 4000

# The image ENTRYPOINT (/app/docker-entrypoint.sh) runs `litellm "$@"` when the first argument starts
# with "-". The port is fixed to 4000 because the Railway domain targets port 4000; Railway's injected
# PORT (8080 on this project) is intentionally not used.
CMD ["--config", "/app/config.yaml", "--host", "0.0.0.0", "--port", "4000"]
