# On Vercel, with files kept on each device

This version works on the free Hobby plan, which is for personal, non-commercial use. The pages are static. A second service, the converter, starts when a job needs it and stops afterwards.

## Set-up

1. In Vercel, create a project from this repository and set **Root Directory** to `orbitdrop`. `vercel.json` describes both services.
2. Add an environment variable `ORBIT_ACCESS_CODE` for Production: a long random text of at least 12 characters. `openssl rand -base64 24` makes one.
3. Deploy. The first build downloads the converters and takes several minutes.
4. Open the address on your phone, add it to the Home Screen, open it **from there**, and enter the access code.

On an iPhone the Home Screen app and Safari keep separate files, so always use the Home Screen app.

## Limits

- One conversion: up to 1 GB in and out, and just under five minutes. OrbitDrop has to stay open while it runs. If it is cut off, it starts again when you reopen it.
- The free plan has a monthly allowance of processor time and memory, shared by all projects in the account. Video uses the most.
- Files do not move between devices by themselves. Use **Settings › Backup** for that, and to protect against losing them: clearing website data or deleting the app deletes the files. Safari may also clear a website that is not on the Home Screen after seven days without use.
- Looking at files, organising, sharing and backups work without a connection. Converting, saving PDF edits and signing need one.
- No links for other people and no signing requests: there is nowhere to keep the files for them.

## On your own computer

```sh
npm run build:device
ORBIT_ACCESS_CODE=<12 or more characters> npm run start:device
```

`MAX_JOB_MB` and `JOB_SECONDS` change the converter's limits.
