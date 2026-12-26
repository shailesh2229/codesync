import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { io as ioClient, type Socket } from "socket.io-client";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.js";

export const db = new PrismaClient();

export async function resetDb() {
  await db.$executeRawUnsafe(
    `TRUNCATE "EmailVerification","AiUsage","Interview","Execution","Message","Snapshot","Checkpoint","FileUpdate","File","Invite","Membership","Room","PasswordReset","Session","User" RESTART IDENTITY CASCADE`,
  );
}

export async function startServer() {
  const server = createApp(db);
  await server.start(0);
  const port = (server.http.address() as AddressInfo).port;
  return { server, port, url: `http://localhost:${port}` };
}

export type Agent = ReturnType<typeof request.agent>;

export async function signUp(app: Parameters<typeof request.agent>[0], name: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/register").send({ email: `${name.toLowerCase()}@test.dev`, password: "correct horse 1", displayName: name });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  const cookie = (res.headers["set-cookie"] as unknown as string[])[0]!.split(";")[0]!;
  return { agent, cookie, user: res.body.user as { id: string } };
}

export function connect(url: string, cookie: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = ioClient(url, { extraHeaders: { cookie, origin: "http://localhost:3100" }, transports: ["websocket"], forceNew: true });
    s.once("connect", () => resolve(s));
    s.once("connect_error", reject);
  });
}

export function emit<T = any>(s: Socket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve) => s.emit(event, payload, (res: T) => resolve(res)));
}

export function once<T = any>(s: Socket, event: string, timeout = 3000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeout);
    s.once(event, (v: T) => { clearTimeout(t); resolve(v); });
  });
}

/** The newest (outbox is newest-first) dev-outbox email to `to` whose link contains `path`. */
export async function mailLink(agent: Agent, to: string, path: string) {
  const messages = (await agent.get("/api/v1/dev/outbox")).body.messages as { to: string; link?: string }[];
  const m = messages.find((x) => x.to === to && x.link?.includes(path));
  if (!m?.link) throw new Error(`no ${path} email for ${to}`);
  return new URL(m.link).hash.slice(1);
}
