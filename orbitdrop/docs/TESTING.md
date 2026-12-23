# Testing and known limits

```sh
npm run typecheck
npm test                       # engines, API, queue, storage, signing
npm run build && npm run test:ui   # real browser, desktop and phone
npm run build:device && npm run test:ui:device   # the same for the on-device version
```

`npm test` makes real files with FFmpeg, LibreOffice, libheif and others, runs every tool through the real API and worker, then opens each result with a different program and checks its contents. `npm run test:ui` needs Playwright with Chromium. It drives the built app: upload, pause, reload and resume of a 300 MB file with a checksum, PDF edits checked in the saved file, finger-drawn signatures, two people signing in order from phones, protected links, passkeys, and page widths on a phone. `BIG_MB=2000` tests a larger upload, and `SHOTS=folder` saves screenshots.

## Known limits

**PDF**
- Existing text is changed one line or piece at a time, and nothing after it moves. If the document's font lacks a letter you type, a similar font is used and the app says so. Text in scans is a picture: run text recognition, or cover it and type over.
- PDF to Word rebuilds the layout by analysis. Simple pages come out well. Dense tables, columns and forms need checking.
- Saving edits breaks a certificate signature already in the file. Sign last.
- On screen, new text may differ slightly from the saved PDF when the Liberation fonts are not on your device.

**Pictures and media**
- HEIC works for reading and writing, including rotation and metadata. The test files are made with libheif, not taken on an iPhone. Live Photo video is not included.
- RAW camera files are not supported. SVG output traces shapes and suits logos, not photos.
- Protected (DRM) media cannot be converted.

**Text recognition** works on print. Handwriting is mostly wrong.

**Phones**
- Uploads stop when iOS puts the browser in the background. They resume when you return, or when you choose the same file again.
- Browser notifications appear only while OrbitDrop is open.
- Tested in Chromium with phone emulation. Real iPhones, and Safari and Firefox, have not been tested.

**Interface** is in English. The language setting changes dates and numbers.

**Docker** was tested, including HTTPS and the setup script, on an Ubuntu base without Chromium. The published Debian base with Chromium has not been built yet, and neither has a certificate been requested for a real domain.
