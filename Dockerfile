FROM node:22-bookworm-slim AS base
WORKDIR /app
COPY package*.json ./
COPY frontend/package.json frontend/
COPY backend/package.json backend/

FROM base AS build
RUN npm ci
COPY . .
ENV VITE_SUPPORT_EMAIL=support@jobsforwomen.info
RUN npm run build

FROM base AS runtime
RUN npm ci --omit=dev --workspace=@jfw/backend --include-workspace-root
COPY --from=build /app/frontend/dist frontend/dist
COPY --from=build /app/backend/dist-api backend/dist-api
WORKDIR /app/backend
USER node
ENV NODE_ENV=production PORT=80
EXPOSE 80
CMD ["node", "dist-api/backend/server/index.js"]
