# Security

## What protects your files

- **One owner.** Creating the account needs `ORBIT_SETUP_CODE`, so a stranger cannot claim a new server. There is no registration after that.
- **Encryption on disk.** Each file has its own AES-256-GCM key, itself encrypted with the master key. Previews, saved signatures, certificates, link tokens and job settings are encrypted too. File names, sizes and dates in the database are **not**: use disk encryption if those matter.
- **Deletion.** Deleting for good removes the data and destroys its key, so leftovers on the disk cannot be read. Backups you made earlier still contain it.
- **Links.** Share and signing links hold 144 bits or more of randomness. Downloads use signed addresses that expire within an hour and stop when the link is turned off. Storage locations and credentials never reach the browser.
- **Sign-in.** scrypt password hashes, optional passkeys, HTTP-only cookies, limited attempts, a list of signed-in devices, and a security log.
- **Requests from other sites** are refused by SameSite cookies, a required header and an Origin check. A content security policy blocks scripts and content from elsewhere.
- **Uploads** are checked by content, not only by name. With ClamAV set up, infected files are refused, and nothing is accepted while the scanner is unreachable. Files above ClamAV's own size limit are stored as not scanned.
- **Converters** open untrusted files, so they run in a separate worker, each with a time limit, a file size limit, a bare environment and no network. With Docker the whole worker has none. **Settings › Server** shows whether this is active.
- **Archives** are checked before extraction for paths that escape, links and extreme expansion.
- **Privacy mode** deletes originals when processing ends and results after an hour.
- **No third parties.** No analytics, no AI services, no remote fonts. The background model runs locally.

## What it does not protect against

- **Someone who controls the server, or has the master key and the data.** This is encryption at rest, not end-to-end encryption: the server must read files to convert them.
- **PDF permissions** (no printing, no copying) are requests that PDF readers may ignore. Nothing can prevent a screenshot. Only the opening password really locks a PDF.
- **A drawn, typed or uploaded signature** is an ordinary electronic signature. The picture alone does not prove who signed.
- **A certificate signature** shows that the file has not changed. Only a certificate from an authority the reader trusts says who you are. Self-signed ones do not, and nothing here is a qualified signature under eIDAS or similar law. Ask a lawyer when it matters.
- **Signing requests** record what the server saw: times, hashes and, with `TRUST_PROXY=1`, addresses. Whoever holds the link can sign, so identity rests on how you sent it. The history is hash-linked, which reveals later edits, but the server's owner could rebuild it whole.
- **Redaction** deletes the text and image parts under the box in the new copy. The original file still has them.

## Checklist before going public

1. HTTPS, with `APP_URL` starting `https://`.
2. A long random `ORBIT_SETUP_CODE`, and your account created straight away.
3. `ORBIT_MASTER_KEY` set and backed up apart from the data.
4. `TRUST_PROXY=1` only when a proxy is really in front.
5. ClamAV if you open files from people you do not know.
6. Regular updates: `npm audit`, and rebuild the image for system packages.

## The on-device version

- Files, signatures, certificates and settings are in the browser's own storage (IndexedDB). They are not encrypted by OrbitDrop: the device's lock and disk encryption protect them. Anyone who can use your unlocked browser can open them.
- The pages are public but hold no data. The converter answers only to the access code (`ORBIT_ACCESS_CODE`, 12 characters or more), which is compared in constant time and kept in the browser after you type it once.
- To convert, edit or sign, a file goes to the converter over an encrypted connection, is written to a private folder, and is deleted when the job ends, fails or is cut off. Nothing about the file is logged. The hosting company runs that machine, as with any website.
- A backup is a plain ZIP and includes signatures and private keys of certificates.
