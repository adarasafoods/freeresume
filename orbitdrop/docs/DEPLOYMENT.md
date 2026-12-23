# Deployment

This page is about the self-hosted version. For the one that keeps files on each device, see [Vercel](VERCEL.md).

Self-hosted OrbitDrop needs a machine that stays on: a computer, a NAS with Docker, or a small server. Plan for 4 GB of memory, 2 processor cores and room for your files.

## Reaching it from your phone

By default only the same computer can open it. Browsers allow passkeys, copying links, installing the app and the share sheet only over HTTPS (or on `localhost`), so use one of these:

**Private, recommended: a VPN such as Tailscale.** Install it on the server and phone, then run `tailscale serve --bg 3000`. Put the `https://…ts.net` address it prints in `APP_URL`. Only your devices can connect, so people outside cannot open share or signing links.

**A normal website, on a rented server.** Works from any device, and others can open your links.

1. Rent a server with Ubuntu 24.04, 4 GB of memory, 2 processor cores and 40 GB of disk or more. Open ports 80 and 443 if it has a firewall.
2. In your domain's DNS settings, add an `A` record such as `files.example.com` pointing to the server's IP address.
3. On the server, run:

```sh
git clone <this repository> orbit && cd orbit/orbitdrop
sudo bash scripts/setup-server.sh files.example.com
```

It installs Docker, creates the settings and keys, builds the app and obtains the HTTPS certificate. At the end it prints your address, the setup code and the encryption key. Create your account straight away, and keep the key somewhere safe.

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

Back up, get the new source, then run `setup-server.sh` again (or `docker compose up -d --build`). The database upgrades itself.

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
