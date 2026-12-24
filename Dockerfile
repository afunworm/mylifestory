# My Life Story: one container = the NestJS API + the built Angular app.
# Everything it keeps (SQLite database, generated secrets) lives in /data: use the named volume (see docker-compose.yml).
#   docker compose up -d --build

# ---- frontend (Angular 22 needs Node >= 22.22) ----
FROM node:24-alpine AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---- backend ----
FROM node:24-alpine AS backend
WORKDIR /src/backend
COPY backend/package.json backend/package-lock.json ./
# better-sqlite3 ships prebuilt binaries for linuxmusl (x64 / arm64): no compiler needed
RUN npm ci --no-audit --no-fund
COPY backend/ ./
RUN npm run build && npm prune --omit=dev

# ---- runtime ----
FROM node:24-alpine
RUN apk add --no-cache su-exec tzdata
ENV NODE_ENV=production \
    PORT=3700 \
    DATA_DIR=/data \
    STATIC_DIR=/app/public
WORKDIR /app/backend
COPY --from=backend /src/backend/package.json ./
COPY --from=backend /src/backend/node_modules ./node_modules
COPY --from=backend /src/backend/dist ./dist
COPY --from=frontend /src/frontend/dist/frontend/browser /app/public
COPY tools/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && mkdir -p /data
VOLUME /data
EXPOSE 3700
HEALTHCHECK --interval=30s --timeout=4s --start-period=15s CMD wget -qO- http://127.0.0.1:3700/api/auth/status >/dev/null || exit 1
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "dist/main.js"]
