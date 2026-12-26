/**
 * Measures end-to-end edit relay latency through a running API.
 *
 *   npm run bench -w @codesync/api                    (5 clients, 200 edits)
 *   npm run bench -w @codesync/api -- --clients 10 --edits 500 --api http://localhost:4100
 *
 * Creates temporary guest users and a room, connects every client over Socket.IO,
 * and has the clients take turns sending real Yjs edits. For each edit it records
 *   - ack:   sender -> server persisted the update (journal write) -> ack back
 *   - relay: sender -> server -> every other client received the update
 * then deletes the room. Numbers include the database write on the hot path.
 */
import { io, type Socket } from "socket.io-client";
import * as Y from "yjs";

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1]! : fallback;
};
const API = arg("api", process.env.API_URL ?? "http://localhost:4100").replace(/\/$/, "");
const ORIGIN = arg("origin", process.env.WEB_ORIGIN?.split(",")[0] ?? "http://localhost:3200");
const CLIENTS = Number(arg("clients", "5"));
const EDITS = Number(arg("edits", "200"));

type Client = { cookie: string; socket: Socket; doc: Y.Doc; name: string };

async function http<T>(path: string, init: { method?: string; cookie?: string; body?: unknown } = {}) {
  const res = await fetch(`${API}/api/v1${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: { "content-type": "application/json", origin: ORIGIN, ...(init.cookie ? { cookie: init.cookie } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  if (!res.ok) throw new Error(`${init.method ?? "POST"} ${path} -> ${res.status} ${await res.text()}`);
  const cookie = res.headers.getSetCookie?.()[0]?.split(";")[0];
  return { body: (res.status === 204 ? {} : await res.json()) as T, cookie };
}

const emit = <T>(s: Socket, event: string, payload: unknown) =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${event} timed out`)), 10_000);
    s.emit(event, payload, (r: T) => { clearTimeout(t); resolve(r); });
  });

function pct(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
}
const fmt = (v: number) => `${v.toFixed(1)} ms`;

async function main() {
  console.log(`Relay benchmark: ${CLIENTS} clients, ${EDITS} edits against ${API}`);
  const health = await http<{ ok: boolean }>("/health").catch(() => null);
  if (!health?.body.ok) throw new Error(`API not reachable at ${API}`);

  // Users, room and memberships.
  const guests = await Promise.all(
    Array.from({ length: CLIENTS }, (_, i) => http<{ user: { id: string } }>("/auth/guest", { body: { displayName: `Bench ${i + 1}` } })),
  );
  const cookies = guests.map((g) => g.cookie!);
  const owner = cookies[0]!;
  const { body: { room } } = await http<{ room: { id: string } }>("/rooms", { cookie: owner, body: { name: "Relay benchmark", visibility: "private", template: "blank" } });
  const { body: { files } } = await http<{ files: { id: string }[] }>(`/rooms/${room.id}/files`, { cookie: owner });
  const fileId = files[0]!.id;
  for (const cookie of cookies.slice(1)) {
    const { body } = await http<{ token: string }>(`/rooms/${room.id}/invites`, { cookie: owner, body: { role: "editor", maxRedemptions: 1 } });
    await http("/invites/redeem", { cookie, body: { token: body.token } });
  }

  // Connect, join and sync every client.
  const clients: Client[] = [];
  for (const [i, cookie] of cookies.entries()) {
    const socket = io(API, { extraHeaders: { cookie, origin: ORIGIN }, transports: ["websocket"], forceNew: true });
    await new Promise<void>((ok, fail) => { socket.once("connect", ok); socket.once("connect_error", fail); });
    await emit(socket, "room:join", { roomId: room.id });
    const doc = new Y.Doc();
    const sync = await emit<{ update: ArrayBuffer }>(socket, "file:sync", { roomId: room.id, fileId, generation: 1, stateVector: Y.encodeStateVector(doc) });
    Y.applyUpdate(doc, new Uint8Array(sync.update));
    clients.push({ cookie, socket, doc, name: `client ${i + 1}` });
  }

  // Each receiver timestamps arrivals by journal sequence number.
  const arrivals = new Map<number, number[]>();
  for (const c of clients) {
    c.socket.on("file:update", (p: { seq: number; update: ArrayBuffer }) => {
      const t = performance.now();
      Y.applyUpdate(c.doc, new Uint8Array(p.update));
      (arrivals.get(p.seq) ?? arrivals.set(p.seq, []).get(p.seq)!).push(t);
    });
  }

  const initial = clients[0]!.doc.getText("content").toString();
  const acks: number[] = [];
  const relays: number[] = [];
  const started = performance.now();
  for (let i = 0; i < EDITS; i++) {
    const sender = clients[i % clients.length]!;
    const text = sender.doc.getText("content");
    let update: Uint8Array | null = null;
    const capture = (u: Uint8Array) => { update = u; };
    sender.doc.once("update", capture);
    text.insert(text.length, `x${i};`);
    const changeId = `bench-${i}-${Math.random().toString(36).slice(2, 8)}`;
    const t0 = performance.now();
    const ack = await emit<{ ok: boolean; seq: number }>(sender.socket, "file:update", { roomId: room.id, fileId, generation: 1, changeId, update });
    if (!ack.ok) throw new Error(`edit ${i} rejected: ${JSON.stringify(ack)}`);
    acks.push(performance.now() - t0);
    // Wait for every other client to receive it.
    const deadline = Date.now() + 10_000;
    while ((arrivals.get(ack.seq)?.length ?? 0) < clients.length - 1) {
      if (Date.now() > deadline) throw new Error(`edit ${i} did not reach every client`);
      await new Promise((r) => setImmediate(r));
    }
    relays.push(Math.max(...arrivals.get(ack.seq)!) - t0);
  }
  const seconds = (performance.now() - started) / 1000;

  // Every replica must agree.
  const texts = new Set(clients.map((c) => c.doc.getText("content").toString()));
  const server = (await http<{ text: string }>(`/files/${fileId}/content`, { cookie: owner })).body.text;

  console.table({
    "ack (persisted)": { p50: fmt(pct(acks, 50)), p95: fmt(pct(acks, 95)), p99: fmt(pct(acks, 99)), max: fmt(Math.max(...acks)) },
    "relay (all peers)": { p50: fmt(pct(relays, 50)), p95: fmt(pct(relays, 95)), p99: fmt(pct(relays, 99)), max: fmt(Math.max(...relays)) },
  });
  console.log(`${EDITS} sequential edits in ${seconds.toFixed(1)} s (${(EDITS / seconds).toFixed(0)} edits/s)`);
  const expected = initial + Array.from({ length: EDITS }, (_, i) => `x${i};`).join("");
  console.log(`All ${CLIENTS} replicas identical: ${texts.size === 1 ? "yes" : "NO"}; match the server: ${texts.has(server) ? "yes" : "NO"}; contain every edit in order: ${server === expected ? "yes" : "NO"}`);

  for (const c of clients) c.socket.close();
  await http(`/rooms/${room.id}`, { method: "DELETE", cookie: owner }).catch(() => {});
  for (const cookie of cookies) await http("/auth/logout", { cookie, body: {} }).catch(() => {});
  if (texts.size !== 1 || !texts.has(server) || server !== expected) process.exitCode = 1;
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
