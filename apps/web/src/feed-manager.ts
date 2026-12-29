import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { localRunnerResponse } from "./simulation-manager";
import type { FeedRun } from "./feed-types";

function launch(root: string) {
  const { PATH, HOME, TMPDIR, CROWD_PG_BIN } = process.env;
  return spawn(process.execPath, ["--import", "tsx", "scripts/crowd/feed.ts"], {
    cwd: root, shell: false, stdio: ["ignore", "ignore", "ignore", "ipc"],
    env: { PATH, HOME, TMPDIR, CROWD_PG_BIN, NODE_ENV: "test", NEXT_TELEMETRY_DISABLED: "1" }
  });
}

function index(value: unknown, limit: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < limit;
}

// Only fixed indices into fictional content are published. No arbitrary text,
// ballot choices, credentials, or API responses cross into the browser.
function logFor(run: FeedRun) {
  const voters = new Set<number>(), authors = new Set<number>(), lines = new Set<number>();
  const results: number[][] = [];
  const complete = () => voters.size === 300 && authors.size === 54;

  function append(message: unknown): boolean {
    if (!message || typeof message !== "object" || Array.isArray(message)) return false;
    const { kind, topic, person, line, counts } = message as Record<string, unknown>;
    if (!index(topic, 3)) return false;
    if (kind === "open") {
      if (run.opened.includes(topic)) return false;
      run.opened.push(topic);
      return true;
    }
    if (!run.opened.includes(topic)) return false;
    if (kind === "result") {
      if (!complete() || results[topic] || !Array.isArray(counts) || counts.length !== 3 ||
          !counts.every(n => index(n, 101)) || counts[0] + counts[1] + counts[2] !== 100) return false;
      results[topic] = [counts[0], counts[1], counts[2]];
      return true;
    }
    if (!index(person, 300) || person % 3 !== topic) return false;
    if (kind === "vote" && !voters.has(person)) {
      voters.add(person);
      run.events.push({ kind, topic, person, ts: Date.now() });
      return true;
    }
    if (kind === "comment" && index(line, 18) && !authors.has(person) && !lines.has(topic * 18 + line)) {
      authors.add(person);
      lines.add(topic * 18 + line);
      run.events.push({ kind, topic, person, line, ts: Date.now() });
      return true;
    }
    return false;
  }

  return { append, counts: () => complete() && results[0] && results[1] && results[2] ? results : undefined };
}

export class FeedManager {
  private current: FeedRun | null = null;
  private stopChild?: (failed: boolean) => void;

  constructor(private readonly startChild: (root: string) => ChildProcess = launch, private readonly timeoutMs = 5 * 60_000) {}

  read(query: URLSearchParams) {
    const run = this.current;
    if (!run) return null;
    const from = query.get("from");
    const offset = query.get("id") === run.id && from && /^\d{1,3}$/.test(from) && +from <= run.events.length ? +from : 0;
    return { ...run, offset, events: run.events.slice(offset) };
  }

  start(root: string) {
    if (this.stopChild) return false;
    const run: FeedRun = { id: randomUUID(), status: "running", startedAt: Date.now(), opened: [], offset: 0, events: [] };
    this.current = run;
    let child: ChildProcess;
    try { child = this.startChild(root); }
    catch { run.status = "failed"; return true; }

    const log = logFor(run);
    let failed = false;
    const stop = (error: boolean) => {
      if (run.status !== "running") return;
      failed ||= error;
      run.status = "stopping";
      // Wait for the worker to dispose of its database before reopening the slot.
      child.kill("SIGTERM");
    };
    this.stopChild = stop;
    const timer = setTimeout(() => stop(true), this.timeoutMs);
    timer.unref();
    child.on("message", message => {
      if (run.status === "running" && !log.append(message)) stop(true);
    });
    child.once("error", () => { failed = true; });
    child.once("close", code => {
      clearTimeout(timer);
      const counts = !failed && run.status === "running" && code === 0 ? log.counts() : undefined;
      if (counts) {
        run.counts = counts;
        run.status = "passed";
      } else run.status = !failed && run.status === "stopping" ? "cancelled" : "failed";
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

export function feedResponse(request: Request, manager: FeedManager, root?: string) {
  return localRunnerResponse(request, root, ["feed"], query => manager.read(query),
    cwd => manager.start(cwd), id => manager.cancel(id));
}
