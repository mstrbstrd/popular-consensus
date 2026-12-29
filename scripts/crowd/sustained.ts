import { setTimeout as pause } from "node:timers/promises";
import { latency } from "./metrics.ts";
import { makePlan, type Person } from "./plan.ts";

export type Sustained = { profile: "sustained"; seconds: number; rate: number; users: number; seed: number };

export function sustainedOptions(args: string[]): Sustained {
  const fields = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i], value = args[i+1];
    if (!["--profile", "--seconds", "--rate", "--seed"].includes(key) || !value || fields.has(key)) throw new Error("Invalid option");
    fields.set(key, value);
  }
  function integer(key: string, defaultValue: number, min: number, max: number) {
    const raw = fields.get(key) ?? String(defaultValue);
    if (!/^\d+$/.test(raw) || +raw < min || +raw > max) throw new Error("Invalid number");
    return +raw;
  }
  const seconds = integer("--seconds", 180, 15, 300);
  const rate = integer("--rate", 30, 5, 40);
  const seed = integer("--seed", 42, 0, 0xffffffff);
  if (fields.get("--profile") !== "sustained" || seconds % 15) throw new Error("Invalid profile or interval");
  return { profile: "sustained", seconds, rate, users: seconds * rate, seed };
}

export function schedule(config: Sustained): Person[] {
  // Keep the mixed roles and think times. Each arrival has its own preassigned
  // slot independent of how quickly the preceding visitors get a response.
  return makePlan({ ...config, profile: "mixed" }).map((person, i) => ({
    ...person, arriveMs: Math.floor((i + person.arriveMs / 8000) * 1000 / config.rate)
  }));
}

export async function drive(people: Person[], start: number, signal: AbortSignal, visit: (person: Person) => Promise<void>) {
  const pending = new Set<Promise<void>>();
  let failure: { cause: unknown } | undefined;
  let skipped = 0;
  try {
    for (const person of people) {
      const wait = start + person.arriveMs - performance.now();
      if (wait > 0) await pause(Math.ceil(wait), undefined, { signal });
      signal.throwIfAborted();
      // Do not replay a backlog as an unscheduled burst. Any skip fails the trial.
      if (pending.size >= 600 || performance.now() - start - person.arriveMs >= 1000) {
        skipped++;
        continue;
      }
      // A failed visit may leave the set before the next arrival. Handle its
      // rejection immediately and surface it after the active visits settle.
      const job = visit(person).catch(cause => { failure ??= { cause }; }).finally(() => pending.delete(job));
      pending.add(job);
    }
  } finally { await Promise.all(pending); }
  if (failure) throw failure.cause;
  return skipped;
}

export function windows(config: Sustained) {
  const empty = () => ({ visits: 0, peakSessions: 0, calls: 0, unexpected: 0, votes: [] as number[] });
  const rows = Array.from({ length: config.seconds / 15 }, empty);
  const drain = empty();
  const row = (ms: number) => rows[Math.floor(ms / 15_000)] ?? drain;
  const summarize = ({ votes, ...counts }: ReturnType<typeof empty>) => ({
    ...counts, voteAttempts: votes.length, voteP95Ms: votes.length ? latency(votes).p95 : null
  });
  return {
    arrive(ms: number, active: number) {
      const bucket = row(ms);
      bucket.visits++;
      bucket.peakSessions = Math.max(active, bucket.peakSessions);
    },
    observe(label: string, startMs: number, duration: number, ok: boolean) {
      const bucket = row(startMs);
      bucket.calls++;
      if (!ok) bucket.unexpected++;
      if (label === "vote") bucket.votes.push(duration);
    },
    report() {
      return {
        sustained: rows.every(w => w.visits >= .95 * 15 * config.rate && w.votes.length && w.unexpected === 0)
          && rows.reduce((n, w) => n + w.visits, drain.visits) === config.users && !drain.unexpected,
        intervals: rows.map((w, i) => ({ startSeconds: 15 * i, ...summarize(w) })),
        drain: summarize(drain)
      };
    }
  };
}
