export type FeedEvent = {
  kind: "vote" | "comment";
  person: number;
  topic: number;
  line?: number;
  ts: number;
};

export type FeedRun = {
  id: string;
  status: "running" | "stopping" | "cancelled" | "passed" | "failed";
  startedAt: number;
  opened: number[];
  /** Index of the first event returned. New observers always receive the full run. */
  offset: number;
  events: FeedEvent[];
  counts?: number[][];
};

export type FeedState = { enabled: boolean; run: FeedRun | null };
