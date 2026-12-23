# OrbitDrop

A private studio for moving, converting, editing and signing files. It is made for one person, runs on your own computer or home server, and works in any modern browser on desktop and phone.

- **PDF Studio**: change existing text, add text, pictures, shapes, notes, highlights, stamps and form fields; redact; reorder, rotate, crop, insert and extract pages; merge, split, compress, protect, unlock.
- **Signing**: draw, type or upload a signature; ask others to sign in order with a personal link and an audit history; seal and check PDFs with a certificate.
- **Converters**: images (HEIC, JPG, PNG, WEBP, AVIF, GIF, TIFF, SVG…), video, audio, Office documents, archives. Batches, presets and ZIP downloads.
- **Transfer**: resumable uploads of large files; links with a password, expiry, download limit and QR code.
- **Text recognition** with confidence marks and correction, background removal, metadata removal, QR codes, hashes, comparison and more.

Files are encrypted on disk and processed on your machine. No outside service sees them.

## Start with Docker

```sh
cd orbitdrop
cp .env.example .env        # set ORBIT_SETUP_CODE and ORBIT_MASTER_KEY as described inside
docker compose up -d --build
```

Open http://localhost:3000 and create the owner account with your setup code. The first build downloads about 1.5 GB.

To use it from your phone, or without Docker, see [Installation](docs/INSTALL.md) and [Deployment](docs/DEPLOYMENT.md).

## More

[API](docs/API.md) · [Security](docs/SECURITY.md) · [Testing and known limits](docs/TESTING.md) · [Database schema](src/server/db.ts)

| Folder | What it holds |
| --- | --- |
| `src/app`, `src/components`, `src/lib` | The interface (Next.js, React, Tailwind) |
| `src/server` | API (Hono), accounts, storage, encryption, job queue, database |
| `src/worker` | The separate process that runs FFmpeg, LibreOffice, Tesseract and the rest |
| `src/shared/tools.ts` | Every tool and option. Forms, checks and the worker all read this one list |
| `engine` | Python: PDF editing, certificates, background removal |
| `tests` | Tests with real files |

Licences: PyMuPDF and the background model are AGPL-3.0. That is fine for running this yourself. If you change it and offer it to others over a network, the AGPL asks you to share your source with them.
