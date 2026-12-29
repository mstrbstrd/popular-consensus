import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";
import { scenarios, type Progress, type Run, type Scenario } from "./simulation-types";
import { phases } from "./simulation-phases";

// The browser can choose a preset. The command, arguments, working directory
// and environment are all selected by the local launcher and this module.
const commands: Record<Scenario, string[]> = {
  mixed: ["run.ts", "--profile", "mixed", "--users", "300", "--seed", "42"],
  rush: ["run.ts", "--profile", "rush", "--users", "500", "--seed", "42"],
  sustained: ["run.ts", "--profile", "sustained", "--rate", "35", "--seconds", "300", "--seed", "73"],
  network: ["network.ts"],
  outage: ["outage.ts"],
  recovery: ["recovery.ts"],
  browser: ["browser.ts"]
};

function launch(root: string, scenario: Scenario): ChildProcess {
  const [file, ...args] = commands[scenario];
  const { PATH, HOME, TMPDIR, CROWD_PG_BIN, PLAYWRIGHT_BROWSERS_PATH } = process.env;
  return spawn(process.execPath, ["--import", "tsx", "scripts/crowd/" + file, ...args], {
    cwd: root, shell: false, stdio: ["ignore", "pipe", "ignore", "ipc"],
    env: { PATH, HOME, TMPDIR, CROWD_PG_BIN, PLAYWRIGHT_BROWSERS_PATH, NODE_ENV: "test", NEXT_TELEMETRY_DISABLED: "1" }
  });
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const phaseLabels = new Set<string>(Object.values(phases));
function readProgress(message: unknown): Progress | undefined {
  if (!record(message) || message.type !== "progress" ||
      typeof message.phase !== "string" || !phaseLabels.has(message.phase)) return;
  const progress: Progress = { phase: message.phase };
  for (const key of ["finished", "total", "active", "peak", "accepted", "arrivals", "second", "votes", "requests"] as const) {
    const value = message[key];
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return;
    progress[key] = value;
  }
  return progress;
}

// Only successful aggregate reports leave the process. Omit CLI-only prose
// and source pins, and reject unexpected text or sensitive fields at any depth.
const labels = new Set([
  "pc-local-crowd-v1", "pc-local-network-v1", "pc-local-service-outage-v1", "pc-local-recovery-v1", "crowd-browser-report-v1",
  "mixed", "rush", "sustained", "support", "oppose", "abstain", "AcceptedHere", "Unconfirmed",
  "cutBeforeDelivery", "cutAfterCommit", "timeoutAfterCommit", "TimedOut", "Disconnected", "transport", "http",
  "OrdinarySetupStatusRecoveryAndReadRequests", "Passed", "baseline-and-pressure", "IsolatedProductionBuild", "Chromium",
  "desktop", "phone", "baseline", "pressure", "normal", "lost", "malformed",
  "account", "pass", "vote", "status", "feed", "detail", "discussion", "help", "helpStatus", "changed", "retry", "double"
]);
function readReport(source: string, scenario: Scenario): object | undefined {
  try {
    const value: unknown = JSON.parse(source);
    if (!record(value)) return;
    for (const key of ["limitations", "limits", "baseline"]) delete value[key];
    JSON.stringify(value, (key, item) => {
      if (/^(?:__proto__|constructor|prototype|credentialId|credentialSecret|requestId|capability|ballotCommitment|nullifier|password|token|secret)$/i.test(key)
          || (typeof item === "string" && !labels.has(item))) throw new Error();
      return item;
    });
    if (scenario === "browser") {
      if (value.schemaVersion === "crowd-browser-report-v1" && value.status === "Passed" &&
          value.mode === "baseline-and-pressure" && Array.isArray(value.visits) && value.visits.length === 6 &&
          record(value.correctness) && value.correctness.matchingHistory === true && value.correctness.storedOnce === true) return value;
      return;
    }
    if (value.passed !== true || !record(value.tally) || !record(value.stored) || !record(value.checks) ||
        value.checks.matchingHistory !== true || value.checks.matchingTotals !== true) return;
    if (scenario === "network" && value.schema === "pc-local-network-v1" && value.localLoopbackOnly === true) return value;
    if (scenario === "outage" && value.schema === "pc-local-service-outage-v1" && value.cleanupCompleted === true) return value;
    if (scenario === "recovery" && value.schema === "pc-local-recovery-v1" && value.localLoopbackOnly === true) return value;
    if (value.schema === "pc-local-crowd-v1" && value.localDemoOnly === true && record(value.config) &&
        value.config.profile === scenario && ["mixed", "rush", "sustained"].includes(scenario)) return value;
  } catch { /* Parsing failures never send child output or stack traces to the page. */ }
}

export class SimulationManager {
  private current: Run | null = null;
  private stopChild?: (timeout: boolean) => void;

  constructor(private readonly startChild = launch, private readonly timeoutMs = 10 * 60_000) {}

  get run() { return this.current; }

  start(root: string, scenario: Scenario) {
    if (this.stopChild) return false;
    const run: Run = { id: randomUUID(), scenario, startedAt: Date.now(), status: "running" };
    this.current = run;
    let child: ChildProcess;
    try { child = this.startChild(root, scenario); }
    catch {
      this.current = { ...run, status: "failed", endedAt: Date.now() };
      return true;
    }
    let output = "", failed = false, stopping = false;
    const stop = (timeout: boolean) => {
      if (stopping) return;
      stopping = true;
      failed ||= timeout;
      run.status = "stopping";
      // Let the CLI stop its own PostgreSQL, API and frontend children.
      // Hold the single-run slot until their parent has actually closed.
      child.kill("SIGTERM");
    };
    this.stopChild = stop;
    const timer = setTimeout(() => stop(true), this.timeoutMs);
    timer.unref();
    child.on("message", message => {
      const progress = readProgress(message);
      if (stopping || !progress) return;
      // Preserve short-lived transitions that can pass between browser polls.
      if (!["mixed", "rush", "sustained"].includes(scenario) && progress.phase !== run.progress?.phase) {
        run.events = [...(run.events ?? []).slice(-31), { ...progress, ms: Math.max(0, Date.now() - run.startedAt) }];
      }
      run.progress = progress;
    });
    child.once("error", () => { failed = true; });
    child.stdout?.setEncoding("utf8").on("data", (chunk: string) => {
      if (stopping) return;
      if (output.length + chunk.length > 128 * 1024) return stop(true);
      output += chunk;
    });
    child.once("close", code => {
      clearTimeout(timer);
      const report = !stopping && !failed && code === 0 ? readReport(output, scenario) : undefined;
      const status = report ? "passed" : stopping && !failed ? "cancelled" : "failed";
      this.current = { ...run, endedAt: Date.now(), status, report };
      this.stopChild = undefined;
    });
    return true;
  }

  cancel(id: string) {
    if (!this.stopChild || this.current?.id !== id || this.current.status !== "running") return false;
    this.stopChild(false);
    return true;
  }
}

async function body(request: Request): Promise<Record<string, unknown> | undefined> {
  const reader = request.body?.getReader();
  if (!reader) return;
  try {
    let source = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (source.length + value.byteLength > 128) { await reader.cancel(); return; }
      source += Buffer.from(value).toString("utf8");
    }
    const value: unknown = JSON.parse(source);
    if (record(value) && Object.keys(value).length === 1) return value;
  } catch { /* Do not echo malformed inputs. */ }
}

// Both simulation endpoints use the same loopback, launcher and mutation
// checks. A read can only return a snapshot of a run, never start a process.
export async function localRunnerResponse<T, S extends string>(
  request: Request, root: string | undefined, presets: readonly S[],
  read: (query: URLSearchParams) => T | null,
  start: (root: string, scenario: S) => boolean,
  cancel: (id: string) => boolean
) {
  const { headers, method } = request;
  const host = headers.get("host") ?? "";
  const url = new URL(request.url);
  const origin = headers.get("origin");
  const local = /^(?:localhost|127\.0\.0\.1):300[01]$/.test(host) && host.endsWith(":" + url.port)
    && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  const enabled = local && !!root && isAbsolute(root);
  const respond = (status: number, visible = true) => Response.json({
    enabled: visible && enabled, run: visible && enabled ? read(url.searchParams) : null
  }, { status, headers: { "Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-origin" } });
  if (!local || (origin !== null && origin !== "http://" + host)) return respond(403, false);
  if (method === "GET") return respond(200);
  if (!enabled || !root || origin !== "http://" + host || headers.get("x-pc-simulation") !== "1" ||
      headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" ||
      (headers.has("sec-fetch-site") && headers.get("sec-fetch-site") !== "same-origin")) return respond(403, false);
  if (url.search) return respond(400);
  const input = await body(request);
  const preset = presets.find(name => name === input?.scenario);
  if (method === "POST" && preset !== undefined) return respond(start(root, preset) ? 202 : 409);
  if (method === "DELETE" && typeof input?.id === "string") return respond(cancel(input.id) ? 202 : 409);
  return respond(400);
}

export function simulationResponse(request: Request, manager: SimulationManager, root?: string) {
  return localRunnerResponse(request, root, scenarios, () => manager.run,
    (cwd, scenario) => manager.start(cwd, scenario), id => manager.cancel(id));
}
