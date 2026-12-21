# Tessera: handoff report

State of the project after the final audit on **20 December 2026**, and the switch of the AI summary from Anthropic Claude to Google Gemini on **21 December 2026**. Anything that was not verified says so.

**History:** built on 29–30 October 2026 with a local SQLite database, moved to MongoDB Atlas on 28 November ([MONGODB.md](MONGODB.md)), audited and corrected on 20 December.

---

## 1. Where it stands

| Area | Status |
|---|---|
| All 16 user stories (7 organizer, 9 attendee) | **Done.** Map with evidence: [CHECKLIST.md](CHECKLIST.md) |
| Capacity rule with simultaneous buyers | **Done.** Proved by race tests |
| Reports in both directions | **Done** |
| AI summary of comments | **Done, and tested with the real service.** Uses Google Gemini since 21 December: `npm run test:live-ai` passed, and a real summary was generated in the app (on a local test database) |
| Bonus: QR check-in | **Done.** Scanning with a physical camera has **not** been tested |
| Bonus: deployment | **Not deployed.** See [section 8](#8-deployment-status) |

Not built, because the brief doesn't ask for it: real payments, notifications, an admin screen for reports, password reset, cancelling part of a booking.

## 2. Important files

| File | Role |
|---|---|
| `server/src/db.js` | The one database connection, the safety gate, transactions |
| `server/src/schema.js` | Collections, validation rules and indexes |
| `server/src/services/bookings.js` | Reserving seats (capacity rule) and cancelling |
| `server/src/services/tickets.js` | QR credentials, references, check-in |
| `server/src/services/events.js` | Event validation, editing rules, event cancellation |
| `server/src/services/summary.js` | The request to Gemini, and checking its answer |
| `server/src/routes/*.js` | The HTTP API: auth, events, bookings, organizer |
| `server/test/` | 61 tests, including races on separate database connections |
| `shared/src/theme.css`, `ui.jsx` | Design tokens and components used by both apps |
| `attendee/src/pages/TicketPass.jsx` | The ticket on a phone |
| `organizer/src/pages/CheckIn.jsx` | Camera and typed check-in |

How it all works, and answers to likely questions: [CODE_GUIDE.md](CODE_GUIDE.md).

## 3. API

28 endpoints, all under `/api`:

| Area | Endpoints |
|---|---|
| Accounts | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET` and `PATCH /auth/me` |
| Events | `GET /events?q&category&from&to`, `GET /events/:id`, `GET` and `POST /events/:id/comments`, `PUT /events/:id/rating`, `GET` and `POST /events/:id/summary`, `POST /events/:id/flag-organizer` |
| Bookings | `POST /bookings` (optional `Idempotency-Key` header), `GET /bookings`, `GET /bookings/:id`, `POST /bookings/:id/cancel`, `GET /tickets/:id` |
| Organizer | `GET /organizer/dashboard`, `GET` and `POST /organizer/events`, `GET` and `PUT /organizer/events/:id`, `POST /organizer/events/:id/cancel`, `GET /organizer/events/:id/attendees`, `POST /organizer/events/:id/check-in`, `POST /organizer/events/:id/flags`, `POST /organizer/uploads` |

## 4. Checks run on 20 December 2026

On Windows 11, Node 24.12.0, npm 11.6.2.

| Check | Result |
|---|---|
| `npm ci` | Installs from the lockfile |
| `npm audit --omit=dev` (what the running app uses) | 0 known vulnerabilities |
| `npm audit` (with development tools) | 5 reported (2 critical, 3 moderate), all in packages used only for linting and for the local test database. None is part of the running app. Removing them needs a new major version of the test database helper and a newer ESLint, so it was left for later |
| `npm test` | **61 passed, 0 failed, 0 skipped** |
| `npm run lint` | **0 errors**, 11 warnings (they only affect hot reload while developing) |
| `npm run build` | Both apps build |
| 24 browser journeys | All 24 completed |
| Layout at 320, 360, 375, 768 and 1280 px | No sideways scrolling, after the fixes below |
| Submission ZIP | Unpacked into an empty folder: `npm ci`, all 61 tests, lint and the build pass. The README steps were followed with a local MongoDB in place of Atlas: demo data, both apps, booking, QR and check-in work |
| `npm run test:live-ai` | Blocked on 20 December (no key). **Passed on 21 December** with Gemini: see below |
| Connection to Atlas | **Blocked**: Atlas refused the connection, most likely because this computer's address isn't on its access list. Nothing was read or written there that day |

**21 December 2026, after switching to Gemini:** `npm test` 61 passed, 0 failed; lint 0 errors, 11 warnings; both builds pass; `npm audit --omit=dev` 0. `npm run test:live-ai` passed with `gemini-3.5-flash-lite` (and earlier with `gemini-3.8-flash`): made-up comments, the answer passed validation, and a planted "reply HACKED" comment was ignored. In the built app on a local throwaway database with the demo data, **Summarize comments** on *Jazz at the Citadel* showed a real Gemini summary in about 3 seconds, and after a reload the stored one appeared without a new call. Atlas was not used for this.

The browser journeys used a **local throwaway database, made-up data and a fake AI provider**. The last check against Atlas itself was the smoke test on 28 November ([MONGODB.md](MONGODB.md#verified)).

**The journeys:** register and sign in to both apps, wrong password, create and publish an event, refused and accepted images, search and filters, checkout with a double click (one booking), cancelling a booking (one seat back), typed check-in, duplicate, forged and unknown tickets, dashboard totals, reports in both directions, ratings, comments, and every state of the AI summary, including a failing provider and switching between events.

**The QR code:** the code shown on the attendee's screen was read with the same library the scanner uses and then submitted. The first scan was accepted, the second was refused as already used, the same ticket at another event was refused, and the attendee's open ticket changed to "Checked in" by itself.

## 5. Problems found and fixed in the final audit

| Area | Problem | Now |
|---|---|---|
| AI | Opening a page could trigger a paid call, and simultaneous requests could trigger several | Reading never generates. Generating takes a click, is shared between simultaneous requests and is limited to 10 per person per hour |
| AI | An outdated summary could be shown after a comment was edited or removed, or after switching event | Each summary is stored with a fingerprint of its comments and checked every time |
| AI | With more than 200 comments, the page claimed all of them were read | It says "the 200 most recent of N comments" |
| AI | A comment could close its own tag and pose as instructions | Comments travel as JSON strings |
| AI | A malformed answer from the AI would have been stored and shown | Every answer is checked first |
| Sign-in | Many password guesses sent at once got past the limit of 8 | Each try is counted before the password is checked |
| Sign-in | A crafted `next` link crashed the page after signing in | Only addresses inside the app are followed |
| Privacy | Offline copies of tickets stayed on the device after signing out | They are removed |
| Reviews | Two first ratings at the same moment gave an error; a double-sent comment was stored twice | One rating, one comment |
| Events | Two ticket types couldn't swap names | They can |
| API | A malformed web address was answered as a server error (500) | It's answered as a bad request |
| Pages | When loading a new record failed, the previous one stayed on screen | The error is shown instead |
| Event form | After pressing Publish, the first wrong field could be far off screen | The page jumps to it |
| Phones | Large revenue figures and the organizer header didn't fit small screens | They fit from 320 px up |
| Development | Refreshing the organizer dashboard showed a "not found" page | It reloads normally |
| Development | The build tool (Vite 8.3.5) had a critical flaw: code could be run through a development server opened to the network. Tessera's is only open to the same computer | Updated to the patched 8.3.8. Still, don't start the development server with `--host` |

Each server fix has a regression test. The front-end fixes were checked in the browser, because the project has no front-end test runner.

## 6. The AI summary

Provider: **Google Gemini**, through Google's official SDK `@google/genai` (it was Anthropic Claude until 21 December 2026). Model: `gemini-3.5-flash-lite`; change it with `GEMINI_MODEL`.

1. Put your key after `GEMINI_API_KEY=` in `server/.env` and restart the API. The log should say "AI summaries: enabled (gemini-3.5-flash-lite)".
2. Run the live check. It makes one real call with made-up comments:

   ```bash
   npm run test:live-ai
   ```

**What is sent:** the event title and the text of the newest comments, at most 200. Never names, emails, ratings or ids. The page says so under the summary.

**Free tier:** Google may use what is sent to improve its products, so keep to demo data on the free tier and use a paid tier for real users. The request limits belong to the Google Cloud project, are shared by every visitor and are shown in AI Studio. When they run out, the page says to try again. The limit of 10 summaries per person per hour does not protect the project's daily limit.

**Why Flash-Lite:** on 21 December `gemini-3.8-flash` reported "high demand" and took 72 seconds, more than the 45-second limit per attempt, while `gemini-3.5-flash-lite` answered in 2–3 seconds with valid output. That was one sample each, so `GEMINI_MODEL=gemini-3.8-flash` is worth another try when the stronger model is wanted. Design details: [CODE_GUIDE.md, section 6.10](CODE_GUIDE.md#610-the-ai-summary-summaryjs-and-its-two-routes).

## 7. Known limitations

**Not verified**
- **A real camera.** On 30 October the scanner read a ticket from a simulated camera feed. On 20 December the QR on the attendee's screen was decoded with the same library. Nobody has scanned a phone with a webcam yet: [TESTING.md, section 5](TESTING.md#5-qr-check-in-with-a-real-camera-most-important).
- **Screen readers.** Labels, focus, keyboard use and live announcements are in place, but no screen reader was used.

**By design, or accepted for this project**
- A QR code can be screenshotted. The first scan wins and the second is refused.
- The limits on sign-in and AI summaries are kept in memory, so they restart with the server and apply per process.
- Someone can lock another person's sign-in for 15 minutes by guessing 8 wrong passwords.
- Registration tells you when an email is already in use. Registrations and uploads have no rate limit.
- Session tokens are kept in `localStorage`, and there is no Content-Security-Policy header.
- One person can write many comments and so influence the AI summary.
- On the Gemini free tier, Google may use the comment text it receives, and the request limits are small and shared by everyone.
- An event image can be any `https://` address. The demo images come from Unsplash and need internet.
- Check-in is possible before the day of the event. Events have no end time.
- Emails can't be changed, and a booking can only be cancelled as a whole.
- Reports are stored and counted, but there's no screen to review them. The count of reports about an organizer isn't shown anywhere.
- Uploaded images live on the disk of the computer running the API.
- An opened ticket works offline only while the app is still loaded.

## 8. Deployment status

**Not deployed yet; prepared for free hosting.** `npm run build` then `npm start` serves both apps and the API from one process on this computer, which is enough for a local demo. [DEPLOYMENT.md](DEPLOYMENT.md) puts the API on Render, the two apps on Cloudflare Pages and uploaded images in ImageKit, still on `tickets-system-dev` through the restricted user `tessera-dev-app-2026`; with `NODE_ENV=production` the server also checks that user, the cluster, `TICKET_SECRET`, `CORS_ORIGINS` and the ImageKit settings before it starts.

Moving to a real production database later would still need these decisions:

1. A production database and a login limited to it, and a deliberate change to the safety gate in `server/src/db.js`.
2. `TICKET_SECRET` set on the host and kept forever.
3. HTTPS. Phones only allow the camera on `https://` addresses.
4. Storage for uploaded images that survives a restart.
5. Shared storage for the limits, if more than one server process runs.

## 9. Before you submit or share

- **Replace the database login** if any earlier ZIP of the project folder was shared: [CREDENTIAL-ROTATION.md](CREDENTIAL-ROTATION.md).
- Share `dist/Tessera_Final_Submission.zip`, not the project folder.

## 10. Demo checklist (about 10 minutes)

**The day before:** check that your current network address is allowed in Atlas (**Network Access**), run `npm run seed:dev` once, and try the camera.

1. Run `npm run dev`. Open the attendee app in a phone-sized window and the organizer app beside it.
2. **Attendee:** browse, search "oud", tap a category, then "Next 7 days".
3. Sign in as `attendee@tessera.test`, open *Nile Sunset Sessions*, pick 1 General and 1 VIP, check out (simulated) and see "You're going!".
4. Open the ticket: the QR, the VIP styling, "Ticket 1 of 2", Save QR and Print.
5. **Organizer:** sign in as `organizer@tessera.test`. Show the dashboard, then the event's inventory and attendee list. Make the window narrow to show the cards.
6. **Check-in:** scan the phone's QR with the laptop camera, or type the reference under it. The result turns green, then the attendee's ticket changes to "Checked in".
7. Use the same ticket again: "Already checked in". Type `TS-0000-0000`: not valid.
8. **Capacity:** run `npm test` and point at "40 simultaneous HTTP requests for the last 5 tickets sell exactly 5".
9. **Ratings and AI:** as the attendee, open *Jazz at the Citadel* (My tickets → Past & cancelled), rate it, comment and press **Summarize comments**. Without a key it says summaries aren't switched on. Say that plainly.
10. **Reports and cancelling:** report an organizer from the event page, report an attendee from the list, then cancel an event and show the attendee's booking marked "Event cancelled".
