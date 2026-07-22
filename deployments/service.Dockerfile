FROM node:24-bookworm-slim@sha256:6f7b03f7c2c8e2e784dcf9295400527b9b1270fd37b7e9a7285cf83b6951452d

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    NODE_ENV=development
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@11.13.1 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml nx.json tsconfig.base.json ./
RUN pnpm install --ignore-workspace --frozen-lockfile --ignore-scripts \
    && pnpm exec playwright install --with-deps chromium \
    && rm -rf node_modules
COPY pnpm-lock.yaml ./pnpm-lock.yaml
COPY apps ./apps
COPY packages ./packages
COPY config ./config
COPY schemas ./schemas
COPY catalogs ./catalogs
COPY fixtures ./fixtures
COPY prompts ./prompts
COPY vendor-evidence ./vendor-evidence
COPY tools ./tools
COPY agent ./agent
COPY adr ./adr
COPY AGENTS.md ./AGENTS.md
RUN pnpm install --frozen-lockfile \
    && NODE_ENV=production pnpm --filter @synthetic-emr/generator-web build:client \
    && mkdir -p /app/tmp/service-worker /app/output \
    && chown -R node:node /app/tmp /app/output /ms-playwright
RUN mkdir -p /corepack \
    && cp -a /root/.cache/node/corepack/v1 /corepack/v1 \
    && chown -R node:node /corepack

ENV COREPACK_HOME=/corepack
USER node
ENTRYPOINT ["pnpm"]
