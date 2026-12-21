# How to test Tessera, step by step

Follow this top to bottom the first time (about 45 minutes). Every step says exactly what to click and what you should see. Tick the box when it matches.

---

## 0. Before you start

### Is the app running?

The app runs from a terminal window, which shows lines starting with `[api]`, `[attendee]` and `[organizer]`. The first time, follow **Run it** in [README.md](../README.md) to install it and connect it to the database.

To start it, or if a page says *"This site can't be reached"*:

1. Open PowerShell in the project folder (in File Explorer: open the folder, click the address bar, type `powershell`, press Enter).
2. Type `npm run dev` and press Enter.
3. Wait until you see `Tessera API on http://localhost:4000 (MongoDB database: tickets-system-dev)`. Leave this window open while testing; closing it stops the app.

To stop the app later, click that window and press **Ctrl + C**.

### The two apps have different addresses and different accounts

| App | Address to open | Who signs in here |
|---|---|---|
| **Attendee app** (dark) | http://localhost:5173 | Attendee accounts only |
| **Organizer app** (light) | http://localhost:5174/organizer/ | Organizer accounts only |

> ⚠️ An attendee email typed into the organizer app (or the other way round) always says **"Incorrect email or password"**, even if the password is right. If sign-in fails, first check you're in the right app.

### Demo accounts

All demo accounts use the password **`tessera-demo`**. You don't need to type them: each sign-in page has a **Demo accounts** box with buttons that fill them in.

| Account | Email | App | What it already has |
|---|---|---|---|
| Laila Hassan | `attendee@tessera.test` | Attendee | 2 tickets for *Nile Sunset Sessions* (in 6 days), 1 for *Cairo Frontend Summit*, a past event she attended (*Jazz at the Citadel*), a booking she cancelled (*Stand-up Night*), and a booking for an event the organizer cancelled (*Open-Air Cinema*) |
| Omar Farouk | `omar@tessera.test` | Attendee | A second attendee, for "two people at once" tests |
| Nile Nights Collective | `organizer@tessera.test` | Organizer | Owns most events, including *Nile Sunset Sessions* and *Jazz at the Citadel* |
| Cairo Tech Hub | `techhub@tessera.test` | Organizer | Owns *Cairo Frontend Summit*, *Product Design Workshop* and the *10K run* |

### Starting fresh

There is no reset button, on purpose: the app uses a shared MongoDB development database (`tickets-system-dev`), and nothing is allowed to wipe it. The database starts empty. To get the demo accounts above, run `npm run seed:dev` once in a second PowerShell window; it only adds demo records that are missing, so running it again changes nothing. If data gets in the way of a test, create a new event or a new attendee account instead.

### How to see the phone layout on your laptop

In Chrome or Edge: press **F12**, then **Ctrl + Shift + M**, and pick a phone (e.g. *iPhone 12 Pro*) from the bar at the top. Press F12 again to go back. Test both sizes.

### Use two browser windows

- **Window 1:** attendee app (http://localhost:5173)
- **Window 2:** organizer app (http://localhost:5174/organizer/)

Both can stay signed in at the same time. For a **second attendee** at the same time (Omar), use an **Incognito / InPrivate window** (Ctrl + Shift + N in Chrome, Ctrl + Shift + P in Edge), because two attendees in normal windows of the same browser would share one sign-in.

---

## 1. Sign in as an attendee

- [ ] Open **http://localhost:5173**. You see the dark *Discover* page: "Live in Cairo, one tap from the door."
- [ ] Click **Sign in** (top right). You see "Welcome back".
- [ ] In the **Demo accounts** box under the form, click **Laila (attendee)**. Email and password fill in.
- [ ] Click the purple **Sign in** button. You're back on Discover. Top right shows a round **LH** badge, and a purple banner says **"Your next ticket — Nile Sunset Sessions"**.

Also try:

- [ ] **Wrong password:** sign out (see below), type `attendee@tessera.test` and any wrong password, then press Sign in. You get "Incorrect email or password".
- [ ] **Create your own account:** on the sign-in page click **Create an account**. Enter any name, a made-up email (e.g. `me1@example.com`) and a password of 8+ characters, then press **Create account**. You land on Discover, signed in.
  - Try a 5-character password: you get "Password must be at least 8 characters".
  - Try the same email twice: you get "An account with this email already exists".
- [ ] **Sign out:** click the **LH** badge (or the **Account** tab at the bottom on phone size), then **Sign out**.

Sign back in as **Laila** before continuing.

---

## 2. Attendee tests (signed in as Laila, attendee app)

### 2.1 Browse and search
- [ ] Scroll Discover: event cards with photo, date badge, time, venue and "From EGP …".
- [ ] Click the search box and type **oud**. Only *Oud & Strings Under the Stars* shows and the heading says "1 event found".
- [ ] Change it to **jazz**: "0 events found". That's correct: *Jazz at the Citadel* already happened, and Discover only lists upcoming events.
- [ ] Clear the search with the **✕**, then type **zamalek**. Events at Zamalek venues appear, because venues are searched too.
- [ ] Clear it.

### 2.2 Filters
- [ ] Click **Music**. Only music events show; the chip turns white.
- [ ] Click **Next 7 days**. The list narrows further.
- [ ] Click **Pick a date** and choose a date with no events. You see "No events match" and a **Clear filters** button. Click it to see everything again.
- [ ] Click **Community**. *Community Book Swap* says **"Free entry"**.

### 2.3 Event details
- [ ] Open **Nile Sunset Sessions**. Check you see: the photo, title, full date and start time, venue with an **Open in Maps** link, a green **"You're going · 2 tickets"** box, the **Tickets** box (General Admission EGP 350, VIP Deck EGP 900), "About this event", "Organized by Nile Nights Collective", and **Ratings & comments**.
- [ ] Go back and open **Rooftop Electronic Night**. **Early Bird** says **Sold out** with no + button; General Admission can still be added.

### 2.4 Book tickets (simulated checkout)
- [ ] Open **Oud & Strings Under the Stars**.
- [ ] Press **+** twice next to *General* and once next to *Front Row*. The bar at the bottom (or the panel on the right on a laptop) shows "3 tickets" and the total.
- [ ] Press **Continue**. The *Checkout* page lists each line and the total, shows "Tickets will be issued to Laila Hassan", and explains the **Simulated payment**.
- [ ] Press **Pay EGP …**. You see a green check, **"You're going!"**, a booking reference like `BK-XXXXXX` and 3 tickets, each with its own `TS-XXXX-XXXX` reference.
- [ ] Press the **+** button more than 10 times on one event: it stops at 10 tickets per order.

### 2.5 Your digital ticket (QR)
- [ ] On the confirmation page press **View tickets** (or go to **Tickets** → **Show 3 tickets**).
- [ ] Check the ticket: event photo, title, a **big QR code on white**, "Valid · show this code at the entrance", the ticket reference under the QR, and attendee name, ticket type, date, time, venue and booking reference at the bottom.
- [ ] Use the **‹ ›** arrows at the top: "Ticket 1 of 3" → "Ticket 2 of 3". Each ticket has a **different QR code**.
- [ ] A **Front Row / VIP** ticket has a gold crown badge and gold top edge.
- [ ] Press **Save QR**. A PNG file downloads.
- [ ] Press **Print**. The print preview shows just the ticket on white. Cancel it.
- [ ] Switch to phone size (F12, then Ctrl + Shift + M). The QR stays large and nothing is cut off.

### 2.6 My tickets
- [ ] Click **Tickets** (phone: bottom bar; laptop: **My tickets** at the top).
- [ ] **Upcoming** shows *Nile Sunset Sessions*, *Oud & Strings* and *Cairo Frontend Summit*, each with **Show ticket(s)** and **Details**.
- [ ] **Past & cancelled** shows *Jazz at the Citadel*, *Stand-up Night* ("Cancelled by you") and *Open-Air Cinema* ("Event cancelled").

### 2.7 Cancel a booking
- [ ] In **Upcoming**, press **Details** on the *Oud & Strings* booking you just made.
- [ ] Scroll to **Can't make it?**, press **Cancel booking**, read the warning, then press **Yes, cancel booking**.
- [ ] The booking shows **Cancelled by you** and every ticket says **Cancelled**. Opening one shows "No QR code: this ticket can't be used for entry".
- [ ] Open the *Oud & Strings* event page again. The available numbers went back up.

### 2.8 An event the organizer cancelled
- [ ] **Tickets** → **Past & cancelled** → *Open-Air Cinema* → **Details**. A red box says "The organizer cancelled this event", with the organizer's reason.

### 2.9 Rate and comment
- [ ] Open the **Nile Sunset Sessions** event page and scroll to **Ratings & comments**. It says you can rate after your ticket has been scanned, so there are no stars to click yet. That's correct: you haven't attended.
- [ ] Open **Jazz at the Citadel** (Tickets → Past & cancelled → open the event via **Details** → click the event card). Laila attended this one, so you see **"How was it?"** with 5 stars.
- [ ] Click **4 stars**. A toast says "Thanks for rating this event", and the average and number of ratings change.
- [ ] Write a comment in **Add a comment** and press **Post comment**. It appears at the top of the list with **You** and **Attended** badges.
- [ ] Try posting the exact same comment again immediately: "You just posted this comment".

### 2.10 AI summary
- [ ] On *Jazz at the Citadel*, find **"What attendees are saying"** (marked **AI-generated**). Under it, a line says that the event title and comment text are sent to Google's Gemini.
- [ ] Press **Summarize comments**.
- [ ] **Without an API key** (the default): you see **"AI summaries aren't switched on for this site"**. That's the honest, correct result.
- [ ] **With a key** (optional; uses a little free-tier quota): see section 8.

### 2.11 Report an organizer
- [ ] Open **Nile Sunset Sessions**. In the *Organized by* box press **Report organizer**.
- [ ] **Submit report** stays greyed out until you pick a reason. Pick **"Event was misrepresented"** and press **Submit report**.
- [ ] The box now says **"You reported this organizer"**, so you can't report twice.
- [ ] Open an event Laila has **not** booked (e.g. *Hamlet*). There's no **Report organizer** button: only people who booked can report.

### 2.12 Profile
- [ ] **Account** → change the **Name** → **Save changes** → "Profile saved". The new name shows on your tickets. Change it back afterwards.

### 2.13 Privacy
- [ ] Open one of Laila's tickets and look at the address bar (e.g. `localhost:5173/tickets/2`). Change the number to `10` and press Enter. You see **"Ticket not found"**, unless you picked one of Laila's own tickets: other people's tickets look as if they don't exist.
- [ ] Sign out, then type `localhost:5173/tickets` in the address bar. You're sent to the sign-in page.

---

## 3. Sign in as an organizer

- [ ] In **Window 2**, open **http://localhost:5174/organizer/**. You see the light "Organizer sign in" page.
- [ ] In **Demo accounts**, click **Nile Nights Collective**, then **Sign in**.
- [ ] You see **"Good morning/afternoon/evening, Nile Nights Collective"** with four figures: Tickets sold, Revenue (simulated), Checked in, Remaining inventory.

Menu: on a laptop it's on the left (**New event, Overview, Events, Check-in, Account**); on phone size it's a bar at the bottom, with **New event** at the top.

---

## 4. Organizer tests (Nile Nights Collective)

### 4.1 Dashboard
- [ ] **Upcoming events** shows each event with a sold-of-capacity bar and a **Check-in** button.
- [ ] **Recent bookings** includes the *Oud & Strings* booking Laila made in 2.4, shown as "Cancelled by attendee" if you did 2.7.

### 4.2 Events list
- [ ] Click **Events**. Tabs **Upcoming / Past / Cancelled** with counts. *Jazz at the Citadel* is under **Past**, *Open-Air Cinema* under **Cancelled**.
- [ ] Type **sunset** in "Filter by title or venue". Only that event remains.

### 4.3 Create an event
You need any **JPG or PNG under 3 MB** on your computer (download any photo).

- [ ] Click **New event**, then press **Publish event** without filling anything in. Every field shows a red message ("Give the event a title…", "Upload an image…", etc.) and the page jumps to the first one.
- [ ] Fill in:
  - Title: `Test Night`
  - Description: at least 20 characters
  - Category: Music
  - Date: next week
  - Start time: 20:00
  - Venue: `Test Venue, Cairo`
- [ ] Click **Upload an image** and choose your photo. A preview appears.
- [ ] Under **Ticket types**, the first row is *General Admission*: price **100**, quantity **5**. Click **+ VIP**, then set price **300**, quantity **2**. "Total capacity: 7 tickets".
- [ ] Press **Publish event**. "Event published" appears and you're on the event's page with 0 sold of 7.

### 4.4 Check attendees can see it
- [ ] In **Window 1** (attendee), search **Test Night**. Your event appears with your photo. Book **1 VIP** as Laila.
- [ ] Back in Window 2, refresh the event page: **1 / 7** sold and 1 active booking.

### 4.5 Edit the event
- [ ] On *Test Night* press **Edit**.
- [ ] Change VIP quantity to **0** and press **Save changes**. It's refused ("At least 1"). Change it to **3** and save. Inventory shows VIP 3.
- [ ] Open **Edit** again: the **Remove** (bin) button on VIP is greyed out because it has bookings.

### 4.6 Bookings and attendee list
- [ ] Open **Events** → *Nile Sunset Sessions*. Check the four figures, the **Ticket inventory** per type, and the **Attendees** list.
- [ ] Type `laila` in the attendee search box: only Laila's tickets remain. Clear it.
- [ ] Set the status filter to **Not checked in**, then **Checked in**. The list changes.
- [ ] Click the **Bookings** tab: one row per booking, with tickets, checked-in count, total and status.
- [ ] Switch to phone size: the attendee table turns into cards, with no sideways scrolling.

### 4.7 Check someone in from the list (no QR)
- [ ] On *Nile Sunset Sessions* → Attendees, press **Check in** on one of **Mariam's** tickets, then confirm **Check in**.
- [ ] A toast says "Mariam Youssef checked in". That ticket shows **Checked in** with the time, and the *Checked in* figure goes up by 1.

### 4.8 Report an attendee
- [ ] Press **Report** on one of **Karim's** tickets, choose **"Disruptive or inappropriate behaviour"**, then **Submit report**.
- [ ] All of Karim's rows show **"1 report"**, and the button says **Reported** (greyed out).

### 4.9 Cancel an event
- [ ] Open *Test Night* (from 4.3), scroll to the bottom and press **Cancel this event…**.
- [ ] The dialog says exactly what happens ("1 active booking and 1 unused ticket will be cancelled…"). **Cancel event** stays greyed out until you write a message to attendees.
- [ ] Write a message and press **Cancel event**. The page shows a red "This event was cancelled" box, and the Check-in and Edit buttons disappear.
- [ ] In Window 1 (Laila) → **Tickets** → **Past & cancelled** → *Test Night*: "The organizer cancelled this event" with your message.

### 4.10 One organizer can't touch another's events
- [ ] Sign out (laptop: the arrow icon next to your name, bottom left; phone: **Account** → **Sign out**). Sign in with the demo button **Cairo Tech Hub**.
- [ ] **Events** shows only Tech Hub's events (Summit, Workshop, 10K), none of Nile Nights'.
- [ ] Type `localhost:5174/organizer/events/1` in the address bar: **"Event not found"**.
- [ ] Sign back in as **Nile Nights Collective**.

---

## 5. QR check-in with a real camera (most important)

Scan the attendee's ticket with your **laptop webcam**. Use **Chrome or Edge**.

### 5.1 Get the ticket onto your phone
Easiest way, no network setup:

1. In Window 1 (Laila): **Tickets** → *Nile Sunset Sessions* → **Show 2 tickets**.
2. Press **Save QR**, then send the downloaded PNG to your phone (WhatsApp/Telegram to yourself, or email).
3. Open the image on your phone and turn the **screen brightness up**.

Quick alternative: take a sharp photo of the QR on your laptop screen with your phone.

### 5.2 Scan it
- [ ] Window 2 (organizer, Nile Nights): click **Check-in** in the menu, then **Open scanner** on *Nile Sunset Sessions*.
- [ ] Press **Start camera** and click **Allow** when the browser asks.
- [ ] Hold the phone 10–20 cm from the webcam with the QR facing it, and keep it still.

| Check | What you should see |
|---|---|
| ☐ First scan | Big **green "Checked in"** card with **Laila Hassan**, ticket type, time and reference. "Checked in" at the top goes up by 1 |
| ☐ Laila's ticket in Window 1 | Leave her ticket page open: within about 8 seconds it changes to **"Checked in at …"** with a stamp over the QR |
| ☐ Same QR again (hold it there ~5 s) | **Orange "Already checked in"** showing the first check-in time. The count does **not** go up |
| ☐ "This session" list | Each scan listed with a green, orange or red icon |
| ☐ Manual entry | Type the reference printed under a *different* valid ticket (e.g. Laila's 2nd ticket) in **Manual entry** and press **Check in**: green result |
| ☐ Made-up reference | Type `TS-0000-0000`, then Check in: **red "Not a valid ticket"**, with no name shown |
| ☐ Wrong event | Open Laila's *Jazz at the Citadel* ticket (Tickets → Past & cancelled) and scan or type its reference at the *Nile Sunset* scanner: **"This ticket is for 'Jazz at the Citadel'"** |
| ☐ Cancelled ticket | Type the reference of one of the cancelled *Oud & Strings* tickets from 2.7 at the **Oud & Strings** scanner: **red "Ticket cancelled"** |
| ☐ Another organizer's ticket | Laila's *Cairo Frontend Summit* ticket at a Nile Nights scanner: **"Not a valid ticket"** (it doesn't reveal another organizer's guests) |
| ☐ Camera blocked | Click the camera icon in the address bar, choose **Block**, reload, then press Start camera: **"Camera access was blocked…"**. Manual entry still works. Set it back to Allow |

### 5.3 Two door staff scanning the same ticket at once
- [ ] Open the *Nile Sunset* check-in page in **two** organizer windows side by side.
- [ ] Type the **same valid reference** (one not checked in yet, e.g. one of Omar's from the attendee list) in both Manual entry boxes.
- [ ] Press **Check in** in one window and immediately in the other. Exactly **one** says "Checked in"; the other says **"Already checked in"**.

### 5.4 (Optional) The ticket in your phone's own browser
This tests the real attendee experience on a phone, including the live "Checked in" update.

1. Stop `npm run dev` (Ctrl + C in its window), then run `npm run build`, then `npm start`.
2. Run `ipconfig` and note your laptop's **IPv4 Address** (e.g. `192.168.1.20`).
3. Phone on the **same Wi-Fi**: open `http://192.168.1.20:4000/`, sign in as Laila (type the email and password; the demo buttons only exist in `npm run dev`), and open a ticket.
4. Laptop: Chrome at `http://localhost:4000/organizer/`, sign in, open the scanner and scan the phone.

If the phone can't load the page:
- When Windows asks, allow **Node.js** on **private networks**.
- University Wi-Fi often blocks phones from reaching laptops. Connect the laptop to your **phone's hotspot** instead.

Your phone can't be the **scanner** this way: phones only allow the camera on `https://` addresses. That needs the app hosted online.

### 5.5 Offline ticket (phone)
- [ ] In 5.4's setup, open both of Laila's tickets once, then turn on **airplane mode** and tap **‹ ›**. The QR still shows, with a **"You're offline"** banner. (Reloading the page while offline won't work; the app isn't stored for offline use.)

---

## 6. The last tickets: two buyers at once

*Intro to Product Design Workshop* (Cairo Tech Hub) has **3 seats left**.

- [ ] Window 1: Laila. An **Incognito** window: sign in as **Omar (attendee)**.
- [ ] In **both**: open the Workshop, add **3** seats, press **Continue** to reach Checkout.
- [ ] Press **Pay** in one window and immediately in the other.
- [ ] One gets **"You're going!"**; the other gets **"Those tickets just sold out"** and isn't charged.
- [ ] Organizer (Cairo Tech Hub) → Workshop: **25 / 25** sold, 0 remaining. Never more.

Humans can't click at exactly the same millisecond. The automated tests in section 7 fire 40 buyers at truly the same moment to prove it.

---

## 7. Automated tests (2 minutes)

Open a **new** PowerShell window in the project folder (you can leave the app running) and type `npm test`. The tests use their own temporary database on your computer, never Atlas. The first run downloads it (about 640 MB).

- [ ] The end shows **`tests 61`, `pass 61`, `fail 0`**.

Show your professor these test names:
- "40 simultaneous HTTP requests for the last 5 tickets sell exactly 5"
- "6 threads with separate database connections cannot oversell 25 seats"
- "20 simultaneous scans of one QR produce exactly one successful check-in"
- "cancelling restores inventory exactly once"
- "a comment cannot break out of its place in the prompt"

---

## 8. (Optional) Real AI summary

This needs a Gemini API key from Google AI Studio (https://aistudio.google.com/apikey). On the free tier it costs nothing but uses a little of the daily request limit.

1. Open the existing file `server/.env` (don't copy `.env.example` over it: your database login is in there) and put your key after `GEMINI_API_KEY=`.
2. In a PowerShell window in the project folder, type `npm run test:live-ai`. It makes **one** real call with made-up comments.
   - [ ] It ends with **PASS**. "BLOCKED" means the key is missing; "FAIL" says why.
3. Restart the app (Ctrl + C, then `npm run dev`). The `[api]` line should say **"AI summaries: enabled"**.
4. Attendee app → *Jazz at the Citadel* → **Summarize comments**.

- [ ] Within a few seconds: a short overview, a sentiment label (e.g. "Mixed opinions"), **Liked** and **Criticised** lists, and the note "Generated by AI from N comments".
- [ ] Reload the page. The same summary is there at once: it was stored, and no new call was made.
- [ ] Post a new comment. The summary disappears and the button is back; pressing it makes a fresh summary.
- [ ] One person can start 10 new summaries an hour. After that you're asked to wait.

With more than 200 comments, only the newest 200 are read, and the note says so.

---

## 9. Phone layout checklist

At phone size (F12, then Ctrl + Shift + M), and on a real phone if you can:

- [ ] No page scrolls sideways
- [ ] Bottom tab bar works in both apps
- [ ] Buttons are easy to tap; text is readable without zooming
- [ ] Dialogs (cancel, report) slide up from the bottom and fit on screen
- [ ] The ticket's QR is large and the reference is fully visible
- [ ] The organizer attendee list shows cards, not a squashed table

---

## If something goes wrong

| Problem | Fix |
|---|---|
| "This site can't be reached" | The app isn't running. Run `npm run dev` (section 0) |
| "Port 5173 is already in use" | Another copy is still running. Close the other terminal running it, or end the extra **Node.js** processes in Task Manager, then run `npm run dev` again |
| "Incorrect email or password" | Wrong app for that account (section 0), or a typo. Use the **Demo accounts** buttons |
| No Demo accounts box | You're on the `npm start` version (port 4000). Type the email and password from section 0 |
| Camera won't start | Use Chrome or Edge at a `localhost` address, click **Allow**, and close other apps using the webcam (Zoom, Teams) |
| QR won't scan | Turn the phone's brightness up, hold it still 10–20 cm away, avoid glare. Or type the reference under the QR |
| Data looks messy | Create a fresh event or account to test with. Data is never reset (see "Starting fresh" in section 0) |
