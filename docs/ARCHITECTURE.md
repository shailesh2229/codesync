# Architecture

CodeSync is a TypeScript monorepo with three packages:

| Package | What it is |
| --- | --- |
| `apps/web` | Next.js 16 (App Router, React 19, Tailwind v4). Monaco editor, Yjs client, sandboxed code runner, landing pages. |
| `apps/api` | Express 5 + Socket.IO 4.8 on one HTTP server. Prisma 6 over PostgreSQL. |
| `packages/shared` | Zod schemas, role matrix, event types and limits, imported as TypeScript source by both apps. |

```
 Browser ──HTTPS (REST, cookies)──▶ Express ──Prisma──▶ PostgreSQL
    │                                  │
    └──WebSocket (Socket.IO)─────▶ Realtime ──▶ DocManager (Yjs docs in memory,
                                                  journal + checkpoints in Postgres)
```

## Real-time editing

Every file is a Yjs document with one `Y.Text` named `content`.

**Client.** `FileSession` owns a `Y.Doc` per open file and binds it to a Monaco model with `MonacoBinding`. Local changes become Yjs updates, each sent as `file:update` with a random `changeId`. Updates waiting for an ack stay in a queue, so a dropped connection loses nothing: on reconnect the client sends `file:sync` with its state vector, gets back what it missed, and resends what the server never acknowledged.

**Server.** `DocManager` holds one live `Y.Doc` per open file. For each update it:

1. rejects it if the `generation` is stale (the file was restored since the client loaded it);
2. deduplicates on `(fileId, changeId)`, so retries are safe;
3. appends it to the `FileUpdate` journal with an increasing `seq`, inside a transaction;
4. applies it in memory, acks the sender with the `seq`, and relays it to everyone else who has the file open.

**Durability.** After every 200 journal entries the server writes a `Checkpoint` (the full encoded state plus the `seq` it covers), verifies that the checkpoint rebuilds the same text, and prunes the journal entries it covers. After a crash or restart, a file is rebuilt from its newest checkpoint plus the journal after it. The API integration tests simulate this by dropping memory mid-session; an end-to-end test restarts the real API process while two browsers keep typing.

**Playback.** Rooms with recording on (the default, shown to everyone in the status bar) keep the journal instead of pruning it, plus the generation's first checkpoint. `GET /files/:id/playback` returns checkpoints and updates. The client replays them step by step, grouping updates by author within 1.2 s. An hourly job enforces `PLAYBACK_RETENTION_DAYS` (default 14) by pruning up to the newest checkpoint older than the cutoff.

**Versions and restore.** A named version (`Snapshot`) stores the encoded state. Restoring starts a new *generation*: the server replaces the document and tells clients through `file:rebind`. Clients drop their old doc and resync. Any update still in flight for the old generation is rejected, so a stale tab cannot resurrect deleted text.

**Presence.** Cursors and selections are Yjs relative positions, so they survive concurrent edits. Presence is sent as volatile Socket.IO messages: dropping one is harmless. The demo bots use the same pipeline through a virtual presence entry.

## Code execution

There are two runners, chosen at startup:

* **Browser sandbox (default).** The API never executes user code. When someone presses Run, the API creates an `Execution` and sends `run:execute` to one browser. That browser runs the code and reports back with `run:report`. The result is then shared with the room as `run:result`.
  * The code runs in a dedicated Worker inside an iframe with an opaque origin (`sandbox="allow-scripts"`, without `allow-same-origin`). The iframe's CSP is `default-src 'none'` with `connect-src 'none'` for JavaScript. For Python it allows only `${origin}/pyodide/`, to load the self-hosted runtime.
  * Inside, there is no DOM, no cookies, no storage, and no network: `fetch`, `XMLHttpRequest`, `WebSocket` and `importScripts` from other origins all fail. The end-to-end suite checks each of these on every run.
  * Limits: a 5 s wall clock (Python gets up to 45 s extra for the first runtime load), 64 KB of output, and 200 KB of source. The worker is terminated when time runs out.
  * **Trust model.** The browser that runs the code reports the result, so in a normal room results are informational. In interview mode the run happens in the *interviewer's* browser, and only results reported by that browser are marked **verified**.
* **Piston (optional).** Set `PISTON_URL` to send runs to a self-hosted [Piston](https://github.com/engineer-man/piston) server for more languages. Its isolation is whatever your Piston deployment provides.

What we do **not** claim: the browser sandbox is not a VM. It relies on the browser's process and origin isolation plus CSP. It is the right tool for running a candidate's function in the interviewer's tab, not for running untrusted code on a server.

## Interview mode

An interview belongs to a room and has a status: `draft`, `running`, `paused` or `ended`.

* **Timer.** The server owns the clock: it stores a `deadline` while running and `remainingMs` while paused, schedules the auto-end, and broadcasts `interview:state`.
* **Hidden tests.** These never leave the server for the candidate. Candidates see results like "hidden test 3 failed" without the input or the expected value.
* **Private notes.** The host's notes are fetched only by the host.
* **AI.** The AI assistant is off during interviews unless the host allows it.
* **Report.** The summary and the printable report list every verified and self-run submission with its code.

## Auth and sessions

* **Passwords** are hashed with Argon2id. Login timing is the same for unknown emails.
* **Sessions** are random tokens in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` in production). The server stores only a SHA-256 digest. "Sign out everywhere" deletes every session and disconnects their sockets.
* **Email links.** Reset links (30 minutes) and verification links (24 hours) are single-use and carry the token in the URL fragment, so it never reaches server logs or `Referer` headers.
* **Guests** (live demo, "continue as guest" on invites) are real users with `isGuest` and an `expiresAt`. They can upgrade to a full account and keep their rooms. A cleanup job deletes expired guests and demo rooms every 10 minutes.
* **CSRF.** Mutating requests must come from an allowed `Origin`, on top of `SameSite` cookies.

## Live demo

`POST /demo/start` creates a guest (if needed), a bot user and a room seeded for the scenario. When the visitor joins, a scripted `DemoBot` types into the document through the same `DocManager` path as a real client, so the visitor sees genuine CRDT edits, cursors and chat. Demo rooms expire after `DEMO_HOURS` (default 2).

## Observability

* Structured request logs (JSON in production) with a request id echoed as `X-Request-Id`. Bodies, code, chat and tokens are never logged.
* `reportError` logs server, socket and browser errors (`POST /client-errors`). If `ERROR_WEBHOOK_URL` is set, it also forwards them, rate-limited to 10 per minute.
* `GET /health` reports database, runner, mail and OAuth status.

## Several copies of the API

With `CLUSTER=true`, copies of the API can share one database, and people in a room can be connected to different copies.

* **Files.** Every write, checkpoint and restore takes a Postgres advisory lock on the file, inside one transaction. The copy first reads whatever the others added since it last looked (`DocManager.catchUp`), so journal order is commit order and nobody tidies away an entry another copy hasn't seen.
* **Rooms.** `@socket.io/postgres-adapter` carries broadcasts between copies over `LISTEN`/`NOTIFY`. Changes to a person's own connection (role, removal, name) run on every copy through `Realtime.everywhere`.
* **Interview clock.** Each copy with someone in the room keeps the timer. Ending is a conditional update, so it happens once.
* **Demo teammate.** The copy that first moves the bot's membership on runs its script.

`apps/api/test/copies.test.ts` runs two copies side by side, including both writing and tidying one file at the same time.
