import { performance } from "node:perf_hooks";

export function latency(samples: number[]) {
  const times = [...samples].sort((a, b) => a - b);
  const at = (p: number) => Math.round(times[Math.ceil(p * times.length) - 1]);
  return { p50: at(.5), p95: at(.95), p99: at(.99), max: at(1) };
}

export const timeoutMs = 10_000;
export class CheckFailed extends Error {}
export function check(value: unknown, name: string): asserts value {
  if (!value) throw new CheckFailed(name);
}

// Aggregate by fixed operation names only. Never interpolate request data, paths or errors into the report.
type Observe = (label: string, startMs: number, durationMs: number, ok: boolean) => void;
export function measure(origin: string, stop?: AbortSignal, observe?: Observe) {
  check(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin), "local-origin");
  const started = performance.now();
  let active = 0, peak = 0, attempts = 0, unexpected = 0;
  const ops = new Map<string, { times: number[]; statuses: Record<string, number> }>();
  const perSecond: number[] = [];

  async function request(label: string, path: string, body?: unknown, expectedConflict = false) {
    stop?.throwIfAborted();
    const url = new URL(path, origin);
    check(path.startsWith("/") && url.origin === origin, "local-path");
    const sample = ops.get(label) ?? { times: [] as number[], statuses: {} as Record<string, number> };
    ops.set(label, sample);
    const start = performance.now();
    peak = Math.max(peak, ++active);
    attempts++;
    const second = Math.floor((start - started) / 1000);
    while (perSecond.length <= second) perSecond.push(0);
    perSecond[second]++;
    let status = "transport", ok = false;
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = stop ? AbortSignal.any([stop, timeout]) : timeout;
    try {
      const response = await fetch(url, {
        method: body === undefined ? "GET" : "POST", signal, redirect: "error",
        ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } })
      });
      status = String(response.status);
      const result = await response.json();
      check(expectedConflict ? response.status === 409 : response.ok, "http-" + label);
      if (/\/(vote|submission-status)$/.test(path) || path.startsWith("/demo/help-requests")) {
        check(response.headers.get("cache-control")?.includes("no-store"), "cache-" + label);
      }
      ok = true;
      return result;
    } catch (error) {
      if (timeout.aborted) status = "timeout";
      if (error instanceof CheckFailed) throw error;
      throw new CheckFailed("request-" + label);
    } finally {
      active--;
      if (!ok) unexpected++;
      const duration = performance.now() - start;
      sample.times.push(duration);
      observe?.(label, start - started, duration, ok);
      sample.statuses[status] = (sample.statuses[status] ?? 0) + 1;
    }
  }

  function report() {
    const elapsed = performance.now() - started;
    return {
      elapsedMs: Math.round(elapsed), attempts, unexpected, clientPeakRequests: peak,
      requestsPerSecond: +(attempts * 1000 / elapsed).toFixed(1), startsPerSecond: perSecond,
      operations: Object.fromEntries([...ops].map(([name, { times, statuses }]) =>
        [name, { attempts: times.length, statuses, ms: latency(times) }]))
    };
  }
  return { request, report, started };
}
