FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=/pnpm:$PATH
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
# Keep network package installation separate so certificate work is cached and
# npm reports the actual request or lifecycle script instead of appearing idle.
# Explicit deployment choice, inherited by workspace; no automatic registry fallback.
ARG NPM_REGISTRY=https://registry.npmjs.org/
RUN node --version && npm --version \
    && npm install --global pnpm@11.19.0 --registry="$NPM_REGISTRY" \
        --no-audit --no-fund --loglevel=verbose --foreground-scripts \
        --fetch-retries=1 --fetch-timeout=60000

FROM base AS workspace
# Native Node dependencies are compiled for Linux, never copied from Windows.
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/config/package.json packages/config/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/types/package.json packages/types/package.json
COPY packages/result-format/package.json packages/result-format/package.json
# Prisma engines are downloaded separately from npm. Override only at build time
# when the official binary host is unreachable; keep TLS and checksum validation.
ARG PRISMA_ENGINES_MIRROR=https://binaries.prisma.sh
# These options apply to pnpm registry requests, not npm bootstrap or Prisma downloads.
# The official Node image already includes matching headers under /usr/local.
# pnpm strips inherited npm_package_* variables from dependency scripts, so pass
# node-gyp's nodedir via npm_config_* to compile without downloading headers.
# Retain metadata across failed installs as well as downloaded package contents.
# Keep the existing atlas-pnpm cache IDs after the Flarex rename to reuse cached dependencies.
RUN --mount=type=cache,id=atlas-pnpm,target=/pnpm/store \
    --mount=type=cache,id=atlas-pnpm-metadata,target=/pnpm/cache,sharing=locked \
    test -f /usr/local/include/node/node.h \
    && test -f /usr/local/include/node/common.gypi \
    && test -f /usr/local/include/node/config.gypi \
    && npm_config_nodedir=/usr/local \
    npm_config_registry="$NPM_REGISTRY" \
    PRISMA_ENGINES_MIRROR="$PRISMA_ENGINES_MIRROR" DEBUG="prisma:download,prisma:fetch-engine*" \
    pnpm --reporter=append-only --filter @flarex/api... --filter @flarex/web... install --frozen-lockfile --store-dir /pnpm/store --cache-dir=/pnpm/cache --registry="$NPM_REGISTRY" \
        --network-concurrency=4 --fetch-timeout=180000 --fetch-retries=3 \
        --fetch-retry-mintimeout=10000 --fetch-retry-maxtimeout=60000
COPY apps/api ./apps/api
COPY apps/web ./apps/web
COPY packages ./packages
# Generation needs a URL, but does not connect to a database. No secret build args.
RUN PRISMA_ENGINES_MIRROR="$PRISMA_ENGINES_MIRROR" DEBUG="prisma:download,prisma:fetch-engine*" \
    DATABASE_URL=postgresql://flarex:build-only@127.0.0.1:5432/flarex \
    pnpm --filter @flarex/database exec prisma generate --schema prisma/schema.prisma \
    && pnpm --filter @flarex/database build \
    && pnpm --filter @flarex/result-format build

FROM workspace AS api-build
RUN pnpm --filter @flarex/api build

FROM workspace AS web-build
# Next rewrites are baked into the build; the Compose service is named "api".
ENV API_ORIGIN=http://api:3001
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @flarex/web build

FROM base AS migrate
ENV NODE_ENV=production
COPY --from=api-build --chown=node:node /app /app
USER node
CMD ["pnpm", "--filter", "@flarex/database", "run", "deploy"]

FROM base AS api
ENV NODE_ENV=production
ENV MAXCOMPUTE_PYTHON_BIN=/opt/pyodps/bin/python
COPY apps/api/python/requirements.txt /tmp/pyodps-requirements.txt
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv \
    && python3 -m venv /opt/pyodps \
    && /opt/pyodps/bin/pip install --no-cache-dir -r /tmp/pyodps-requirements.txt \
    && rm -f /tmp/pyodps-requirements.txt \
    && rm -rf /var/lib/apt/lists/*
COPY --from=api-build --chown=node:node /app /app
WORKDIR /app/apps/api
USER node
EXPOSE 3001
CMD ["node", "--enable-source-maps", "dist/main.js"]

FROM base AS web
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV API_ORIGIN=http://api:3001
COPY --from=web-build --chown=node:node /app /app
WORKDIR /app/apps/web
USER node
EXPOSE 3000
CMD ["pnpm", "start", "--hostname", "0.0.0.0", "--port", "3000"]
