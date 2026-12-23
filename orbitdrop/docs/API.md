# API

Base address: `/api`. Requests and answers are JSON unless noted. Source: `src/server/api`.

**Signing in** sets an HTTP-only cookie. Every request that is not `GET` must also send the header `x-orbit: 1`, and an `Origin` header, if present, must match. **Errors** look like `{ "error": "What went wrong and what to do", "code": "optional" }` with a fitting status: 400 invalid, 401 not signed in, 403 refused, 404 missing, 409 conflict, 410 expired, 413 too large, 422 malware found, 429 too many attempts, 503 awaiting configuration, 507 storage full.

Example:

```sh
A=http://localhost:3000/api; H='x-orbit: 1'
curl -c jar -H "$H" -H 'content-type: application/json' -d '{"email":"you@example.com","password":"…"}' $A/auth/login
ID=$(curl -s -b jar -H "$H" -H 'content-type: application/json' -d "{\"name\":\"a.heic\",\"size\":$(stat -c%s a.heic)}" $A/uploads | jq -r .id)
curl -b jar -H "$H" -X PUT --data-binary @a.heic $A/uploads/$ID/0          # one request per chunk
FILE=$(curl -s -b jar -H "$H" -X POST $A/uploads/$ID/complete | jq -r .id)
curl -b jar -H "$H" -H 'content-type: application/json' -d "{\"tool\":\"image.convert\",\"fileIds\":[\"$FILE\"],\"options\":{\"format\":\"jpg\"}}" $A/jobs
```

## Without an account

| Request | Purpose |
| --- | --- |
| `GET /health` | `{ok, worker}` |
| `GET /auth/state` · `POST /auth/setup` · `POST /auth/login` | First run and sign-in |
| `POST /auth/passkey/options` · `/auth/passkey/login` | Sign in with a passkey |
| `GET /share/:token` · `POST …/unlock {password}` · `POST …/download {fileId?}` | Open a share link. After unlocking, send the answer's `pass` as header `x-share-pass`. No `fileId` means everything as a ZIP |
| `GET /signing/:token` · `GET …/document` · `POST … {consent:true, values}` · `POST …/decline {reason}` | What a signer can do |
| `GET /dl/:id?…` · `GET /zip/:ticket` | Signed, short-lived download addresses. `/dl` supports `Range` |

## Files

| Request | Purpose |
| --- | --- |
| `POST /uploads {name,size,folderId?,relPath?,temporary?}` | Start. Answers `{id,chunkSize,chunks}` |
| `PUT /uploads/:id/:n` | One chunk, raw bytes. Optional `x-sha256` is checked |
| `GET /uploads/:id` | Which chunks arrived, for resuming. Kept for 7 days |
| `POST /uploads/:id/complete` · `DELETE /uploads/:id` | Check type, scan, store; or cancel |
| `GET /files?view=&folder=&q=&kind=&sort=&dir=&limit=&offset=` | List. `view`: `library`, `all`, `favourites`, `trash` |
| `GET`/`PATCH /files/:id {name?,favourite?}` | One file |
| `GET /files/:id/content` · `/link` · `/preview/thumb` · `/preview/view` | Bytes, download address, previews (202 while being made) |
| `POST /files/zip` · `/delete {ids,forever?}` · `/restore` · `/move {ids,folderId}` · `/keep` | Many at once, with `{ids}` |
| `GET`/`POST /folders`, `PATCH`/`DELETE /folders/:id` | Folders |

## Jobs

`POST /jobs {tool, fileIds, options, privacy?, label?}` answers a batch: `{id, jobs:[{id,status,progress,message,error,eta,outputs,result}]}`. Tool names and options are in [`src/shared/tools.ts`](../src/shared/tools.ts), and options are checked against it. Status runs `waiting → analysing → processing/converting → finalising → completed`, or `failed`, `cancelled`.

`GET /jobs?q=&limit=&offset=` · `GET /jobs/active` · `GET /jobs/last/:tool` · `GET /jobs/:id` · `POST /jobs/:id/cancel` · `POST /jobs/:id/retry` (job or batch id) · `DELETE /jobs/:id` · `DELETE /jobs` · `GET /presets/:tool`, `POST /presets`, `DELETE /presets/:id`

## Sharing and signing

| Request | Purpose |
| --- | --- |
| `GET`/`POST /shares {fileIds,title,message,visibility,password,expiresHours,maxDownloads}` | Links. `0` means no expiry or limit |
| `PATCH /shares/:id` · `POST /shares/:id/revoke` · `DELETE /shares/:id` | Change, turn off, remove |
| `GET`/`POST /signatures`, `DELETE /signatures/:id` | Saved signatures |
| `GET /certificates` · `POST /certificates/generate` · `/import {p12,pass,name}` · `DELETE /certificates/:id` | Certificates |
| `GET`/`POST /envelopes`, `GET`/`DELETE /envelopes/:id`, `POST …/remind`, `POST …/cancel` | Signing requests. Field positions are PDF points from the top left of the page as displayed |

## Account and system

`GET`/`PATCH /account` · `POST /account/logout` · `POST /account/password` · `POST /account/passkeys/options`, `POST /account/passkeys`, `DELETE /account/passkeys/:id` · `DELETE /account/sessions/:id` · `GET /system` (engines and optional services) · `/system/storage` · `/system/recent` · `/system/audit` · `/system/notifications` (`POST …/read`) · `GET`/`PATCH /system/settings`
