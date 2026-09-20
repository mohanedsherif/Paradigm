FROM node:22.22.0-bookworm-slim

ENV NODE_ENV=production

WORKDIR /app

COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY . .

USER node

CMD ["npm", "run", "worker:media-embeddings"]
