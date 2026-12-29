import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import net from "node:net";
import { cp, mkdir, mkdtemp, readdir, realpath, rm, symlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const repository = fileURLToPath(new URL("../../", import.meta.url));
export type BrowserFrontend = { origin: string; apiPlaceholderOrigin: string };
export class BrowserCheckFailed extends Error {
  aggregate?: Record<string, unknown>;
}
export function browserCheck(value: unknown, code: string): asserts value {
  if (!value) throw new BrowserCheckFailed(code);
}
export function localOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" && url.hostname === "127.0.0.1" && Boolean(url.port)
      && Number(url.port) > 0 && Number(url.port) <= 65535 && url.origin === value;
  } catch { return false; }
}

async function freePort(): Promise<number> {
  return new Promise((accept, reject) => {
    const server = net.createServer();
    server.once("error", () => reject(new BrowserCheckFailed("frontend-port")));
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => typeof address === "object" && address?.port ? accept(address.port) : reject(new BrowserCheckFailed("frontend-port")));
    });
  });
}
async function placeholder(): Promise<{ server: Server; origin: string }> {
  const server = createServer((_request, reply) => { reply.writeHead(503); reply.end(); });
  const port = await new Promise<number>((accept, reject) => {
    server.once("error", () => reject(new BrowserCheckFailed("placeholder-port")));
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      typeof address === "object" && address?.port ? accept(address.port) : reject(new BrowserCheckFailed("placeholder-port"));
    });
  });
  return { server, origin: `http://127.0.0.1:${port}` };
}
async function stop(child?: ChildProcess) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>(accept => {
    let done = false;
    const finish = () => { if (!done) { done = true; clearTimeout(timer); accept(); } };
    child.once("close", finish);
    try { process.kill(-child.pid!, "SIGTERM"); } catch { child.kill("SIGTERM"); }
    const timer = setTimeout(() => { try { process.kill(-child.pid!, "SIGKILL"); } catch { child.kill("SIGKILL"); } }, 4000);
  });
}
export function browserSourcePath(path: string): boolean {
  return !path.split(/[\\/]/).some(part => part === "node_modules" || part.startsWith(".next")
    || part.startsWith(".env") || part === "tsconfig.tsbuildinfo");
}
async function copiedApp(directory: string) {
  const clone = join(directory, "repository"), web = join(clone, "apps/web");
  await mkdir(join(clone, "packages"), { recursive: true });
  const copy = async (source: string, target: string) => cp(source, target, { recursive: true, filter: browserSourcePath });
  await copy(join(repository, "apps/web"), web);
  await copy(join(repository, "packages/shared"), join(clone, "packages/shared"));
  await cp(join(repository, "tsconfig.base.json"), join(clone, "tsconfig.base.json"));
  await symlink(join(repository, "node_modules"), join(clone, "node_modules"), "dir");
  await mkdir(join(web, "node_modules/@pc"), { recursive: true });
  for (const entry of await readdir(join(repository, "apps/web/node_modules"))) {
    if (entry === "@pc" || entry.startsWith(".")) continue;
    await symlink(await realpath(join(repository, "apps/web/node_modules", entry)), join(web, "node_modules", entry), "dir");
  }
  await symlink(join(clone, "packages/shared"), join(web, "node_modules/@pc/shared"), "dir");
  await symlink(join(repository, "packages/shared/node_modules"), join(clone, "packages/shared/node_modules"), "dir");
  return web;
}

/** Copy source before production build: Next's generated tsconfig/next-env and
 * build output never touch the user's running frontend. The API placeholder is
 * an owned loopback 503 server; Chromium maps it only to the disposable API.
 */
export async function withBrowserFrontend<T>(run: (frontend: BrowserFrontend) => Promise<T>, callerSignal?: AbortSignal): Promise<T> {
  const cancellation = new AbortController();
  const signal = callerSignal ? AbortSignal.any([callerSignal, cancellation.signal]) : cancellation.signal;
  signal.throwIfAborted();
  const directory = await realpath(await mkdtemp(join(tmpdir(), "pc-crowd-browser-app-")));
  let inert: Awaited<ReturnType<typeof placeholder>>;
  try { inert = await placeholder(); }
  catch (error) { await rm(directory, { recursive: true, force: true }); throw error; }
  let build: ChildProcess | undefined, server: ChildProcess | undefined;
  const interrupt = () => { void stop(build); void stop(server); };
  const onSignal = () => cancellation.abort();
  const emergency = () => {
    for (const child of [build, server]) if (child?.pid && child.exitCode === null && child.signalCode === null) {
      try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
    }
  };
  signal.addEventListener("abort", interrupt, { once: true });
  process.once("SIGINT", onSignal); process.once("SIGTERM", onSignal); process.once("exit", emergency);
  const env = { PATH: process.env.PATH, TMPDIR: directory, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
    NEXT_DIST_DIR: ".next-crowd-browser", NEXT_PUBLIC_API_URL: inert.origin };
  try {
    const web = await copiedApp(directory);
    signal.throwIfAborted();
    const next = require.resolve("next/dist/bin/next", { paths: [join(repository, "apps/web")] });
    console.error("Building an isolated production frontend…");
    await new Promise<void>((accept, reject) => {
      build = spawn(process.execPath, [next, "build", "--webpack"], { cwd: web, env, detached: true, stdio: "ignore" });
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return; done = true; clearTimeout(timer);
        ok ? accept() : reject(new BrowserCheckFailed("frontend-build"));
      };
      const timer = setTimeout(() => { void stop(build); finish(false); }, 180_000);
      build.once("error", () => finish(false)); build.once("close", code => finish(code === 0 && !signal?.aborted));
    });
    signal?.throwIfAborted();
    const port = await freePort(), origin = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
      cwd: web, env, detached: true, stdio: "ignore"
    });
    let failed = false; server.on("error", () => { failed = true; });
    const started = Date.now();
    for (;;) {
      signal?.throwIfAborted();
      browserCheck(!failed && server.exitCode === null && server.signalCode === null && Date.now() - started < 30_000, "frontend-start");
      try {
        const response = await fetch(origin, { redirect: "error", signal: AbortSignal.timeout(1000) });
        if (response.ok) break;
      } catch { /* Startup is bounded and the only target is our own server. */ }
      await new Promise(accept => setTimeout(accept, 100));
    }
    console.error("Isolated production frontend ready.");
    return await run({ origin, apiPlaceholderOrigin: inert.origin });
  } finally {
    await stop(build); await stop(server);
    await new Promise<void>(accept => inert.server.close(() => accept()));
    await rm(directory, { recursive: true, force: true });
    signal.removeEventListener("abort", interrupt);
    process.removeListener("SIGINT", onSignal); process.removeListener("SIGTERM", onSignal); process.removeListener("exit", emergency);
  }
}
