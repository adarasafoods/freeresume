# Deployment

OrbitDrop needs a machine that stays on: a computer, a NAS with Docker, or a small server. Plan for 4 GB of memory, 2 processor cores and room for your files.

It **cannot** run on GitHub Pages, Vercel or similar hosts. Those have no lasting disk and no way to run the converters.

## Reaching it from your phone

By default only the same computer can open it. Browsers allow passkeys, copying links, installing the app and the share sheet only over HTTPS (or on `localhost`), so use one of these:

**Private, recommended: a VPN such as Tailscale.** Install it on the server and phone, then run `tailscale serve --bg 3000`. Put the `https://…ts.net` address it prints in `APP_URL`. Only your devices can connect, so people outside cannot open share or signing links.

**Public, if others should open your links:** point a domain at the server, open ports 80 and 443, then set:

```ini
APP_URL=https://files.example.com
DOMAIN=files.example.com
TRUST_PROXY=1
```

Run `docker compose --profile https up -d --build`. Caddy obtains and renews the certificate.

`APP_URL` must be exactly the address you type. If it changes, old links and passkeys stop working.

On an iPhone: Share › Add to Home Screen. On Android: Install app. On Android, OrbitDrop then also appears in the share sheet. iOS does not offer that to web apps.

## Backups

Back up **both**. One is useless without the other:

1. The data folder (`data/`, or the Docker volume `data`).
2. `ORBIT_MASTER_KEY`, or `data/master.key` if you left the setting empty. Keep it apart from the data.

```sh
docker compose stop
docker run --rm -v orbitdrop_data:/d -v "$PWD":/out alpine tar czf /out/orbitdrop-backup.tgz -C /d .
docker compose start
```

## Updating

Back up, get the new source, then `docker compose up -d --build`. The database upgrades itself.

## Optional services

| Service | Settings | Without it |
| --- | --- | --- |
| Email for signing requests | `SMTP_URL`, `SMTP_FROM` | You copy each signer's link and send it yourself |
| ClamAV | `CLAMD_HOST=clamav` and `--profile scan` (about 1.5 GB more memory) | Files are marked as not scanned |
| Timestamp server | `ORBIT_TSA_URL` | Signing time comes from the server's clock |
| S3 storage | `S3_…` | Files stay on the local disk |

With Docker, S3 and the timestamp server need the worker to have a network: remove `network_mode: none` from `docker-compose.yml`. The converters then rely on the per-process isolation described in [SECURITY.md](SECURITY.md).

## If you forget your password

There is no reset by email. On the server, this removes the password and all sessions, and keeps the files. Then set up the account again with your setup code:

```sh
docker compose exec web node scripts/reset-owner.mjs     # or: node scripts/reset-owner.mjs
```
