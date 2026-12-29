// Disposable local load sandbox. Never reads a caller's database/API URL or
// starts, resets, seeds or stops an existing PostgreSQL cluster.
import { spawn, fork, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { access, chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const repository = fileURLToPath(new URL("../../", import.meta.url));
const unavailable = () => new Error("The disposable crowd sandbox could not complete startup.");

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = net.createServer();
    socket.once("error", () => reject(unavailable()));
    socket.listen(0, "127.0.0.1", () => {
      const address = socket.address();
      const port = address && typeof address !== "string" ? address.port : 0;
      socket.close(error => error || !port ? reject(unavailable()) : resolve(port));
    });
  });
}

function running(child?: ChildProcess): child is ChildProcess {
  return Boolean(child?.pid && child.exitCode === null && child.signalCode === null);
}

function signalGroup(child: ChildProcess, signal: NodeJS.Signals) {
  if (!running(child)) return;
  try { process.kill(-child.pid!, signal); } catch { try { child.kill(signal); } catch { /* Already stopped. */ } }
}

async function stop(child: ChildProcess | undefined, postgres = false): Promise<void> {
  if (!running(child)) return;
  await new Promise<void>((resolve, reject) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(escalate); clearTimeout(deadline);
      child.removeListener("exit", finish); child.removeListener("close", finish);
      resolve();
    };
    child.once("exit", finish); child.once("close", finish);
    const escalate = setTimeout(() => {
      if (postgres) child.kill("SIGQUIT");
      else signalGroup(child, "SIGKILL");
    }, 4000);
    const deadline = setTimeout(() => {
      if (done) return;
      done = true;
      child.removeListener("exit", finish); child.removeListener("close", finish);
      reject(new Error("An owned crowd sandbox process could not be stopped."));
    }, 12_000);
    // PostgreSQL fast/immediate shutdown relays termination to its own backends.
    // Never SIGKILL a postmaster and leave its backends behind.
    if (postgres) child.kill("SIGINT");
    else signalGroup(child, "SIGTERM");
    if (!running(child)) finish();
  });
}

export async function withSandbox<T>(run: (origin: string, signal: AbortSignal) => Promise<T>): Promise<T> {
  if (typeof run !== "function") throw unavailable();
  const configuredBin = process.env.CROWD_PG_BIN ?? "/opt/homebrew/opt/postgresql@17/bin";
  if (!isAbsolute(configuredBin)) throw unavailable();
  const pgBin = await realpath(configuredBin).catch(() => { throw unavailable(); });
  for (const command of ["initdb", "postgres", "createdb"]) await access(join(pgBin, command), constants.X_OK).catch(() => { throw unavailable(); });
  const directory = await realpath(await mkdtemp(join(tmpdir(), "pc-crowd-sandbox-")));
  await chmod(directory, 0o700);
  const data = join(directory, "postgres");
  const artifacts = join(directory, "artifacts");
  const passwordFile = join(directory, "password");
  const abort = new AbortController();
  const commands = new Set<ChildProcess>();
  let database: ChildProcess | undefined, api: ChildProcess | undefined;
  let cleanup: Promise<void> | undefined;
  const interrupt = () => abort.abort();
  const emergency = () => {
    if (running(api)) signalGroup(api, "SIGTERM");
    if (running(database)) database.kill("SIGQUIT");
    for (const child of commands) signalGroup(child, "SIGKILL");
  };
  process.once("SIGINT", interrupt); process.once("SIGTERM", interrupt); process.once("exit", emergency);
  const checkAbort = () => { if (abort.signal.aborted) throw new Error("Crowd sandbox interrupted."); };
  const env: NodeJS.ProcessEnv = {
    PATH: `${pgBin}:/usr/bin:/bin:/usr/sbin:/sbin`, LANG: "C", LC_ALL: "C", TZ: "UTC", TMPDIR: directory,
    CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1", PRISMA_GENERATE_SKIP_AUTOINSTALL: "true"
  };
  const command = (file: string, args: string[], environment = env) => new Promise<void>((resolve, reject) => {
    checkAbort();
    const child = spawn(file, args, { cwd: repository, env: environment, detached: true, stdio: "ignore" });
    commands.add(child);
    let failed = false, done = false;
    const onAbort = () => { failed = true; signalGroup(child, "SIGKILL"); };
    const timer = setTimeout(onAbort, 60_000);
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer); abort.signal.removeEventListener("abort", onAbort); commands.delete(child);
      code === 0 && !failed ? resolve() : reject(unavailable());
    };
    child.once("error", () => { failed = true; if (!child.pid) finish(null); });
    child.once("close", finish);
    abort.signal.addEventListener("abort", onAbort, { once: true });
    if (abort.signal.aborted) onAbort();
  });
  const dispose = () => {
    cleanup ??= (async () => {
      for (const child of commands) signalGroup(child, "SIGKILL");
      await Promise.all([...commands].map(child => stop(child)));
      await stop(api);
      await stop(database, true);
      await rm(directory, { recursive: true, force: true });
    })();
    return cleanup;
  };
  try {
    const username = `crowd_${randomBytes(10).toString("hex")}`;
    const password = randomBytes(32).toString("hex");
    await writeFile(passwordFile, `${password}\n`, { flag: "wx", mode: 0o600 });
    await command(join(pgBin, "initdb"), ["-D", data, "--username", username, "--pwfile", passwordFile,
      "--auth-host=scram-sha-256", "--auth-local=scram-sha-256", "--no-locale", "--encoding=UTF8"]);
    await rm(passwordFile);
    const port = await freePort();
    await writeFile(join(data, "postgresql.auto.conf"), [
      "listen_addresses = '127.0.0.1'", `port = ${port}`, "unix_socket_directories = ''", "max_connections = 100",
      "shared_buffers = '32MB'", "logging_collector = off", "log_statement = 'none'", "log_min_messages = 'panic'", "log_min_error_statement = 'panic'"
    ].join("\n") + "\n", { mode: 0o600 });
    checkAbort();
    database = spawn(join(pgBin, "postgres"), ["-D", data], { cwd: directory, env, stdio: "ignore" });
    let databaseFailed = false;
    database.on("error", () => { databaseFailed = true; });
    const started = Date.now();
    const canonicalData = await realpath(data);
    for (;;) {
      checkAbort();
      if (databaseFailed || !running(database) || Date.now() - started > 20_000) throw unavailable();
      const pidFile = await readFile(join(data, "postmaster.pid"), "utf8").catch(() => "");
      const lines = pidFile.trim().split("\n");
      if (lines[0] === String(database.pid) && lines[1] === canonicalData && lines[3] === String(port) && lines[7]?.trim() === "ready") break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    await command(join(pgBin, "createdb"), ["--host", "127.0.0.1", "--port", String(port), "--username", username, "--no-password", "crowd"], { ...env, PGPASSWORD: password });
    const databaseUrl = `postgresql://${username}:${password}@127.0.0.1:${port}/crowd?schema=public&connection_limit=32&pool_timeout=30`;
    await command(process.execPath, [require.resolve("prisma/build/index.js"), "db", "push", "--skip-generate", "--schema", join(repository, "packages/db/prisma/schema.prisma")], { ...env, DATABASE_URL: databaseUrl });
    await mkdir(artifacts, { mode: 0o700 });
    checkAbort();
    api = fork(fileURLToPath(new URL("./server.ts", import.meta.url)), [], {
      cwd: directory, detached: true, execArgv: ["--import", require.resolve("tsx")], stdio: ["ignore", "ignore", "ignore", "ipc"],
      env: { ...env, DATABASE_URL: databaseUrl, ARTIFACT_DIR: artifacts, NODE_ENV: "test", PC_DEV_MODE: "true", PC_DEMO_MODE: "true",
        PC_REQUIRE_AUTH: "false", PC_SECURE_AUTH_COOKIES: "false", PC_LOCAL_DEPLOYMENT_FILE: join(directory, "no-deployment.json"), PC_CROWD_SANDBOX: "true" }
    });
    const origin = await new Promise<string>((resolve, reject) => {
      const child = api!;
      let settled = false;
      const finish = (value?: string) => {
        if (settled) return;
        settled = true; clearTimeout(timer); abort.signal.removeEventListener("abort", onAbort);
        child.removeListener("message", message); child.removeListener("exit", failure);
        value ? resolve(value) : reject(unavailable());
      };
      const failure = () => finish();
      const onAbort = () => finish();
      const message = (value: unknown) => {
        const result = value as { type?: string; port?: number };
        if (result?.type === "ready" && Number.isSafeInteger(result.port) && result.port! > 0 && result.port! <= 65535) finish(`http://127.0.0.1:${result.port}`);
        else finish();
      };
      const timer = setTimeout(failure, 30_000);
      child.on("error", failure); child.once("exit", failure); child.once("message", message);
      abort.signal.addEventListener("abort", onAbort, { once: true });
      if (abort.signal.aborted) finish();
    });
    checkAbort();
    const health = await fetch(`${origin}/health`, { signal: AbortSignal.timeout(5000) });
    if (!health.ok || (await health.json() as { ok?: boolean }).ok !== true) throw unavailable();
    return await new Promise<T>((resolve, reject) => {
      const onAbort = () => reject(new Error("Crowd sandbox interrupted."));
      abort.signal.addEventListener("abort", onAbort, { once: true });
      Promise.resolve().then(() => { checkAbort(); return run(origin, abort.signal); }).then(resolve, reject).finally(() => abort.signal.removeEventListener("abort", onAbort));
    });
  } finally {
    try { await dispose(); }
    finally { process.removeListener("SIGINT", interrupt); process.removeListener("SIGTERM", interrupt); process.removeListener("exit", emergency); }
  }
}
