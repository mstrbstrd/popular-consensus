// Private sandbox child. No startup seed, inherited service URL, request log,
// external RPC or aggregate route is enabled in the normal application entry.
import net from "node:net";
import { mock } from "node:test";

async function start() {
  if (process.env.PC_CROWD_SANDBOX !== "true" || !process.send || !process.env.DATABASE_URL) throw new Error("Unavailable sandbox");
  const database = new URL(process.env.DATABASE_URL);
  if (database.protocol !== "postgresql:" || database.hostname !== "127.0.0.1" || !database.port || database.pathname !== "/crowd") throw new Error("Unavailable sandbox");
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const first = Array.isArray(args[0]) ? args[0][0] : args[0];
    const options = first && typeof first === "object" ? first as { host?: string; port?: number | string; path?: string } : null;
    const port = options?.port ?? first;
    const host = options?.host ?? (typeof args[1] === "string" ? args[1] : "localhost");
    if (options?.path || host !== "127.0.0.1" || Number(port) !== Number(database.port)) throw new Error("Sandbox outbound network is disabled");
    return Reflect.apply(connect, this, args);
  } as typeof net.Socket.prototype.connect;
  globalThis.fetch = async () => { throw new Error("Sandbox outbound HTTP is disabled"); };
  const { buildServer } = await import("../../apps/api/src/server.ts");
  const { prisma } = await import("../../packages/db/src/index.ts");
  const app = buildServer();
  app.log.level = "silent";
  let requests = 0, votes = 0, peakRequests = 0, peakVotes = 0;
  const active = new WeakMap<object, boolean>();
  const finish = (request: object) => {
    if (!active.has(request)) return;
    if (active.get(request)) votes--;
    requests--; active.delete(request);
  };
  app.addHook("onRequest", async (request, reply) => {
    const route = request.url.split("?")[0];
    if (route === "/__crowd") return;
    const vote = request.method === "POST" && /^\/polls\/[^/]+\/vote$/.test(route);
    active.set(request, vote); requests++; if (vote) votes++;
    peakRequests = Math.max(peakRequests, requests); peakVotes = Math.max(peakVotes, votes);
    request.raw.once("aborted", () => finish(request));
    reply.raw.once("close", () => finish(request));
    if (route === "/dev/reset") return reply.code(403).send({ error: "Reset is disabled in the disposable crowd sandbox" });
  });
  app.addHook("onResponse", async request => finish(request));
  app.get("/__crowd", async (_request, reply) => {
    const result = { peakRequests, peakVotes };
    peakRequests = requests; peakVotes = votes;
    try {
      const [ballots, ballotAcceptedEvents, participationReceipts] = await Promise.all([
        prisma.ballot.count(), prisma.registryEvent.count({ where: { eventType: "BallotAccepted" } }), prisma.participationReceipt.count()
      ]);
      return { ...result, counts: { ballots, ballotAcceptedEvents, participationReceipts } };
    } catch { return reply.code(503).send({ error: "Sandbox aggregate counts unavailable" }); }
  });
  // IPC from the parent only. Keep the normal server and system clock untouched.
  // No HTTP caller can change time. Each step is at most one simulated day.
  let accelerated = false;
  process.on("message", (input: { type?: string; instant?: number }) => {
    const instant = input?.instant;
    if (input?.type !== "advance" || !instant || !Number.isSafeInteger(instant) ||
        instant <= Date.now() || instant > Date.now() + 86_400_000) {
      process.send?.({ type: "invalid-clock" });
      return;
    }
    if (!accelerated) mock.timers.enable({ apis: ["Date"], now: instant });
    else mock.timers.setTime(instant);
    accelerated = true;
    process.send?.({ type: "advanced", instant: Date.now() });
  });
  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    try { await app.close(); await prisma.$disconnect(); } finally { process.exit(0); }
  };
  process.once("SIGTERM", () => { void close(); });
  process.once("SIGINT", () => { void close(); });
  process.once("disconnect", () => { void close(); });
  const port = Number(process.env.PC_CROWD_API_PORT ?? "0");
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw new Error("Unavailable sandbox");
  await app.listen({ host: "127.0.0.1", port });
  const address = app.server.address();
  if (!address || typeof address === "string") throw new Error("Unavailable sandbox");
  process.send({ type: "ready", port: address.port });
}

void start().catch(() => {
  process.send?.({ type: "failed" });
  process.exitCode = 1;
  process.disconnect?.();
});
