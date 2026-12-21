# Replacing the database login and other secrets

Do this whenever a copy of the project that contained `server/.env` or `server/data/` may have left your computer: a ZIP, a USB stick, a cloud folder, a chat. Deleting the copy is not enough. The password has to stop working.

Nothing here is automatic. The project owner does these steps by hand in Atlas.

| Secret | Where it lives | What someone could do with it | Replace it? |
|---|---|---|---|
| Atlas user and password (inside `MONGODB_URI`) | `server/.env` | Read and change every database that user can reach | **Yes, always** |
| Ticket secret | `server/data/.ticket-secret`, or `TICKET_SECRET` in `server/.env` | Together with a copy of the database, make working QR codes | Only with a plan: see [part 3](#3-the-ticket-secret-decide-first) |
| `GEMINI_API_KEY` | `server/.env` | Use up your Gemini quota, or spend credit if billing is on | Yes, if it was in the copy |

## 1. Replace the Atlas login

Make the new user first and remove the old one last, so nobody is locked out in between.

1. Sign in to Atlas and open the project with the `tickets-system` cluster.
2. Open **Database Access** → **Add New Database User**.
   - Authentication: **Password**. Use a new user name and let Atlas generate the password.
   - Privileges: choose **Specific Privileges**, role **`readWrite`**, database **`tickets-system-dev`**, collection empty. Add nothing else: no "Atlas admin", no "read and write to any database".
   - That role is enough. The app creates its own collections and indexes in that one database.
3. Give each developer the new connection string **privately**, for example through a password manager. Not in a group chat, an issue, a commit or a screenshot. Better still, create one user per developer, so one person can be removed without affecting the others.
4. Each developer follows [part 2](#2-update-each-developers-computer) and confirms it works.
5. Back in **Database Access**, delete the old user.
6. Check that the old login is dead: start the app once with the old connection string. It must stop with a message that it could not connect. Then put the new one back.
7. Open **Network Access**. Keep only the addresses your team uses now. Remove `0.0.0.0/0` if it is there, because it lets any computer try to log in.

> If the old user could reach the team's shared database as well, tell the other people who use it. They may also depend on that login.

## 2. Update each developer's computer

1. Stop the app (Ctrl + C).
2. Open `server/.env` and replace only the value after `MONGODB_URI=`. Leave `MONGODB_DB=tickets-system-dev` and `NODE_ENV=development` as they are.
   - If the password contains characters such as `@`, `:` or `/`, write them URL-encoded (`@` becomes `%40`).
3. Start it again:

   ```bash
   npm run dev
   ```

4. The log must say `MongoDB database: tickets-system-dev`.
5. If it can't connect, check in this order: your current IP address is listed under **Network Access**; the cluster isn't paused; the user name and password are right.

## 3. The ticket secret: decide first

**Do not change this one casually.** Every QR code is calculated from it. If it changes:

- QR codes saved as pictures or printed **stop working**, for every ticket already sold.
- Tickets opened in the app show a new QR code, but the database still holds the hash of the old one, so **those are refused too**.
- Typed references (`TS-XXXX-XXXX`) keep working, because they don't use the secret.

The secret alone isn't enough to make a ticket. It also takes each ticket's random value from the database. So replacing the database login (part 1) is the urgent step.

If you still want to change it:

1. Choose a moment with no event that day, and get the project owner's approval.
2. Back up the database and the old secret, privately.
3. Set a new `TICKET_SECRET` for everyone who runs the API. They must all use the same value.
4. Recalculate the stored hash (`tokenHash`) of every ticket from its stored random value (`tokenNonce`) and the new secret. **There is no script for this yet.** It should be written and tested on a local copy first.
5. Tell ticket holders to open their ticket in the app again, because saved or printed QR codes no longer work.
6. Until step 4 is done, check people in by typing the reference.

For a class demo on made-up data, the simpler choice is to leave the secret alone, or to accept that old demo tickets need their reference typed.

## 4. The Gemini key

In Google AI Studio (https://aistudio.google.com/apikey), create a new key, put it after `GEMINI_API_KEY=` in `server/.env`, restart the API, then delete the old key. If billing is turned on for the project, set a budget alert in Google Cloud too.

## 5. Keep secrets out of the next copy

- Share `dist/Tessera_Final_Submission.zip`, not a ZIP of the whole project folder. It has no `.env`, no `server/data/` and no `node_modules/`.
- Delete older ZIPs that contain `server/.env`, also from cloud storage and sent messages where you can.
- `.gitignore` covers `.env`, `server/data/`, `.ticket-secret` and database files. It protects Git only. **It does nothing when you zip a folder by hand.**
