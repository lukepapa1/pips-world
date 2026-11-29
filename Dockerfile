FROM node:22-bookworm-slim

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY agent/package.json ./agent/package.json
COPY world/package.json ./world/package.json
COPY shared/package.json ./shared/package.json
RUN npm ci

# Chromium draws blueprint previews. A small /dev/shm is handled at launch, and the server draws a simple picture if the browser cannot start.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npx playwright install --with-deps chromium

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV DATA_DIR=/data

CMD ["npm", "start"]
