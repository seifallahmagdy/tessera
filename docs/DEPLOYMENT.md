# Deploying Tessera online (free tiers)

Status: **prepared, not deployed.** Everything below is free: Render's free web service, Cloudflare Pages, Cloudflare R2's free tier, the existing MongoDB Atlas development database and the existing Gemini key. Local development (`npm run dev`) is unchanged.

## 1. What runs where

| Part | Where | Address (if the names are free) |
|---|---|---|
| API (Express 5, `server/`) | Render, free web service `tessera-api` | `https://tessera-api.onrender.com` |
| Attendee app (`attendee/`) | Cloudflare Pages project `tessera-attendee` | `https://tessera-attendee.pages.dev` |
| Organizer app (`organizer/`) | Cloudflare Pages project `tessera-organizer` | `https://tessera-organizer.pages.dev` |
| Uploaded event images | Cloudflare R2 bucket `tessera-uploads` (private) | served by the API at `/uploads/<name>` |
| Data | MongoDB Atlas, database `tickets-system-dev`, user `tessera-dev-app-2026` | |
| AI summaries | Google Gemini, `gemini-3.5-flash-lite` | |

If Render or Cloudflare gives a different address because a name is taken, use the address it shows everywhere this guide uses the ones above.

How the parts talk: the two sites call the API across origins with the session token in the `Authorization` header (no cookies). The API answers CORS only for the exact origins in `CORS_ORIGINS`. Images stay private in R2: the API signs its R2 requests with an S3 API token and serves each image at the same `/uploads/<name>` address it always had, so stored events keep working.

## 2. Before you start

- **A Git repository.** Render deploys a web service from GitHub, GitLab or Bitbucket (or a public Git URL), and Pages builds from GitHub or GitLab. This folder is not a Git repository yet. Use a **private** GitHub repository. `.gitignore` already keeps out `server/.env`, `server/data/` (uploads, `.ticket-secret`, the old SQLite file), every `dist/` folder and `node_modules/`.
- Free accounts on [Render](https://render.com) and [Cloudflare](https://dash.cloudflare.com), and access to the Atlas project.
- Never paste a secret into chat, a commit, an issue or a screenshot. Secrets go only into the Render and Cloudflare dashboards and your own `server/.env`.

## 3. Cloudflare R2: the image bucket

1. Cloudflare dashboard → **R2 object storage**. If asked, subscribe to R2 (the free tier is 10 GB-month of storage, 1 million writes and 10 million reads a month; the checkout may ask for a payment method).
2. **Create bucket**: name `tessera-uploads`, default (automatic) location, **Standard** storage class, no jurisdiction. Leave public access **off** (the default).
3. R2 **Overview** → **Account Details**: copy the **Account ID** (for `R2_ACCOUNT_ID`).
4. **Account Details** → **Manage** next to *API Tokens* → **Create Account API token**:
   - Permissions: **Object Read & Write**.
   - Specify bucket: **only `tessera-uploads`**.
   - Create, then copy the **Access Key ID** and **Secret Access Key**. The secret is shown once.

The API needs only those four values. Nothing in the front-ends ever sees them.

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
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | From step 3. |

`render.yaml` already sets `NODE_ENV=production`, `MONGODB_DB=tickets-system-dev`, `MONGODB_EXPECTED_USER=tessera-dev-app-2026`, `GEMINI_MODEL=gemini-3.5-flash-lite` and `R2_BUCKET=tessera-uploads`. Render sets `PORT` itself (10000). Node.js 24.12.0 comes from [`.node-version`](../.node-version).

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

**What the API checks at startup with `NODE_ENV=production`** (it refuses to start otherwise): `MONGODB_DB` is exactly `tickets-system-dev`; the connection string is `mongodb+srv://`, signs in as `MONGODB_EXPECTED_USER` and points at `MONGODB_EXPECTED_HOST`; `TICKET_SECRET` is set and matches issued tickets; `CORS_ORIGINS` holds exact `https://` origins (no wildcard); all four R2 settings are present. The shared database `tickets-system` is unreachable in every mode.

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

## 7. Copy the existing images to R2

The images already uploaded locally live in `server/data/uploads/` (18 files on 21 Dec 2026). Copy them once the bucket exists. The script only reads local files and never deletes anything; files already in the bucket are skipped, so it can run again.

1. Add the four R2 values to your local `server/.env` (`R2_ACCOUNT_ID`, `R2_BUCKET=tessera-uploads`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`). Local development keeps storing images on disk anyway.
2. Dry run (uploads nothing, lists what would be copied):

```powershell
npm run migrate:uploads
```

3. Copy:

```powershell
npm run migrate:uploads -- --apply
```

Seeded demo events use `https://` image addresses and need no copying.

## 8. Order of steps

1. Push the project to a private GitHub repository.
2. Create the R2 bucket and token (section 3).
3. Create the Render Blueprint (section 4). The first deploy fails at the Atlas connection: expected.
4. Add Render's outbound ranges to Atlas and redeploy (section 5). Open `https://tessera-api.onrender.com/api/health`.
5. Create both Pages projects (section 6).
6. If any address differs, fix `CORS_ORIGINS` and the `VITE_…_URL` variables and redeploy.
7. Copy the existing images (section 7).
8. Check everything (section 9).

## 9. Checking the deployment

- `https://tessera-api.onrender.com/api/health` answers `{"ok":true}`.
- Render's log shows `MongoDB database: tickets-system-dev`, `AI summaries: enabled (gemini-3.5-flash-lite)`, `Uploaded images: Cloudflare R2 bucket "tessera-uploads"` and `Ticket secret: verified against 5 existing tickets`.
- Attendee site: events and their images load, a direct link such as `/events/1` survives a refresh, signing in works, an existing booking's ticket shows its QR code, and a new booking succeeds.
- Organizer site: signing in works, a new event image uploads and still shows after a Render restart, and check-in by ticket reference works.
- The browser console shows no CORS errors.

## 10. Free-tier behaviour to expect

- **Render free spins down after 15 minutes without traffic**; the next request waits about a minute. Before a demo, open `/api/health` and wait for it to answer. 750 free instance hours a month cover one service running all month. Render may restart a free service at any time; nothing on its disk is kept, which is why images are in R2.
- Pages: 500 builds a month on the free plan. R2: 10 GB-month, 1 million writes, 10 million reads a month.
- Gemini free tier: Google may use what is sent to improve its products (the app says so next to the summary), and the request limits are small.
- Login throttling and the summary rate limit are kept in the API's memory, so a restart resets them (one instance only, as on Render free).

## 11. Updating and rolling back

- Pushing to `main` redeploys the API (`autoDeployTrigger: commit`) and rebuilds both sites.
- Render: **Events** → pick an earlier deploy → **Rollback**. Pages: **Deployments** → an earlier one → **Rollback to this deployment**.
- To stop serving the site, suspend the Render service and the Pages projects; nothing in Atlas or R2 is deleted by that.
