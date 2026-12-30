// Only rehearsal milestones cross the worker boundary. Never accept an envelope,
// account, conversation identifier, message text or key as a spectator event.
export const deviceSteps = ["registered", "linked", "distributed", "retired", "revoked", "refused", "recovered", "resumed"] as const;
export type DeviceEvent = { stage: typeof deviceSteps[number]; ts: number };

export function appendDevice(log: DeviceEvent[], input: Record<string, unknown>, startedAt: number) {
  const { stage, ts } = input;
  const next = deviceSteps[log.length];
  if (!next || input.kind !== "device" || stage !== next || Object.keys(input).length !== 3 ||
      typeof ts !== "number" || !Number.isSafeInteger(ts) || ts < (log.at(-1)?.ts ?? startedAt) || ts > Date.now()) return false;
  log.push({ stage: next, ts });
  return true;
}

export const deliverySteps = ["paired", "away", "short", "capped", "missed", "opened", "cleared"] as const;
export type DeliveryEvent = { stage: typeof deliverySteps[number]; ts: number };
export const demoTimers = { short: 8000, capped: 20000 };

export function appendDelivery(log: DeliveryEvent[], input: Record<string, unknown>, startedAt: number) {
  const { stage, ts } = input;
  const next = deliverySteps[log.length];
  if (!next || input.kind !== "delivery" || stage !== next || Object.keys(input).length !== 3 ||
      typeof ts !== "number" || !Number.isSafeInteger(ts) || ts < (log.at(-1)?.ts ?? startedAt) || ts > Date.now()) return false;
  if (next === "capped" && ts >= log[2].ts + demoTimers.short) return false;
  if (next === "missed" && ts < log[2].ts + demoTimers.short) return false;
  if ((next === "missed" || next === "opened") && ts >= log[3].ts + demoTimers.capped) return false;
  if (next === "cleared" && ts < log[3].ts + demoTimers.capped) return false;
  log.push({ stage: next, ts });
  return true;
}
