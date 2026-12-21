# Implementation checklist

Every requirement in the project brief and user stories: where it is implemented, how it was checked and the result. Status reflects the final audit on **20 December 2026**; the AI summary row was updated on 21 December, after the switch to Google Gemini. What was run, and what could not be, is in [HANDOFF.md](HANDOFF.md).

**How it was checked**

- **API**: an automated test in `server/test/` (61 tests, on a throwaway local MongoDB).
- **UI**: done in a real browser on 20 Dec 2026, against a local database with made-up data.

**Status**

- **PASS**: works, and both checks above that apply were done.
- **PARTIAL**: works, with a stated part not verified or not done.

## Organizer app

| # | User story | Implementation | Verification | Status |
|---|---|---|---|---|
| O1 | Create an account and log in | `POST /api/auth/register`, `POST /api/auth/login` with role `organizer`; `organizer/src/pages/AuthPage.jsx` | API: `auth.test.js`; UI: register, sign in, wrong password | PASS |
| O2 | Create events (title, description, category, date and time, venue, image) | `POST /api/organizer/events`, `POST /api/organizer/uploads`; `EventForm.jsx` | API: every field validated, real images only; UI: create with an uploaded image, empty form marks every field | PASS |
| O3 | Define ticket types (name, price, quantity) | `ticket_types` collection, edited inside the event form | API: validation, inventory, swapping names; UI: two types | PASS |
| O4 | Edit and cancel events | `PUT /api/organizer/events/:id`, `POST /api/organizer/events/:id/cancel` (cancels bookings and unused tickets, releases their seats) | API: ownership, quantity below sold, cancelling while people book; UI: both | PASS |
| O5 | View bookings and the attendee list per event | `GET /api/organizer/events/:id/attendees`; `EventManage.jsx` (table on a laptop, cards on a phone) | API: `organizer.test.js`; UI at 320–1280 px | PASS |
| O6 | Check in attendees (mark tickets used) | `POST /api/organizer/events/:id/check-in` (one conditional update); `CheckIn.jsx` (camera or typed reference) | API: success, duplicate, forged, cancelled, wrong event, other organizer, simultaneous scans; UI: typed reference, and the QR shown on the attendee's screen | PASS, except that scanning with a **real camera** has not been tested |
| O7 | Flag attendees | `POST /api/organizer/events/:id/flags` | API: success, duplicate, not an attendee; UI | PASS |

## Attendee app

| # | User story | Implementation | Verification | Status |
|---|---|---|---|---|
| A1 | Create an account and log in | The same auth API with role `attendee`; `attendee/src/pages/AuthPage.jsx` | API; UI | PASS |
| A2 | View the events page | `GET /api/events`, `GET /api/events/:id`; `Discover.jsx`, `EventDetail.jsx` | API; UI at 320, 360, 768 and 1280 px | PASS |
| A3 | Search for events | `q` parameter (title, description, venue, organizer) | API; UI | PASS |
| A4 | Filter by category and date | `category`, `from`, `to` parameters; chips and date presets | API; UI | PASS |
| A5 | Book tickets | `POST /api/bookings` in a transaction; simulated checkout in `Checkout.jsx` | API: success, sold out, invalid quantities, retries, simultaneous buyers; UI: checkout, double click makes one booking | PASS |
| A6 | View and cancel bookings | `GET /api/bookings`, `POST /api/bookings/:id/cancel` | API: seats returned once, second cancel refused, other people's bookings hidden; UI | PASS |
| A7 | Rate events attended | `PUT /api/events/:id/rating`: only with a checked-in ticket, 1–5 stars, one per attendee (can be changed) | API: not attended, attended, invalid, simultaneous; UI | PASS |
| A8 | Comment on events | `GET` and `POST /api/events/:id/comments` | API; UI | PASS |
| A9 | Flag organizers | `POST /api/events/:id/flag-organizer`: only attendees who booked that event | API; UI | PASS |

## Requirements from the brief

| Requirement | Implementation | Verification | Status |
|---|---|---|---|
| Two separate web apps | `attendee/` and `organizer/`, one shared API | Both build and run, separately or from one process | PASS |
| Simulated checkout, no payment gateway | Checkout confirms the order and collects no card details | UI | PASS |
| Never sell more tickets than exist, even at the same moment | Conditional `$inc` ("add to `sold` only if it still fits `quantity`") inside a MongoDB transaction, plus a validator that refuses `sold > quantity` | API: 40 simultaneous requests for 5 tickets; 6 threads with separate database connections for 25 seats | PASS |
| Flagging in both directions | `flags` collection, one report per reporter, person and event | API; UI | PASS |
| AI summary of comments | `GET /api/events/:id/summary` reads a stored summary; `POST` generates one with Google Gemini. Stored with a fingerprint of the comments, so it is replaced when they change. Says so honestly when there is no key | API: `summary.test.js` (12 tests, fake provider); UI: every state, with a fake provider. Live, 21 Dec 2026: `npm run test:live-ai` passed, and the built app showed a real Gemini summary on a local test database | PASS |
| Bonus: QR check-in | A unique HMAC credential per ticket, stored only as a hash; phone ticket; camera scanner | API; UI: the QR on screen was decoded with the scanner's library and checked in | PASS, except the real camera (see O6) |
| Bonus: deployment | `npm run build` and `npm start` serve everything from one local process | One-process mode builds and runs on this computer | **Not deployed.** The server accepts only the development database on purpose; see [HANDOFF.md](HANDOFF.md#8-deployment-status) |

## Not required, and not built

Real payments, email or SMS notifications, an admin screen for reports, password reset, cancelling part of a booking.
