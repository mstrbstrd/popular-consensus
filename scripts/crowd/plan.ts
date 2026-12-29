export type Config = { users: number; profile: "mixed" | "rush"; seed: number };

export function options(args: string[]): Config {
  const config: Config = { users: 300, profile: "mixed", seed: 42 };
  const seen = new Set<string>();
  for (let i = 0; i < args.length; i += 2) {
    const [key, value] = args.slice(i, i + 2);
    if (!value || seen.has(key)) throw new Error("Invalid argument");
    seen.add(key);
    if (key === "--profile" && (value === "mixed" || value === "rush")) config.profile = value;
    else if (key === "--users" && /^\d+$/.test(value) && +value >= 20 && +value <= 600) config.users = +value;
    else if (key === "--seed" && /^\d+$/.test(value) && +value <= 0xffffffff) config.seed = +value;
    else throw new Error("Invalid argument");
  }
  return config;
}

export function makePlan({ users, profile, seed }: Config) {
  // Reproduce the mix, order and pauses. Never use the schedule generator for credentials.
  function pick(limit: number) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * limit);
  }
  const rush = profile === "rush";
  const people = Array.from({ length: users }, (_, id) => {
    const slot = id % 20;
    const role = rush || slot < 15 ? "vote" : slot < 18 ? "browse" : slot === 18 ? "help" : "late";
    const action = slot === 0 ? "double" : slot < 3 ? "retry" : slot === 3 ? "change" : "once";
    const draw = pick(100);
    return {
      id, role, action, choice: draw < 53 ? 0 : draw < 90 ? 1 : 2,
      returning: rush || pick(2) === 1,
      arriveMs: rush ? 0 : pick(8000),
      readMs: rush ? 0 : 1000 + pick(5000),
      decideMs: rush ? 0 : 1500 + pick(7500),
      checkMs: 300 + pick(1800),
      revisit: pick(4) === 0
    } as const;
  });
  for (let i = people.length - 1; i > 0; i--) {
    const other = pick(i + 1);
    [people[i], people[other]] = [people[other], people[i]];
  }
  return people;
}
export type Person = ReturnType<typeof makePlan>[number];

export function plannedCounts(people: readonly Person[]) {
  const counts = [0, 0, 0];
  for (const person of people) if (person.role === "vote") counts[person.choice]++;
  return counts;
}

// A matching turnout alone could hide a swapped answer or a missing acceptance.
export function audit(accepted: readonly string[], events: unknown, expected: number[], actual: number[]) {
  const commitments = new Set(accepted);
  const remaining = new Set(accepted);
  const unique = commitments.size === accepted.length && commitments.size === expected.reduce((a, b) => a + b, 0);
  const matchingHistory = Array.isArray(events) && events.filter(e => e?.eventType === "BallotAccepted")
    .every(e => remaining.delete(e.newHash)) && remaining.size === 0;
  const matchingTotals = expected.length === actual.length && expected.every((n, i) => actual[i] === n);
  return { unique, matchingHistory, matchingTotals };
}
