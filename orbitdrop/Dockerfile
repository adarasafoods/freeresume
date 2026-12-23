ARG BASE=node:24-trixie-slim
FROM ${BASE} AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-venv ffmpeg imagemagick ghostscript qpdf poppler-utils 7zip libimage-exiftool-perl ca-certificates \
      libheif-examples libheif-plugin-libde265 libheif-plugin-x265 libheif-plugin-aomenc libheif-plugin-dav1d \
      tesseract-ocr tesseract-ocr-eng tesseract-ocr-fra tesseract-ocr-deu tesseract-ocr-spa tesseract-ocr-ita tesseract-ocr-por tesseract-ocr-nld \
      libreoffice-writer-nogui libreoffice-calc-nogui libreoffice-impress-nogui chromium \
      fonts-liberation fonts-dejavu-core fonts-noto-core fonts-crosextra-carlito fonts-crosextra-caladea util-linux tini \
 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt ./
RUN python3 -m venv .venv && .venv/bin/pip install --no-cache-dir -r requirements.txt

# The converter for the on-device version: engines only, with no database, no pages and no stored files.
FROM base AS converter
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
 && rm -rf node_modules/next node_modules/@next node_modules/better-sqlite3 node_modules/@aws-sdk node_modules/lucide-react node_modules/pdfjs-dist
COPY tsconfig.json ./
COPY scripts/fetch-model.mjs scripts/
RUN node scripts/fetch-model.mjs
COPY engine engine
COPY src/shared src/shared
COPY src/worker src/worker
COPY src/convert src/convert
COPY src/server/config.ts src/server/
# The probe fails the build if an engine is missing.
RUN mkdir -p /var/orbit && ORBIT_DATA_DIR=/var/orbit node --import tsx src/convert/caps.ts && rm -rf /var/orbit/*
ENV NODE_ENV=production ORBIT_DATA_DIR=/var/orbit
EXPOSE 80
ENTRYPOINT ["tini", "--"]
CMD ["node", "--import", "tsx", "src/convert/server.ts"]

FROM base AS app
COPY package.json package-lock.json ./
# SQLite's Node module is compiled here; the compiler does not stay in the image.
RUN apt-get update && apt-get install -y --no-install-recommends make g++ \
 && npm ci --no-audit --no-fund \
 && apt-get purge -y --auto-remove make g++ && rm -rf /var/lib/apt/lists/*
COPY . .
# The build opens a scratch database: remove it, so each installation creates its own data and key.
RUN node scripts/fetch-model.mjs && npm run build && npm prune --omit=dev --no-audit --no-fund \
 && rm -rf .next/cache data && mkdir -p data && chown node:node data
ENV NODE_ENV=production HOME=/tmp
USER node
EXPOSE 3000
ENTRYPOINT ["tini", "--"]
CMD ["npm", "run", "web"]
