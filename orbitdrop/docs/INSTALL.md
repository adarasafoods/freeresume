# Installation without Docker

Built and tested on Ubuntu 24.04 with Node 24 and Python 3.12. On Windows, use Docker or WSL 2. On a Mac, use Docker.

```sh
sudo apt install ffmpeg libreoffice-writer libreoffice-calc libreoffice-impress imagemagick ghostscript qpdf poppler-utils 7zip \
  libimage-exiftool-perl libheif-examples libheif-plugin-libde265 libheif-plugin-x265 libheif-plugin-aomenc \
  tesseract-ocr tesseract-ocr-fra tesseract-ocr-deu tesseract-ocr-spa tesseract-ocr-ita tesseract-ocr-por tesseract-ocr-nld \
  fonts-liberation fonts-dejavu-core fonts-noto-core python3-venv build-essential
cd orbitdrop
npm ci
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
npm run fetch-model          # background removal model, 130 MB download
cp .env.example .env         # fill in ORBIT_SETUP_CODE and ORBIT_MASTER_KEY
npm run build
npm start                    # web and worker together, on port 3000
```

HTML and Markdown to PDF also need Chrome or Chromium. If it is not found, set `CHROMIUM_PATH`.

A missing program does not stop the rest. The tools that need it say "awaiting configuration", and **Settings › Server** lists what is ready.

More text recognition languages: `sudo apt install tesseract-ocr-<code>` (or add the package to the `Dockerfile`), then restart the worker.

## Development

`npm run dev` starts the web app and the worker. `npm run typecheck` checks types. Tests: [TESTING.md](TESTING.md).

## Configuration

`.env.example` explains every setting. Changes need a restart.
