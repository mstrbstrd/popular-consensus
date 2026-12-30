export type ReviewGroup = {
  id: string;
  name: string;
  role: "Owner" | "Moderator";
  enabled: boolean;
  rule: string;
  councilPartners?: { id: string; name: string; enabled: boolean; arbitrators?: number; delegates?: number }[];
  members: {
    id: string;
    displayName: string;
    moderator: boolean;
    appealJuror?: boolean;
    appealJurorRole?: "Primary" | "Reserve" | "Council" | "Arbitrator" | null;
  }[];
};

export type Submission = {
  id: string;
  communityId: string;
  communityName: string;
  title: string;
  body: string;
  audience: "Public" | "Followers" | "Members";
  status: "Pending" | "Published" | "Declined" | "Appealed" | "Upheld" | "Suggested" | "Redirected" | "Withdrawn";
  mine: boolean;
  canRedirect: boolean;
  rule: string;
  createdAt: string;
  reason: string | null;
  code: "Unserious" | "OffTopic" | "Other" | null;
  appeal?: {
    originalCode: NonNullable<Submission["code"]>;
    originalReason: string;
    reason: string;
    outcome: "Reopen" | "Uphold" | null;
    ruling: string | null;
  };
  practiceDeclinedBy?: ReviewGroup["role"];
  destinationId: string | null;
  destinationName: string | null;
  questionId: string | null;
  originalQuestionId?: string | null;
};

export type ReviewBoard = {
  groups: ReviewGroup[];
  submissions: Submission[];
  destinations: {id: string; name: string}[];
};
