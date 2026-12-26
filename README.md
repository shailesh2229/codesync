# CodeSync

[![CI](https://github.com/shailesh2229/codesync/actions/workflows/ci.yml/badge.svg)](https://github.com/shailesh2229/codesync/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)

A real-time collaborative code editor and technical interview platform. Several people edit the same files with live cursors, run code in a locked-down browser sandbox, chat and call, and replay how the code was written. Interviewers get a server-side clock, hidden tests, private notes and a printable report.

![CodeSync workspace with a teammate typing](docs/screenshots/workspace.png)

## Contents

1. [Live demo](#1-live-demo)
2. [Features](#2-features)
3. [Screenshots and walkthrough](#3-screenshots-and-walkthrough)
4. [Tech stack](#4-tech-stack)
5. [Architecture](#5-architecture)
6. [How real-time sync works](#6-how-real-time-sync-works)
7. [Code execution and isolation](#7-code-execution-and-isolation)
8. [Interview mode](#8-interview-mode)
9. [Accounts, sessions and security](#9-accounts-sessions-and-security)
10. [Getting started](#10-getting-started)
11. [Configuration](#11-configuration)
12. [Scripts](#12-scripts)
13. [Testing](#13-testing)
14. [Continuous integration](#14-continuous-integration)
15. [Running with Docker](#15-running-with-docker)
16. [Operations: backups, monitoring, benchmarks](#16-operations-backups-monitoring-benchmarks)
17. [API and realtime events](#17-api-and-realtime-events)
18. [Project structure](#18-project-structure)
19. [Known limitations](#19-known-limitations)
20. [License](#20-license)

## 1. Live demo

**[Open CodeSync](https://codesync-eight-mauve.vercel.app)** and choose **Try live demo**. No account needed. It runs on free hosting, so the first visit after a quiet spell takes a few seconds. Each scenario creates a private, temporary room that is deleted after two hours:

| Scenario | What you get |
| --- | --- |
| Collaborative coding | You own a JavaScript project. A scripted teammate, Maya, joins, types a helper next to you with a live cursor, and chats. |
| Technical interview | You are the candidate in a 20-minute *Two sum* interview with two hidden tests. A scripted interviewer starts the clock and posts a hint in `NOTES.md`. |
| Explore as viewer | You join read-only and watch Sam build a token bucket rate limiter. |

Every demo room has a **Reset** button and a **Save your work** button, which turns the guest session into an account and keeps the room.

The landing page also has an in-page editor demo: two Monaco editors connected through Yjs with simulated latency. You can take one offline, edit both, and watch them merge.

## 2. Features

**Editing**
- Monaco editor with shared files and folders, live cursors and selections, typing indicators, and a "follow" mode.
- Split view, find/replace, format document, font size, word wrap, minimap, dark and light editor themes, zen mode, and a keyboard shortcut sheet (`?`).
- Connection states in the top bar: *All changes saved*, *Saving changes*, *Syncing changes*, *Reconnecting*, *Offline*.
- Offline editing queues changes and merges them on reconnect.
- Named versions with diff and restore. ZIP export, file import, and import from a public GitHub repository.

**Running code**
- JavaScript and Python (Pyodide, self-hosted) run in a sandboxed browser worker. Optional [Piston](https://github.com/engineer-man/piston) backend for more languages.
- Output and test results are shared with the whole room.

**Collaboration**
- Roles: owner, editor, viewer. Invite links with expiry, use limits and revocation.
- Chat, 1:1 audio/video calls with screen sharing.
- Session playback: scrub, play, step, and 1×/2×/4× speed through the edit history, with a visible recording notice and retention limit.

**Interviews**
- Question library with difficulty filters, or custom questions in JavaScript or Python with starter code.
- Server-owned timer with pause/resume. Hidden tests. Interviewer-only notes.
- AI assistant off by default. Verified runs. Submission history, summary and a printable PDF report.

**Accounts**
- Email and password (Argon2id), email verification, password reset, "sign out everywhere", optional GitHub sign-in, and guest sessions that can be upgraded.

## 3. Screenshots and walkthrough

| Landing page | Live editor demo |
| --- | --- |
| ![Landing page](docs/screenshots/landing.png) | ![In-page collaborative editor demo](docs/screenshots/live-editor.png) |
| **Demo picker** | **Interview mode** |
| ![Demo scenarios](docs/screenshots/demo-picker.png) | ![Interview with tests passing](docs/screenshots/interview.png) |

A one-minute walkthrough video is in [`apps/web/public/walkthrough.webm`](apps/web/public/walkthrough.webm) and plays on the landing page.

## 4. Tech stack

| Layer | Choices |
| --- | --- |
| Web | Next.js 16 (App Router, Turbopack), React 19, Tailwind CSS v4, shadcn/ui, React Bits, Monaco |
| Realtime | Yjs CRDT, y-monaco, Socket.IO 4.8 |
| API | Node 24, Express 5, Zod 4, Prisma 6 |
| Data | PostgreSQL (embedded via npm for local development; 17 in CI and Docker) |
| Execution | Browser sandbox (Web Worker in an opaque-origin iframe), Pyodide 314.0.8 (Python 3.14), optional Piston |
| Testing | Vitest, Supertest, socket.io-client, Playwright |

## 5. Architecture

```
 Browser ──HTTPS (REST + cookie)──▶ Express ──Prisma──▶ PostgreSQL
    │                                  │
    └──WebSocket (Socket.IO)─────▶ Realtime ──▶ DocManager
                                        │        (Yjs docs in memory,
                                        │         journal + checkpoints in Postgres)
                                        └─▶ RunService, InterviewService, DemoService
```

The web app and API are separate processes. The API serves REST and Socket.IO on one port. Shared Zod schemas, the role matrix and event types live in `packages/shared`. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## 6. How real-time sync works

1. Each file is a Yjs document. The browser binds it to Monaco and sends every local change as a binary update with a unique `changeId`.
2. The server rejects updates for an old *generation* (the file was restored since), deduplicates retries by `changeId`, and appends the update to a journal with an increasing `seq`, inside a transaction. Only then does it ack and relay the update to everyone else with the file open.
3. Unacknowledged updates stay queued in the browser. After a disconnect, the client exchanges state vectors with the server, receives what it missed, and resends what was never acknowledged. CRDT merging makes the order irrelevant.
4. Every 200 updates the server writes a checkpoint, verifies that it reproduces the document, and compacts the journal. A restarted server rebuilds each file from its newest checkpoint plus the journal after it.

This is tested by:
- an API test that drops server memory mid-session;
- end-to-end tests where two people edit, one goes offline, and the API process is restarted while they type;
- an end-to-end test with five people editing at once;
- a benchmark that checks every replica byte-for-byte.

## 7. Code execution and isolation

By default **the server never runs user code**. When someone presses Run, the API sends the job to one browser. There it runs in a Web Worker inside an `<iframe sandbox="allow-scripts">`, with no `allow-same-origin`, so the iframe has an opaque origin. The iframe's Content Security Policy is `default-src 'none'; connect-src 'none'`; for Python it allows only the app's own `/pyodide/` path, to load the runtime.

What that guarantees, and what the end-to-end suite checks on every run:

| Attempt from user code | Result |
| --- | --- |
| `fetch` to the CodeSync API (with cookies) | Blocked |
| `fetch` to the internet | Blocked |
| WebSocket connections | Blocked |
| `document`, cookies, `localStorage` | Not available (worker with opaque origin) |
| `while (true) {}` | Worker terminated after 5 s |
| Huge output | Cut at 64 KB |

Limits: 5 s of wall clock (plus up to 45 s for the first Python runtime load), 64 KB of output, 200 KB of source, and 20 runs per user per minute.

This is browser isolation, not a virtual machine. It protects the people in the room and the API from code someone else typed. For server-side execution of arbitrary languages, configure Piston on an isolated host; CodeSync then relies on Piston's sandbox. The live demo and the landing page describe it as "a sandboxed browser worker with network access blocked", which is exactly what is tested.

## 8. Interview mode

- **Clock.** The server owns the timer. It stores a deadline while running and the remaining time while paused, ends the interview automatically, and broadcasts the state to every tab.
- **Tests.** Hidden tests never reach the candidate's browser. Candidates see "hidden test failed" without the input or expected output.
- **Verified runs.** In an interview, the candidate's runs execute in the interviewer's browser, and only results reported by that browser count as verified.
- **Notes.** Interviewer notes autosave and are only returned to the interviewer.
- **AI.** The AI assistant is off unless the interviewer allows it. Runs can also be disabled.
- **Report.** After the interview: a summary of time used, tests passed and every submission with its code, plus a printable report (save as PDF).

## 9. Accounts, sessions and security

- **Passwords.** Argon2id. Login timing is the same for unknown emails. Sign-in, registration, reset and demo creation are rate limited.
- **Sessions.** Random 256-bit tokens in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` in production). Only a SHA-256 digest is stored. Sign-out and "sign out everywhere" also disconnect live sockets.
- **Email links.** Reset links (30 minutes) and verification links (24 hours) are single-use. The token sits in the URL fragment, so it never reaches server logs or `Referer` headers.
- **Email delivery.** In development, emails go to an in-memory outbox (`/api/v1/dev/outbox`). In production the outbox is disabled and nothing is sent until `SMTP_URL` or `RESEND_API_KEY` is set. `/health` reports which provider is active.
- **Requests.** Mutating requests and socket handshakes must come from an allowed origin. Every socket event is authorized against the user's role in that room, and viewers cannot write.
- **Headers and logs.** Security headers come from Helmet. Logs never contain bodies, code, chat, cookies or tokens, and browser error reports keep only the URL path.

## 10. Getting started

Requires **Node 22.18 or newer** (Node 24 recommended). PostgreSQL runs from an npm package, so neither Docker nor a system install is needed.

```bash
npm install                                   # also copies Monaco and Pyodide into apps/web/public
npm run db                                    # embedded PostgreSQL on :5433 (keep running)
npm exec -w @codesync/api -- prisma db push   # first run, and after schema changes
npm run dev:api                               # API + Socket.IO on http://localhost:4100
npm run dev:web                               # web app on http://localhost:3200
```

Open http://localhost:3200 and choose **Try live demo**, or create an account and a room, then invite a second account from a private window with **Share**. Emails (verification, reset) appear at http://localhost:4100/api/v1/dev/outbox.

## 11. Configuration

The API reads `apps/api/.env`. Every variable is listed with comments in [`apps/api/.env.example`](apps/api/.env.example). The important ones:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | | PostgreSQL connection string (required). |
| `WEB_ORIGIN` | `http://localhost:3200` | Allowed web origins, comma-separated. The first is used in email links. |
| `SMTP_URL` / `RESEND_API_KEY` | | Email delivery in production. |
| `MAIL_FROM` | `CodeSync <no-reply@codesync.local>` | Sender address. |
| `REQUIRE_VERIFIED_EMAIL` | `false` | Block room and invite creation until the email is confirmed. |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | | Enables "Continue with GitHub". |
| `API_PUBLIC_URL` | `http://localhost:4100` | Used for the OAuth callback. |
| `CLUSTER` | `false` | Set to `true` when several copies of the API share the database. Needs a direct connection string, not a pooled one. |
| `PISTON_URL` | | Server-side execution through Piston. |
| `ANTHROPIC_API_KEY`, `AI_MODEL` | `claude-opus-5-5` | Optional AI assistant. |
| `DEMO_HOURS`, `GUEST_HOURS` | `2`, `24` | Lifetime of demo rooms and guest accounts. |
| `PLAYBACK_RETENTION_DAYS` | `14` | How long the edit journal is kept for playback. |
| `ERROR_WEBHOOK_URL` | | Forward server and browser errors (Slack, Discord or any JSON endpoint). |

The web app reads build-time variables:
- `NEXT_PUBLIC_API_ORIGIN` (default `http://localhost:4100`)
- optionally `NEXT_PUBLIC_REPO_URL`, `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_WALKTHROUGH_URL` and `NEXT_PUBLIC_TURN_URL` / `_USERNAME` / `_CREDENTIAL` for calls behind strict NATs

Links that are not configured are hidden.

## 12. Scripts

| Command | What it does |
| --- | --- |
| `npm run db` | Starts the embedded PostgreSQL (databases `codesync` and `codesync_test`). |
| `npm run dev:api` / `npm run dev:web` | Development servers with reload. |
| `npm run typecheck` / `npm run lint` | All workspaces. |
| `npm test` | Unit and API integration tests. |
| `npm run e2e` | Playwright end-to-end tests (needs the three processes above running). |
| `npm run build` | Production builds of the API (`apps/api/dist`) and web app. |
| `npm run backup -w @codesync/api` | Logical backup to `backups/` (see [Operations](#16-operations-backups-monitoring-benchmarks)). |
| `npm run restore -w @codesync/api -- <file> [--force]` | Restore a backup. |
| `npm run bench -w @codesync/api -- --clients 10` | Relay latency benchmark against a running API. |

## 13. Testing

| Suite | Count | Covers |
| --- | --- | --- |
| `packages/shared` (Vitest) | 12 | Path rules, role matrix, run state machine, output limits. |
| `apps/api` (Vitest + Supertest + socket.io-client) | 24 | See below. |
| `e2e` (Playwright, real browsers) | 6 | See below. |

The API tests run against a real PostgreSQL. They cover:
- auth, email verification, reset expiry and reuse, sign-out everywhere, guests and upgrades, GitHub OAuth state;
- roles and invites;
- relay, deduplication and restart recovery, compaction, playback history and retention pruning, stale-generation rejection;
- interviews, including verified runs in the interviewer's browser and private notes;
- demo rooms and their cleanup, and browser error reports.

The end-to-end tests cover:
- two people editing, chatting, running code, going offline and restoring a version;
- viewer restrictions;
- the live demo from the landing page;
- five simultaneous editors converging;
- sandbox isolation probes;
- editing through an API restart.

```bash
npm test
npm run e2e        # with npm run db, dev:api and dev:web running
```

## 14. Continuous integration

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every push to `main` and every pull request:
1. a PostgreSQL 17 service;
2. `npm ci`, then `prisma db push` for both databases;
3. typecheck, lint, unit and API tests;
4. production builds;
5. Playwright end-to-end tests against the production builds.

Traces and server logs are uploaded when a job fails. The API-restart test needs a watch-mode server, so it is skipped in CI.

## 15. Running with Docker

```bash
docker compose up --build      # web on :3200, API on :4100, PostgreSQL in a volume
```

The [`Dockerfile`](Dockerfile) has two targets, `api` and `web`. The API container applies the schema on start and has a health check. Set `NEXT_PUBLIC_API_ORIGIN` as a build argument for the web image when the API is not on `localhost:4100`. Production disables the dev mailbox and makes cookies `Secure`, so put both behind HTTPS and configure email.

> The Docker files were written without Docker available in the development environment and have not been run yet. The same build steps are exercised locally and by CI.

### Live demo on Vercel

`vercel.json` puts the web app and the API behind one address. The API is a container built from the last stage of the `Dockerfile`, and Neon provides Postgres. `WEB_ORIGIN`, `API_PUBLIC_URL` and `NEXT_PUBLIC_API_ORIGIN` are all set to the site's address. A push to `main` deploys both parts. Vercel may run several copies of the API and closes each WebSocket after five minutes; the browser reconnects and catches up from the journal.

## 16. Operations: backups, monitoring, benchmarks

**Backups.** `npm run backup -w @codesync/api` writes a gzipped, line-per-row logical backup of every table. Bytes, JSON and timestamps keep their exact values.

`npm run restore -w @codesync/api -- backups/<file>.ndjson.gz --force` restores it into a database with the current schema:
- tables load in foreign-key order inside one transaction, so a failed restore changes nothing;
- it refuses to overwrite data without `--force`.

A round trip of the development database (15 tables, about 1,000 rows) was verified identical table by table. Where `pg_dump` is available, `pg_dump -Fc` works just as well.

**Monitoring.**
- `GET /api/v1/health` reports database, runner, mail and OAuth status, and is used by the Docker health check.
- Request logs are structured JSON in production, with an `X-Request-Id` on each request.
- Uncaught server errors, socket errors and browser errors (from a global handler and the React error boundary) go to the log and, if set, to `ERROR_WEBHOOK_URL` (rate limited).

**Benchmark.** `npm run bench -w @codesync/api` creates temporary guests and a room and connects N Socket.IO clients. They send real Yjs edits in turn, and the script reports ack (persisted) and relay latency. It then checks that every replica and the server hold identical text with every edit in order.

Results on a laptop against the local dev server (includes the PostgreSQL journal write):

| Clients | Edits | Ack p50 / p99 | Relay to all peers p50 / p99 |
| --- | --- | --- | --- |
| 5 | 200 | 2.0 / 6.1 ms | 2.1 / 6.3 ms |
| 10 | 500 | 1.6 / 2.7 ms | 1.8 / 2.9 ms |

These are loopback numbers; real-world latency is dominated by the network.

## 17. API and realtime events

- REST endpoints, bodies and role requirements: [docs/API.md](docs/API.md)
- Socket.IO events in both directions, with payloads and acks: [docs/EVENTS.md](docs/EVENTS.md)
- Design notes: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## 18. Project structure

```
apps/
  api/
    prisma/schema.prisma        data model
    src/auth/                   sessions, passwords, email links, guests, GitHub OAuth
    src/collab/                 DocManager (Yjs + journal + checkpoints), Realtime (Socket.IO)
    src/rooms/ files/ runs/     REST routes and services
    src/interviews/             timer, tests, notes, summary, question library
    src/demo/                   live demo rooms and scripted bots
    src/telemetry/              browser error ingestion
    scripts/                    backup/restore, relay benchmark
    test/                       API + realtime integration tests
  web/
    src/app/                    routes: landing, demo, dashboard, room, join, auth, docs, report
    src/components/room/        workspace, editor, panels, playback, call
    src/components/landing/     landing sections and the in-page editor demo
    src/lib/                    API client, Yjs file sessions, sandbox runner, settings
packages/shared/                Zod schemas, roles, events, limits
e2e/                            Playwright tests
docs/                           architecture, API, events, screenshots
```

## 19. Known limitations

- **Live state that isn't shared.** Several API copies can run at once (`CLUSTER=true`), with Postgres carrying live updates between them. Rate limits are still counted per copy, and a demo teammate stops typing if its copy shuts down.
- **Browser execution.** The browser runner executes JavaScript and Python only. Other languages need Piston.
- **Calls.** Calls are 1:1, peer to peer. Strict networks need a TURN server (`NEXT_PUBLIC_TURN_*`).
- **Schema changes.** The schema is applied with `prisma db push`. Add Prisma migrations before running against data you care about.
- **Email on the live demo.** No mail provider is connected there, so password recovery mails are not sent.

## 20. License

[MIT](LICENSE)
