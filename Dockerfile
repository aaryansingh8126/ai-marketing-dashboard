FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
COPY . .
RUN npx next build

# Web server
FROM node:22-slim AS web
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.js"]

# Background jobs, migrations and scripts
FROM node:22-slim AS worker
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci --omit=dev
COPY lib ./lib
COPY worker ./worker
COPY scripts ./scripts
COPY db ./db
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "process.exit(Date.now()-Number(require('fs').readFileSync('/tmp/amcc-worker-alive','utf8'))<60000?0:1)"
CMD ["node", "--import", "tsx", "worker/index.ts"]
