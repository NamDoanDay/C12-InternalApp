FROM node:22-alpine AS dependencies
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
COPY backend/scripts/patch-minio.mjs ./scripts/patch-minio.mjs
RUN npm ci --omit=dev

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app/backend
COPY --from=dependencies /app/backend/node_modules ./node_modules
COPY backend/package.json ./package.json
COPY backend/src ./src
COPY database/migrations /app/database/migrations
COPY frontend/js/core/resource-header.js /app/frontend/js/core/resource-header.js
RUN mkdir -p /app/storage/uploads && chown node:node /app/storage/uploads
USER node
EXPOSE 3000
CMD ["node", "src/server.js"]
