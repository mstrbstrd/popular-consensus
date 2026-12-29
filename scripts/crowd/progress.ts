// IPC belongs to the local simulation UI. Normal CLI output and the final
// JSON report stay separate from this best-effort, aggregate-only stream.
import { phases } from "../../apps/web/src/simulation-phases.ts";

const fields = ["finished", "total", "active", "peak", "accepted", "arrivals", "second", "votes", "requests"] as const;
type Stats = Partial<Record<typeof fields[number], number>>;
type Phase = keyof typeof phases;

// CLI entry points opt in only when launched by a parent with an IPC channel.
// An unexpected manager shutdown follows the existing orderly sandbox abort.
// Do not let the channel or its disconnect listener keep a completed run alive.
export function connectProgress() {
  if (!process.send) return;
  if (!process.connected) throw new Error("Simulation manager unavailable");
  process.once("disconnect", () => {
    process.exitCode = 1;
    process.emit("SIGTERM", "SIGTERM");
  });
  process.channel?.unref();
}

export function progress(phase: Phase, stats: Stats = {}) {
  if (!process.connected || !process.send || !Object.hasOwn(phases, phase)) return;
  const message: Stats & { type: "progress"; phase: string } = { type: "progress", phase: phases[phase] };
  for (const key of fields) {
    const count = stats[key];
    if (typeof count === "number" && Number.isSafeInteger(count) && count >= 0) message[key] = count;
  }
  // A disconnect can race the check above. Neither an IPC exception nor its
  // asynchronous error may escape and short-circuit the sandbox's cleanup.
  try { process.send(message, () => {}); } catch { /* disconnected */ }
}

// Specialist scenarios advance by completed steps, not participant visits.
export function steps(total: number) {
  return (phase: Phase, finished: number, accepted: number) => progress(phase, { finished, total, accepted });
}
