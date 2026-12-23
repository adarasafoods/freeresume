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
