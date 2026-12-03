FROM alpine:3.20

# Pinned to the version production runs. Bump deliberately (and in CI's
# POCKETBASE_VERSION) after testing; never float on "latest".
ARG POCKETBASE_VERSION=0.25.9

RUN apk add --no-cache unzip ca-certificates \
    && wget -q "https://github.com/pocketbase/pocketbase/releases/download/v${POCKETBASE_VERSION}/pocketbase_${POCKETBASE_VERSION}_linux_amd64.zip" -O /tmp/pb.zip \
    && mkdir -p /pb/pb_data \
    && unzip /tmp/pb.zip pocketbase -d /pb \
    && rm /tmp/pb.zip

# Server-side hooks (game rules, weather, pushes)
COPY pb_hooks /pb/pb_hooks

# Schema migrations (applied on startup)
COPY pb_migrations /pb/pb_migrations

EXPOSE 8080

ENTRYPOINT ["/pb/pocketbase", "serve", "--http=0.0.0.0:8080", "--dir=/pb/pb_data", "--hooksDir=/pb/pb_hooks", "--migrationsDir=/pb/pb_migrations"]
