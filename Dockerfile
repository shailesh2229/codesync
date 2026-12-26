# syntax=docker/dockerfile:1.7
# One file, two targets, and `hosted` at the end: the API as Vercel runs it.
#   docker build --target api -t codesync-api .
#   docker build --target web -t codesync-web --build-arg NEXT_PUBLIC_API_ORIGIN=https://api.example.com .

FROM node:24-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/web/scripts apps/web/scripts
RUN npm ci

FROM deps AS source
COPY . .

FROM source AS build-api
RUN npx -w @codesync/api prisma generate && npm run build -w @codesync/api

FROM source AS build-web
ARG NEXT_PUBLIC_API_ORIGIN=http://localhost:4100
ENV NEXT_PUBLIC_API_ORIGIN=$NEXT_PUBLIC_API_ORIGIN NEXT_TELEMETRY_DISABLED=1
RUN npm run build -w @codesync/web

# --- API ---------------------------------------------------------------------
FROM node:24-bookworm-slim AS api
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PORT=4100
COPY --from=build-api /app/package.json /app/package-lock.json ./
COPY --from=build-api /app/node_modules ./node_modules
COPY --from=build-api /app/packages/shared ./packages/shared
COPY --from=build-api /app/apps/api/package.json ./apps/api/
COPY --from=build-api /app/apps/api/dist ./apps/api/dist
COPY --from=build-api /app/apps/api/prisma ./apps/api/prisma
USER node
WORKDIR /app/apps/api
EXPOSE 4100
HEALTHCHECK --interval=15s --timeout=3s CMD node -e "fetch('http://localhost:4100/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Applies the schema, then starts. Node 24 runs the shared package's TypeScript directly.
CMD ["sh", "-c", "npx prisma db push --skip-generate && node dist/index.js"]

# --- Web ---------------------------------------------------------------------
FROM node:24-bookworm-slim AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3200
COPY --from=build-web /app/package.json ./
COPY --from=build-web /app/node_modules ./node_modules
COPY --from=build-web /app/packages/shared ./packages/shared
COPY --from=build-web /app/apps/web ./apps/web
USER node
WORKDIR /app/apps/web
EXPOSE 3200
CMD ["npx", "next", "start", "-p", "3200"]

# --- API on a host that may run several copies ---------------------------------
# Postgres passes live updates between the copies, which needs a direct connection, not a pooled one.
FROM api AS hosted
ENV CLUSTER=true PORT=80
CMD ["sh", "-c", "export DATABASE_URL=\"${DATABASE_URL_UNPOOLED:-$DATABASE_URL}\" PORT=\"${PORT:-80}\"; npx prisma db push --skip-generate && exec node dist/index.js"]
