import type { DeliveryEvent, DeviceEvent } from "./feed-delivery";
import type { FundingEvent } from "./feed-funding";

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

/** Public contract and wallet addresses from this trial only. */
export type WalletDirectory = {
  chainId: number;
  addresses: string[];
  escrowAddresses: string[];
  treasuryAddress: string;
  tokenAddress: string;
};

export type WalletSnapshot = {
  balances: number[];
  held: number;
  treasury: number;
  block: number;
  tx?: string;
  signer?: number;
};

export type CivicEvent = {
  caseId: number;
  step: number;
  ts: number;
  /** Cumulative for this question only. */
  bonds: CivicBond[];
  /** Absolute points for the full review cast, indexed by account. */
  reputation: number[];
  wallet: WalletSnapshot;
  /** Server timestamps (ms) only on the first ruling and settlement respectively. */
  appealClosesAt?: number;
  settledAt?: number;
  /** Server deadlines and actual assignment times for reserve hearings (ms). */
  escalatesAt?: number;
  escalatedAt?: number;
  /** A single clock shared by all reserves. A timeout is distinct from a recusal. */
  councilAt?: number;
  councilAssignedAt?: number;
  timedOutJuror?: number;
  /** Immutable filing deadlines, assignment and terminal times from the review API (ms). */
  filedAt?: number;
  arbitrationAt?: number;
  refundAt?: number;
  arbitratorAssignedAt?: number;
  decidedAt?: number;
  /** Links the revised draft to the expiry receipt without exposing database identifiers. */
  resubmission?: {
    eligibleAt: number;
    expiryHash: string;
    attemptedAt?: number;
    submittedAt?: number;
    submissionHash?: string;
    queueCheckedAt?: number;
  };
  /** Three appointment proofs in council seat order. */
  panelSelections?: string[];
  /** Independently checked, cumulative, signed votes only. */
  councilBallot?: { ruling: "Upheld" | "Overturned"; upheld: number; overturned: number; hash: string };
  /** Announced once at the first successful funding check. */
  directory?: WalletDirectory;
  /** Selection, disclosure or ruling artifact for the corresponding appeal step. */
  evidence?: string;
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
  funding?: FundingEvent[];
  delivery?: DeliveryEvent[];
  devices?: DeviceEvent[];
  counts?: number[][];
};

export type FeedState = { enabled: boolean; run: FeedRun | null };
