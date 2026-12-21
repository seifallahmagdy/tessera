# Tessera team documents: how to use them

Tessera already works end to end on MongoDB (28 API endpoints, 61 passing tests). These documents split it between **six feature owners** and an **integration lead**, and teach each person their feature from the real code: every code block is copied from the repository with its file and line numbers, and the links open the exact lines.

## Who reads what

| You are | Read first | Then | Keep open while working |
|---|---|---|---|
| **Integration lead** | [TEAM-DISTRIBUTION-OVERVIEW.md](TEAM-DISTRIBUTION-OVERVIEW.md) | [00-INTEGRATION-LEAD.md](00-INTEGRATION-LEAD.md) | [reference/PLATFORM.md](reference/PLATFORM.md), [reference/DATA-MODEL.md](reference/DATA-MODEL.md) |
| **Person 1**: authentication and accounts | the overview, sections 1–9 | [01-PERSON-1-AUTHENTICATION.md](01-PERSON-1-AUTHENTICATION.md) | PLATFORM.md sections 6–8 |
| **Person 2**: event discovery and details | the overview, sections 1–9 | [02-PERSON-2-EVENT-DISCOVERY.md](02-PERSON-2-EVENT-DISCOVERY.md) | DATA-MODEL.md (`events`, `ticket_types`, `reviews`, `flags`) |
| **Person 3**: organizer event management | the overview, sections 1–9 | [03-PERSON-3-ORGANIZER-EVENTS.md](03-PERSON-3-ORGANIZER-EVENTS.md) | DATA-MODEL.md (`events`, `ticket_types`) |
| **Person 4**: bookings, checkout and tickets | the overview, sections 1–9 | [04-PERSON-4-BOOKINGS-TICKETS.md](04-PERSON-4-BOOKINGS-TICKETS.md) | PLATFORM.md section 3 (`tx`, `nextId`), DATA-MODEL.md (`booking`, `tickets`) |
| **Person 5**: dashboard, attendees and check-in | the overview, sections 1–9 | [05-PERSON-5-ORGANIZER-OPERATIONS.md](05-PERSON-5-ORGANIZER-OPERATIONS.md) | DATA-MODEL.md (`tickets`) |
| **Person 6**: reviews, reports and AI summaries | the overview, sections 1–9 | [06-PERSON-6-REVIEWS-MODERATION.md](06-PERSON-6-REVIEWS-MODERATION.md) | DATA-MODEL.md (`reviews`, `flags`, `ai_summaries`) |

## What is in each document

| Document | Contents |
|---|---|
| [TEAM-DISTRIBUTION-OVERVIEW.md](TEAM-DISTRIBUTION-OVERVIEW.md) | the single source of truth: architecture, the six features, Step 0, the file ownership matrix, collection ownership, all 28 endpoints and their owners, contracts, dependencies, integration order, Git and PR flow, rules, platform duties, security, testing and acceptance, corrections |
| [00-INTEGRATION-LEAD.md](00-INTEGRATION-LEAD.md) | the lead's study guide, Step 0 step by step with a move map (today's line numbers), Atlas access, team secret, daily review duties, release verification, contract changes, decisions waiting for approval |
| `01`–`06` person handbooks | the same structure for everyone (below) |
| [reference/PLATFORM.md](reference/PLATFORM.md) | the shared platform with code: request flow, startup, database guard, `tx`, `nextId`, schema, HTTP helpers, Express app, API client, hooks, formatting, constants, UI kit, routing, test helpers, security rules |
| [reference/DATA-MODEL.md](reference/DATA-MODEL.md) | every collection: fields, types, validators, indexes, fake example documents, ER diagram, and who writes and reads it (with file:line) |

### Handbook structure (every person)

| Section | What you get |
|---|---|
| Header | feature, branch, where your code is **today** and where it will be **after Step 0** |
| A | what the feature is, who uses it, a concrete example, what success looks like |
| Study guide | the files to read in order, with checkpoints |
| B | every user journey traced from click to database and back, with sequence diagrams, plus "trace one real operation" |
| C | front-end walkthrough: component tree, real code excerpts, props, state, API calls |
| D | back-end walkthrough: each route and service with real code |
| E | API reference: requests, responses (fake data), errors, database effects, consumers |
| F | MongoDB: fields, example documents, indexes, validators, transactions |
| G | the internal algorithms in plain words |
| H | dependency map (Mermaid) and what you rely on from whom |
| I | file ownership table: what you may and must not edit, today and after Step 0 |
| J | cross-feature contracts with each other person |
| K | implementation status of every requirement, with the test or code that proves it |
| L | every test explained, commands, browser workflow, debugging table |
| M | task list in six phases (understand, verify, fix, improve, test, hand off) |
| N | demo script |
| O | Git, environment, PR handoff; then the rules and a copy-paste Claude Code prompt |

## How to work through your handbook

1. **Day 1, understand (no code changes):** read the overview sections 1–9, then your handbook top to bottom. Follow the study guide with the code open beside you and answer each checkpoint.
2. **Trace one operation yourself:** do the "trace one real operation" in section B with the browser's Network tab and a breakpoint or two.
3. **Verify:** run the commands in section L and the browser workflow. Write down anything that differs from the handbook.
4. **Only then change code,** inside your own files (section I), and only for confirmed defects or lead-approved improvements (section M, phase 4).
5. **Use the Claude Code prompt** at the end of your handbook; the lead fills in the `<<LEAD: …>>` line with approved items.

## Reading the code excerpts

- Each code block starts with a link such as [`server/src/db.js`](../../server/src/db.js#L84-L97), lines 84–97. The link opens the file at those lines.
- The excerpts are copies from 1 Dec 2026. **The repository is the source of truth:** after Step 0 or later merges, line numbers move. Search for the function name if a line number no longer matches.
- Where the handbook says **"today"**, it means before Step 0; **"after Step 0"** means after the lead's file split.

## Safety rules (short version; full list in the overview section 9)

- The only Atlas database is `tickets-system-dev`. Never connect to `tickets-system`.
- Never run seed, reset, drop or bulk-delete commands on Atlas. Tests use a throwaway local MongoDB.
- Never commit or paste `server/.env`, connection strings, passwords, API keys or the ticket secret. All example data in these documents is fake.
- Edit only your own files; change a contract only through a contract-change PR.

## Keeping these documents correct

- The lead owns this folder. When code moves, update the handbook's line numbers and excerpts in the same PR.
- If a handbook disagrees with the code, the code wins: report it to the lead, who fixes the document.
