export type FeedEvent = {
  kind: "vote" | "comment";
  person: number;
  topic: number;
  line?: number;
  ts: number;
};

export type CivicBond = {
  account: number;
  type: "Proposal" | "Challenge" | "Appeal";
  amount: number;
  refunded: number;
  slashed: number;
  reward: number;
  treasury: number;
};

export type CivicEvent = {
  caseId: number;
  step: number;
  ts: number;
  /** Cumulative for this question only. */
  bonds: CivicBond[];
  /** Absolute points for the full review cast, indexed by account. */
  reputation: number[];
};

export type FeedRun = {
  id: string;
  status: "running" | "stopping" | "cancelled" | "passed" | "failed";
  startedAt: number;
  opened: number[];
  /** Index of the first event returned. New observers always receive the full run. */
  offset: number;
  events: FeedEvent[];
  civicOffset?: number;
  civic?: CivicEvent[];
  counts?: number[][];
};

export type FeedState = { enabled: boolean; run: FeedRun | null };
