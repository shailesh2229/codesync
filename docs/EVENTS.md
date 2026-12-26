# Socket.IO events

Connect to the API origin with the `cs_session` cookie (`withCredentials: true`). The handshake is rejected without a valid session or from an origin not in `WEB_ORIGIN`.

Events that take an ack reply with `{ ok: true, ... }` or `{ ok: false, error: { code, message } }`. Binary fields (`update`, `stateVector`) are `Uint8Array` and travel as binary frames.

## Client → server

| Event | Payload | Ack | Needs |
| --- | --- | --- | --- |
| `room:join` | `{ roomId }` | `{ role, members, online, files, presence }` | Any role. Public rooms add the user as a viewer. |
| `room:leave` | `{ roomId }` | | |
| `file:sync` | `{ roomId, fileId, generation, stateVector }` | `{ update, generation, stateVector, readOnly }` (`stale: true` if the client's generation is old) | `file:read`. Subscribes the socket to the file's updates. |
| `file:update` | `{ roomId, fileId, generation, changeId, update }` | `{ seq, duplicate }` | `file:write`. Rejected if `generation` is stale or the update is over 256 KB. Retries with the same `changeId` are deduplicated. |
| `file:close` | `{ fileId }` | | Stops receiving that file's updates. |
| `presence:update` | `{ roomId, fileId, anchor, head, typing }` | | Volatile. `anchor`/`head` are base64 Yjs relative positions. |
| `chat:send` | `{ roomId, text, clientId }` | `{ message }` | `chat:send`. Idempotent per `clientId`. |
| `call:signal` | `{ roomId, to, kind, data }` | | WebRTC signalling. `kind` is one of `ring, accept, decline, offer, answer, candidate, hangup`. |
| `run:report` | `{ runId, status, stdout, stderr, durationMs, actuals? }` | | Accepted only from the browser the run was sent to. |

## Server → client

| Event | Payload | When |
| --- | --- | --- |
| `file:update` | `{ fileId, generation, update, seq, authorId }` | Someone else changed an open file. |
| `file:rebind` | `{ fileId, generation, restoredFrom, by }` | A version was restored (new generation). Drop the doc and resync. |
| `files:changed` | `{ roomId, files, ...change }` | Files were created, renamed, moved or deleted. |
| `history:changed` | `{ fileId }` | A named version was saved. |
| `presence:join` | `{ userId, displayName, color }` | Someone opened the room. |
| `presence:update` | `PresenceState & { socketId }` | A cursor, selection or typing state changed. |
| `presence:leave` | `{ socketId, userId }` | A tab closed or left the room. |
| `chat:message` | `ChatMessage` | A new chat message from someone else. |
| `members:changed` | `{ roomId }` | Membership or a display name changed. Refetch. |
| `room:updated` | `{ roomId, name?, visibility?, recordPlayback? }` | Room settings changed. |
| `room:role` | `{ roomId, role }` | Your role changed. |
| `room:removed` | `{ roomId }` | You were removed from the room. |
| `room:deleted` | `{ roomId }` | The room was deleted (or the demo expired). |
| `run:execute` | `{ runId, language, source, functionName, tests, limits }` | Your browser was chosen to run code in its sandbox. |
| `run:cancel` | `{ runId }` | Stop that run. |
| `run:result` | Run view | A run changed state. Shared with the room. |
| `interview:state` | Interview (candidate view) | Started, paused, resumed, ended or edited. |
| `call:signal` | `{ roomId, from, fromName, kind, data }` | WebRTC signalling from a peer. |
| `session:ended` | `{ reason }` | The session was signed out elsewhere (`signed_out`, `signed_out_everywhere`, `password_changed`). |
