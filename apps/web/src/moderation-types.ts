export type ReviewGroup = {
  id: string;
  name: string;
  role: "Owner" | "Moderator";
  enabled: boolean;
  rule: string;
  members: { id: string; displayName: string; moderator: boolean }[];
};

export type Submission = {
  id: string;
  communityId: string;
  communityName: string;
  title: string;
  body: string;
  audience: "Public" | "Followers" | "Members";
  status: "Pending" | "Published" | "Declined" | "Suggested" | "Redirected" | "Withdrawn";
  mine: boolean;
  canRedirect: boolean;
  rule: string;
  createdAt: string;
  reason: string | null;
  code: "Unserious" | "OffTopic" | "Other" | null;
  destinationId: string | null;
  destinationName: string | null;
  questionId: string | null;
};

export type ReviewBoard = {
  groups: ReviewGroup[];
  submissions: Submission[];
  destinations: {id: string; name: string}[];
};
