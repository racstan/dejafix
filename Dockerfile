# dejafix as a container: `docker run -i --rm ghcr.io/racstan/dejafix` is a stdio MCP server, and the
# other commands (lookup, list, dashboard...) work as arguments. The dashboard listens on every address
# inside the container (DEJAFIX_HOST) on port 4660, so publish it with -p 127.0.0.1:4660:4660 and run
# it with --no-open. The global runbook and the project list live in /data; mount a volume there to
# keep them. See "Run it with Docker" in the README.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY scripts ./scripts
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
# tini: passes signals on and reaps child processes.
RUN apk add --no-cache tini && mkdir -p /data && chown node:node /data
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY LICENSE.md README.md ./

ARG VERSION=dev
LABEL io.modelcontextprotocol.server.name="io.github.racstan/dejafix" \
      org.opencontainers.image.title="dejafix" \
      org.opencontainers.image.description="A team-owned runbook of known problems and fixes, looked up by symptom. Free for personal and other noncommercial use." \
      org.opencontainers.image.source="https://github.com/racstan/dejafix" \
      org.opencontainers.image.url="https://github.com/racstan/dejafix#readme" \
      org.opencontainers.image.licenses="PolyForm-Noncommercial-1.0.0" \
      org.opencontainers.image.authors="Rachit Asthana" \
      org.opencontainers.image.version="${VERSION}"

ENV NODE_ENV=production \
    DEJAFIX_CONTAINER=1 \
    DEJAFIX_HOST=0.0.0.0 \
    DEJAFIX_PORT=4660 \
    DEJAFIX_HOME=/data
VOLUME /data
EXPOSE 4660
USER node
ENTRYPOINT ["/sbin/tini", "--", "node", "/app/dist/cli.js"]
