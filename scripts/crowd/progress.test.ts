import { test } from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { connectProgress, progress, steps } from "./progress.ts";

// Exercise a real Node IPC channel without starting any service or database.
if (process.argv.includes("--progress-fixture")) {
  connectProgress();
  if (process.argv.includes("--disconnect")) {
    const waiting = setTimeout(() => { process.exitCode = 2; }, 5000);
    process.once("SIGTERM", () => {
      clearTimeout(waiting);
      progress("cleanup", { finished: 1 });
      process.exitCode = 0;
    });
  }
  const input = { finished: 3, total: 9, accepted: 2, active: -1, peak: 1.5, arrivals: Infinity,
    requests: NaN, second: "not a count", requestId: "private reference" };
  progress("visiting", input as unknown as Parameters<typeof progress>[1]);
  progress("arbitrary text" as Parameters<typeof progress>[0]);
  steps(6)("apiDown", 1, 60);
} else {
  async function observe(disconnect: boolean) {
    const child = fork(fileURLToPath(import.meta.url), ["--progress-fixture", ...(disconnect ? ["--disconnect"] : [])], {
      execArgv: ["--import", createRequire(import.meta.url).resolve("tsx")], stdio: ["ignore", "ignore", "ignore", "ipc"]
    });
    const messages: unknown[] = [];
    try {
      await new Promise<void>((resolve, reject) => {
        child.on("message", message => {
          messages.push(message);
          if (disconnect && messages.length === 2) child.disconnect();
        });
        child.once("error", reject);
        child.once("exit", code => code === 0 ? resolve() : reject(new Error("IPC fixture did not exit normally")));
      });
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    }
    return messages;
  }

  test("progress sends only fixed labels and safe aggregate counts without keeping the child alive", { timeout: 10_000 }, async () => {
    assert.deepEqual(await observe(false), [
      { type: "progress", phase: "Visitors are arriving", finished: 3, total: 9, accepted: 2 },
      { type: "progress", phase: "Trying to vote during the outage", finished: 1, total: 6, accepted: 60 }
    ]);
  });

  test("loss of the manager invokes the worker's ordinary SIGTERM cleanup safely", { timeout: 10_000 }, async () => {
    assert.equal((await observe(true)).length, 2);
  });
}
