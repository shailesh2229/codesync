# syntax=docker/dockerfile:1.7
# One file, two targets:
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

FROM deps AS build
ARG NEXT_PUBLIC_API_ORIGIN=http://localhost:4100
ENV NEXT_PUBLIC_API_ORIGIN=$NEXT_PUBLIC_API_ORIGIN NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN npx -w @codesync/api prisma generate \
 && npm run build -w @codesync/api \
 && npm run build -w @codesync/web

# --- API ---------------------------------------------------------------------
FROM node:24-bookworm-slim AS api
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PORT=4100
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/shared ./packages/shared
COPY --from=build /app/apps/api/package.json ./apps/api/
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/prisma ./apps/api/prisma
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
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/shared ./packages/shared
COPY --from=build /app/apps/web ./apps/web
USER node
WORKDIR /app/apps/web
EXPOSE 3200
CMD ["npx", "next", "start", "-p", "3200"]
