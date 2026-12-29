export const scenarios = ["mixed", "rush", "sustained", "network", "outage", "recovery", "browser"] as const;
export type Scenario = typeof scenarios[number];

export type Progress = {
  phase: string;
  finished?: number;
  total?: number;
  active?: number;
  peak?: number;
  accepted?: number;
  arrivals?: number;
  second?: number;
  votes?: number;
  requests?: number;
};

export type Run = {
  id: string;
  scenario: Scenario;
  status: "running" | "stopping" | "passed" | "failed" | "cancelled";
  startedAt: number;
  endedAt?: number;
  progress?: Progress;
  events?: Array<Progress & { ms: number }>;
  report?: object;
};

export type SimulationState = { enabled: boolean; run: Run | null };
