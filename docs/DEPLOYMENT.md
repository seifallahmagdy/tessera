# Deploying Tessera online (free tiers)

Status: **prepared, not deployed.** Everything below is free: Render's free web service, Cloudflare Pages, ImageKit's free plan, the existing MongoDB Atlas development database and the existing Gemini key. Local development (`npm run dev`) is unchanged.

## 1. What runs where

| Part | Where | Address (if the names are free) |
|---|---|---|
| API (Express 5, `server/`) | Render, free web service `tessera-api` | `https://tessera-api.onrender.com` |
| Attendee app (`attendee/`) | Cloudflare Pages project `tessera-attendee` | `https://tessera-attendee.pages.dev` |
| Organizer app (`organizer/`) | Cloudflare Pages project `tessera-organizer` | `https://tessera-organizer.pages.dev` |
| Uploaded event images | ImageKit (free plan), folder `/tessera/events` | `https://ik.imagekit.io/08zmmvv0z/tessera/events/<name>` |
| Data | MongoDB Atlas, database `tickets-system-dev`, user `tessera-dev-app-2026` | |
| AI summaries | Google Gemini, `gemini-3.5-flash-lite` | |

If Render or Cloudflare gives a different address because a name is taken, use the address it shows everywhere this guide uses the ones above.

How the parts talk: the two sites call the API across origins with the session token in the `Authorization` header (no cookies). The API answers CORS only for the exact origins in `CORS_ORIGINS`. Images: the organizer app sends each image to the API, which checks it (PNG, JPEG or WebP by its bytes, 3 MB at most) and uploads it to ImageKit with the private key, on the server only. The API returns the ImageKit address, the event stores it, and both sites load the image straight from ImageKit's CDN. The `images` collection keeps each image's ImageKit file id under its file name, and the API redirects an old `/uploads/<name>` address to the ImageKit one once that image has been moved.

## 2. Before you start

- **A Git repository.** Render deploys a web service from GitHub, GitLab or Bitbucket (or a public Git URL), and Pages builds from GitHub or GitLab. This folder is not a Git repository yet. Use a **private** GitHub repository. `.gitignore` already keeps out `server/.env`, `server/data/` (uploads, `.ticket-secret`, the old SQLite file), every `dist/` folder and `node_modules/`.
- Free accounts on [Render](https://render.com), [Cloudflare](https://dash.cloudflare.com) and [ImageKit](https://imagekit.io), and access to the Atlas project.
- Never paste a secret into chat, a commit, an issue or a screenshot. Secrets go only into the Render and Cloudflare dashboards and your own `server/.env`.

## 3. ImageKit: image storage

1. ImageKit dashboard → **Developer options** (API keys). The **URL endpoint** is `https://ik.imagekit.io/08zmmvv0z`; `render.yaml` already sets it as `IMAGEKIT_URL_ENDPOINT`.
2. On the same page, the **private key** (it starts with `private_`) is the one secret the API needs, as `IMAGEKIT_PRIVATE_KEY`. Copy it only into the Render dashboard (section 4) and, for the image move, your own `server/.env` (section 7). Never into a `VITE_` variable, a commit or chat.
3. The **public key** is not needed: it is only for uploads straight from a browser, which Tessera doesn't do. The API uploads with the private key, using the official SDK `@imagekit/nodejs`.

Uploaded images go to the folder `/tessera/events` under their random file names. Like the old `/uploads/<name>` addresses, ImageKit addresses can be opened by anyone who has them. Check the free plan's storage and bandwidth limits on your ImageKit dashboard.

## 4. Render: the API

1. Push the repository to GitHub (private).
2. Render dashboard → **New** → **Blueprint** → connect GitHub → pick the repository. Render reads [`render.yaml`](../render.yaml): one free web service, `tessera-api`, region Frankfurt (nearest to the Atlas cluster in Google Cloud Western Europe; it can't be changed later).
3. Render asks once for the values marked `sync: false`:

| Variable | Value |
|---|---|
| `MONGODB_URI` | The Atlas connection string for `tessera-dev-app-2026` (the one in your `server/.env`). |
| `MONGODB_EXPECTED_HOST` | The cluster host inside that string: the part after `@` and before the next `/` or `?` (it ends in `.mongodb.net`). |
| `TICKET_SECRET` | The **existing** secret. See below. |
| `GEMINI_API_KEY` | Your existing Gemini key (from `server/.env`). |
| `CORS_ORIGINS` | `https://tessera-attendee.pages.dev,https://tessera-organizer.pages.dev` (the real Pages addresses, exact, no trailing slash). |
| `IMAGEKIT_PRIVATE_KEY` | Your ImageKit private key (section 3). |

`render.yaml` already sets `NODE_ENV=production`, `MONGODB_DB=tickets-system-dev`, `MONGODB_EXPECTED_USER=tessera-dev-app-2026`, `GEMINI_MODEL=gemini-3.5-flash-lite` and `IMAGEKIT_URL_ENDPOINT=https://ik.imagekit.io/08zmmvv0z`. Render sets `PORT` itself (10000). Node.js 24.12.0 comes from [`.node-version`](../.node-version).

**Copying the ticket secret without displaying it.** In PowerShell, in the project folder:

```powershell
(Get-Content server\data\.ticket-secret -Raw).Trim() | Set-Clipboard
```

Paste it into the `TICKET_SECRET` box, then clear the clipboard:

```powershell
Set-Clipboard -Value ' '
```

If Windows clipboard history is on (Win+V), delete the entry there too. Do not generate a new secret: the API checks the newest issued tickets at startup and **refuses to start** if `TICKET_SECRET` doesn't match them, because a different secret would invalidate every QR code already issued.

Build and start, as `render.yaml` sets them:

- Build: `npm ci --workspace server --omit=dev` (only the API's runtime dependencies; the Vite apps are not built or run here)
- Start: `npm start` (runs `node src/index.js` in `server/`)
- Health check: `GET /api/health` → `{"ok":true}`

The first deploy is expected to **fail to connect to Atlas** until step 5 is done.

**What the API checks at startup with `NODE_ENV=production`** (it refuses to start otherwise): `MONGODB_DB` is exactly `tickets-system-dev`; the connection string is `mongodb+srv://`, signs in as `MONGODB_EXPECTED_USER` and points at `MONGODB_EXPECTED_HOST`; `TICKET_SECRET` is set and matches issued tickets; `CORS_ORIGINS` holds exact `https://` origins (no wildcard); `IMAGEKIT_PRIVATE_KEY` is a private key (`private_…`) and `IMAGEKIT_URL_ENDPOINT` an `https://` address. The shared database `tickets-system` is unreachable in every mode.

## 5. MongoDB Atlas: let Render in (no 0.0.0.0/0)

1. Render → your service → **Connect** (top right) → **Outbound** tab → copy the list of IP ranges.
2. Atlas → your project → **Security** → **Database & Network Access** → **IP Access List** → **Add IP Address**.
3. Add each Render range as its own entry (CIDR notation is accepted), with a comment such as `Render frankfurt outbound (shared)`, then **Confirm**. Keep your own computer's entry for local development.
4. Render → **Manual Deploy** → **Deploy latest commit** (or **Restart service**).

What this does and doesn't protect: Render's outbound ranges are **shared by every Render service in the Frankfurt region**, including other people's. The allow-list therefore keeps the rest of the internet out, but not other Render customers. What actually protects the data is the password and the restricted user: `tessera-dev-app-2026` has only `readWrite` on `tickets-system-dev` (checked on 21 Dec 2026). If the password ever leaks, rotate it in Atlas and update `MONGODB_URI` in Render. Exact static IPs need Render's paid dedicated IPs, which this deployment doesn't use. An Atlas project allows up to 200 access-list entries.

## 6. Cloudflare Pages: the two sites

Create two projects: Workers & Pages → **Create** → **Pages** → **Connect to Git** → the same repository.

| Setting | `tessera-attendee` | `tessera-organizer` |
|---|---|---|
| Production branch | `main` | `main` |
| Framework preset | None | None |
| Root directory (advanced) | empty (repository root) | empty (repository root) |
| Build command | `npm ci && npm run build -w attendee` | `npm ci && npm run build -w organizer` |
| Build output directory | `attendee/dist` | `organizer/dist` |
| Variables | `VITE_API_BASE_URL` = `https://tessera-api.onrender.com`<br>`VITE_ORGANIZER_URL` = `https://tessera-organizer.pages.dev/` | `VITE_API_BASE_URL` = `https://tessera-api.onrender.com`<br>`VITE_ATTENDEE_URL` = `https://tessera-attendee.pages.dev`<br>`VITE_BASE_PATH` = `/` |

- These are build-time variables: Vite writes them into the JavaScript, so change them only together with a new build (**Retry deployment**). They are addresses, not secrets.
- `VITE_BASE_PATH=/` serves the organizer app from the root of its own site (it lives under `/organizer/` only in one-process mode).
- Node.js 24.12.0 comes from `.node-version`. Pages installs dependencies by itself before the build command; to skip that duplicate install, add the variable `SKIP_DEPENDENCY_INSTALL` = `1`.
- **Page refresh and direct links** need no `_redirects` file: when a path has no file and the site has no top-level `404.html` (neither app has one), Pages serves the root `index.html`, so the React router takes over. Don't add a `/* /index.html 200` rule.
- Preview deployments get other addresses (`<hash>.tessera-attendee.pages.dev`) that are not in `CORS_ORIGINS`, so previews can't call the API. Use the production addresses.
- A Pages project made with Git can't later switch to Direct Upload, and the other way round.

If the Pages addresses differ from the ones above, update `CORS_ORIGINS` in Render and the `VITE_…_URL` variables in the other Pages project, then redeploy.

## 7. Move the existing images to ImageKit

Images uploaded so far live only in `server/data/uploads/` on this computer (18 files on 21 Dec 2026). Four events in `tickets-system-dev` (ids 1 to 4) point at four of them as `/uploads/<name>`; the other 14 files are not used by any event and stay where they are. The script moves only the images events use:

- it uploads each one to ImageKit (`/tessera/events/<same name>`) and records it in the `images` collection;
- then it changes only those events' `imageUrl` from `/uploads/<name>` to the ImageKit address.

It opens only `tickets-system-dev` (the same check as the server; anything else is refused before connecting). It never changes or deletes a local file, never uploads an image that is already recorded, and changes nothing without `--apply`, so it is safe to run again.

Run it after the API is live on Render (sections 4 and 5), from the project folder on this computer:

1. Add the two ImageKit settings to your local `server/.env`, below the existing lines, and keep `NODE_ENV=development`:

```
IMAGEKIT_PRIVATE_KEY=private_...
IMAGEKIT_URL_ENDPOINT=https://ik.imagekit.io/08zmmvv0z
```

   Type the private key in your editor; don't paste it anywhere else. Local development still stores new images on disk.
2. Dry run (reads files and events, uploads and changes nothing). Expect `4 to upload, 0 already in ImageKit, 4 events to update` and `14 files no event uses`:

```powershell
npm run migrate:uploads
```

3. Move them:

```powershell
npm run migrate:uploads -- --apply
```

   Expect `4 uploaded, 0 already in ImageKit, 4 events updated.` If it stops partway, run the same command again: recorded images are not uploaded twice, and events still on an old address are updated.
4. Run the dry run again: it should report `0 to upload` and `0 events to update`. Open the attendee site: all four events show their images.

Seeded demo events use `https://` image addresses and need no moving. Images you upload later from a **local** server are saved on this computer only (their event stores `/uploads/<name>`), so the deployed sites can't show them until you run step 3 again.

## 8. Order of steps

1. Push the project to a private GitHub repository.
2. Find the ImageKit private key (section 3).
3. Create the Render Blueprint (section 4). The first deploy fails at the Atlas connection: expected.
4. Add Render's outbound ranges to Atlas and redeploy (section 5). Open `https://tessera-api.onrender.com/api/health`.
5. Create both Pages projects (section 6).
6. If any address differs, fix `CORS_ORIGINS` and the `VITE_…_URL` variables and redeploy.
7. Move the existing images to ImageKit (section 7).
8. Check everything (section 9).

## 9. Checking the deployment

- `https://tessera-api.onrender.com/api/health` answers `{"ok":true}`.
- Render's log shows `MongoDB database: tickets-system-dev`, `AI summaries: enabled (gemini-3.5-flash-lite)`, `Uploaded images: ImageKit (https://ik.imagekit.io/08zmmvv0z)` and `Ticket secret: verified against 5 existing tickets`.
- Attendee site: events and their images load, a direct link such as `/events/1` survives a refresh, signing in works, an existing booking's ticket shows its QR code, and a new booking succeeds.
- Organizer site: signing in works, a new event image uploads (its address starts with `https://ik.imagekit.io/08zmmvv0z/tessera/events/`) and still shows after a Render restart, and check-in by ticket reference works.
- The browser console shows no CORS errors.

## 10. Free-tier behaviour to expect

- **Render free spins down after 15 minutes without traffic**; the next request waits about a minute. Before a demo, open `/api/health` and wait for it to answer. 750 free instance hours a month cover one service running all month. Render may restart a free service at any time; nothing on its disk is kept, which is why images are in ImageKit.
- Pages: 500 builds a month on the free plan. ImageKit: see the free plan's storage and bandwidth limits on its dashboard.
- Gemini free tier: Google may use what is sent to improve its products (the app says so next to the summary), and the request limits are small.
- Login throttling and the summary rate limit are kept in the API's memory, so a restart resets them (one instance only, as on Render free).

## 11. Updating and rolling back

- Pushing to `main` redeploys the API (`autoDeployTrigger: commit`) and rebuilds both sites.
- Render: **Events** → pick an earlier deploy → **Rollback**. Pages: **Deployments** → an earlier one → **Rollback to this deployment**.
- To stop serving the site, suspend the Render service and the Pages projects; nothing in Atlas or ImageKit is deleted by that.
