# syntax=docker/dockerfile:1

# ---- 1. dependencies (all, incl. dev — needed for the build) ----------------
FROM oven/bun:1.5.0-alpine AS deps
WORKDIR /app
COPY package.json bun.lock tsconfig.base.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY packages/shared/package.json ./packages/shared/
COPY scripts/install-hooks.ts ./scripts/
RUN bun install --frozen-lockfile

# ---- 2. build the SPA + compile the API ------------------------------------
FROM deps AS build
COPY . .
RUN bun run build
# ahead-of-time compile: the runtime ships these executables, not node_modules + src
RUN bun compile apps/api/src/index.ts --outfile /out/api
RUN bun compile apps/api/src/db/migrate.ts --outfile /out/migrate

# ---- 3. runtime -------------------------------------------------------------
FROM oven/bun:1.5.0-alpine AS runtime
WORKDIR /app
# compiled binaries can't derive paths from import.meta.dir (it points into the
# embedded FS), so the image ships its own defaults; compose may override them
ENV NODE_ENV=production \
    PORT=3001 \
    LOG_DIR=/app/logs \
    MIGRATIONS_DIR=/app/apps/api/drizzle \
    WEB_DIST=/app/apps/web/dist

# compiled API + migrator; self-contained, so no node_modules or src at runtime
COPY --from=build /out/api /app/bin/api
COPY --from=build /out/migrate /app/bin/migrate
# the SPA and the migration .sql files are read from disk at runtime
COPY --from=build /app/apps/web/dist /app/apps/web/dist
COPY apps/api/drizzle /app/apps/api/drizzle
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh

RUN chmod +x /usr/local/bin/entrypoint.sh /app/bin/api /app/bin/migrate

# api logs live on a compose volume; the app runs as `bun`, so it must own the directory
RUN mkdir -p /app/logs && chown bun:bun /app/logs

USER bun
EXPOSE 3001

# runs migrations, then starts the API (which also serves the SPA)
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
