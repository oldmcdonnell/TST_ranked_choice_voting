FROM node:20-bookworm-slim AS build

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY backend/package.json backend/package-lock.json ./backend/
RUN cd backend && npm ci

COPY frontend/package.json frontend/package-lock.json ./frontend/
RUN cd frontend && npm ci
COPY frontend/ ./frontend/
RUN cd frontend && npm run build

FROM node:20-bookworm-slim

ENV NODE_ENV=production \
    PORT=8080 \
    DB_PATH=/data/tstky.sqlite \
    DOCUMENTS_DIR=/data/documents

WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
COPY --from=build /app/backend/node_modules ./node_modules
COPY backend/src ./src
COPY --from=build /app/frontend/dist ./public

EXPOSE 8080
CMD ["npm", "start"]
