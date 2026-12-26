# REST API

Base URL: `http://localhost:4100/api/v1`. Bodies are JSON and validated with the Zod schemas in `packages/shared/src/schemas.ts`.

**Authentication.** Requests authenticate with the `cs_session` cookie. Send `credentials: "include"` from the browser. State-changing requests must come from an origin listed in `WEB_ORIGIN`.

**Errors.** Errors look like `{ "error": { "code": "not_found", "message": "Room not found" } }`. The status codes used are:

* 400: validation
* 401: signed out
* 403: role too low
* 404: not found, or no access
* 409: conflict
* 410: invite used up or expired
* 413: too large
* 429: rate limited

**Roles.** The `owner` / `editor` / `viewer` columns use ✓ for allowed. Permissions come from `packages/shared/src/roles.ts`.

## Health

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/health` | `{ ok, database, runner, ai, mail, github, time }` |

## Auth (`/auth`)

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| POST | `/auth/register` | `email, password, displayName` | 201. Signs in and sends a verification email. |
| POST | `/auth/login` | `email, password` | Rate limited per IP. Guests cannot log in with a password. |
| POST | `/auth/logout` | | Ends this session. |
| POST | `/auth/logout-all` | | Ends every session for the user. Returns `{ sessions }` and disconnects their sockets. |
| GET | `/auth/me` | | `{ user }` or 401. |
| PATCH | `/auth/me` | `displayName` | Renames the user live in every room. |
| POST | `/auth/forgot` | `email` | Always 200. Emails a 30-minute reset link if the account exists. |
| POST | `/auth/reset` | `token, password` | Single use. Ends all other sessions and marks the email verified. |
| POST | `/auth/verify` | `token` | Single use, valid for 24 h. |
| POST | `/auth/verify/resend` | | At most one per minute. |
| POST | `/auth/guest` | `displayName?` | 201. Temporary account (`GUEST_HOURS`). |
| POST | `/auth/upgrade` | `email, password, displayName` | Guest → full account. Keeps rooms and clears their expiry. |
| GET | `/auth/providers` | | `{ password: true, github }` |
| GET | `/auth/github/start?next=` | | 302 to GitHub with a state cookie. 404 if not configured. |
| GET | `/auth/github/callback` | | Links or creates the account, then redirects to the web app. |

## Rooms

| Method | Path | owner | editor | viewer | Notes |
| --- | --- | :-: | :-: | :-: | --- |
| GET | `/rooms` | | | | Your rooms. |
| POST | `/rooms` | | | | `name, visibility, template` (`blank`, `javascript`, `python`, `interview`). |
| GET | `/rooms/:id` | ✓ | ✓ | ✓ | Room, role, members, features. |
| PATCH | `/rooms/:id` | ✓ | | | Name and visibility. |
| PATCH | `/rooms/:id/settings` | ✓ | | | `recordPlayback`. |
| DELETE | `/rooms/:id` | ✓ | | | |
| GET | `/rooms/:id/export.zip` | ✓ | ✓ | ✓ | Every file as a ZIP. |
| POST | `/rooms/:id/import` | ✓ | ✓ | | Uploads files. |
| PATCH | `/rooms/:id/members/:userId` | ✓ | | | Change role. |
| DELETE | `/rooms/:id/members/:userId` | ✓ | | | Remove. Members may remove themselves. |
| GET | `/rooms/:id/messages` | ✓ | ✓ | ✓ | Chat history. |
| GET | `/rooms/:id/invites` | ✓ | | | |
| POST | `/rooms/:id/invites` | ✓ | | | `role, expiresInHours?, maxRedemptions?`. Returns the token once. |
| DELETE | `/rooms/:id/invites/:inviteId` | ✓ | | | Revoke. |
| POST | `/invites/preview` | | | | `token`. Works signed out: room name, role, and whether the room records playback (with the retention in days). |
| POST | `/invites/redeem` | | | | `token`. |

## Files and history

| Method | Path | owner | editor | viewer | Notes |
| --- | --- | :-: | :-: | :-: | --- |
| GET | `/rooms/:id/files` | ✓ | ✓ | ✓ | File tree. |
| POST | `/rooms/:id/files` | ✓ | ✓ | | `name, kind, parentId?, content?` |
| PATCH | `/files/:id` | ✓ | ✓ | | Rename or move. |
| DELETE | `/files/:id` | ✓ | ✓ | | |
| GET | `/files/:id/content` | ✓ | ✓ | ✓ | `{ text, generation }` |
| GET | `/files/:id/versions` | ✓ | ✓ | ✓ | Named versions. |
| POST | `/files/:id/versions` | ✓ | ✓ | | `label` |
| GET | `/versions/:id` | ✓ | ✓ | ✓ | Version text, for diffing. |
| POST | `/files/:id/restore` | ✓ | | | `versionId`. Starts a new generation. |
| GET | `/files/:id/playback` | ✓ | ✓ | ✓ | Checkpoints and updates for replay. |

## Runs

| Method | Path | owner | editor | viewer | Notes |
| --- | --- | :-: | :-: | :-: | --- |
| POST | `/runs` | ✓ | ✓ | | `roomId, fileId, withTests`. 201. Limited to 20 per user per minute. |
| GET | `/rooms/:id/runs` | ✓ | ✓ | ✓ | Recent runs. |
| GET | `/runs/:id` | ✓ | ✓ | ✓ | |
| DELETE | `/runs/:id` | ✓ | ✓ | | Cancel. |

## Interviews

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| POST | `/rooms/:id/interviews` | owner | `title, prompt, durationMinutes, functionName?, testCases[], language?, difficulty?, questionId?, allowAi?, allowRun?` |
| GET | `/rooms/:id/interview` | members | Current interview. Hidden tests are redacted for non-hosts. |
| PATCH | `/interviews/:id` | owner | `action: start \| pause \| resume \| end`, `hostNotes`, edits while in draft. |
| GET | `/interviews/:id/notes` | owner | Private notes. |
| GET | `/interviews/:id/summary` | owner | Time used, tests passed and submissions. |
| GET | `/interviews/:id/report` | owner | Data for the printable report. |
| GET | `/interviews/:id/runs/:runId/source` | owner | Code submitted in a run. |

## Other

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/demo/start` | `scenario: collab \| interview \| viewer`, `displayName?`. Creates a guest when signed out. |
| POST | `/demo/reset` | `roomId`. Replaces the demo room with a fresh one. |
| GET | `/ai/status`, POST `/ai/explain` | Optional AI assistant (needs `ANTHROPIC_API_KEY`). Off during interviews unless allowed. |
| GET | `/github/tree`, `/github/file` | Import from a public GitHub repository. |
| POST | `/client-errors` | Browser error report. Rate limited. Only the URL path is kept. |
| GET | `/dev/outbox` | Development only: emails that would have been sent. |
