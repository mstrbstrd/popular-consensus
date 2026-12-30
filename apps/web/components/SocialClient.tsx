"use client";

import { readSubmission, submissionRequest, type DemoSubmissionStatus } from "./demo-submission";
import { DemoBallot, DemoVoteNotice, resultActionError, resultActionHint, useDemoDeadline } from "./DemoBallot";
import { HelpRequest } from "./HelpRequest";
import { fundingDeadline, PollFunding, releaseFirst, type FundingCheck, type FundingReview } from "./PollFunding";
import { SettlementPanel, type ReviewChallenge, awaitingSettlement, expiredAppeal } from "./SettlementPanel";
import { QuestionRenewal, type Resubmission } from "./QuestionRenewal";
import { BondedAppeal } from "./BondedAppeal";
import { FeedActivity, FeedControls, FeedPosts, useFeedSimulation } from "./FeedSimulation";
import "./profile-reputation.css";
import { BadgePreview, ProfileBadges } from "./ProfileBadges";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import {
  BuiltInAnswerSchemas,
  type BallotResponse,
  type ProfileBadge,
  type DataUnionAccessGrant,
  type DataUnionBuyer,
  type DataUnionClaim,
  type DataUnionConsent,
  type DataUnionPolicy,
  type DataUnionProduct,
  type DataUnionSettlement
} from "@pc/shared";
import {
  Archive,
  ArrowLeft,
  Award,
  BadgeCheck,
  BarChart3,
  Bell,
  MessagesSquare,
  CheckCircle2,
  ChevronDown,
  CircleDollarSign,
  ClipboardCheck,
  FileText,
  Flag,
  Heart,
  KeyRound,
  LogIn,
  MessageCircle,
  PauseCircle,
  Plus,
  Power,
  Rss,
  Send,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserRound,
  UsersRound,
  Vote,
  Wallet,
  X
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { IconLabel, IconOnly } from "./IconLabel";
import {
  publicAuthorityLabel,
  publicDiscussionLabel,
  publicPollStatus,
  publicQuestionStatus,
  publicRoleLabel,
  siteCopy,
  splitCamel
} from "./copy";

type UserAccount = {
  id: string;
  username: string;
  displayName: string;
  bio?: string | null;
  profileCommunityId?: string | null;
  smartAccountAddress?: string | null;
  smartAccountKind?: string;
  reputation: number;
};

type Community = {
  id: string;
  slug: string;
  name: string;
  description: string;
  kind?: "Group" | "Profile";
  parentId?: string | null;
  path?: string;
  depth?: number;
  registryStatus?: "Active" | "Pending" | "Rejected" | "Suspended";
  profileUserId?: string | null;
  visibility: "Public" | "Private";
  defaultAuthorityLevel: string;
  credentialSchemaId: string;
  memberCount: number;
  questionCount: number;
  isMember: boolean;
  activeUserRole?: "Owner" | "Moderator" | "Member" | null;
  reviewPolicy?: { enabled: boolean; rule: string } | null;
};

type DiscoveryCommunity = {
  id: string;
  slug: string;
  name: string;
  kind?: "Group" | "Profile";
  parentId?: string | null;
  path?: string;
  depth?: number;
  registryStatus?: "Active" | "Pending" | "Rejected" | "Suspended";
  profileUserId?: string | null;
  visibility: "Public" | "Private";
  memberCount: number;
  questionCount: number;
  followerCount: number;
  followedByActiveUser: boolean;
};

type DiscoveryTopic = {
  topicId: string;
  questionCount: number;
  communityCount: number;
  followerCount: number;
  followedByActiveUser: boolean;
};

type DiscoveryIndex = {
  communities: DiscoveryCommunity[];
  profiles?: DiscoveryCommunity[];
  topics: DiscoveryTopic[];
  communityFollows: Array<{ id: string; communityId: string; userId: string }>;
  topicFollows: Array<{ id: string; topicId: string; userId: string }>;
};

type QuestionAudience = "Public" | "Followers" | "Members";
type PollResultMode = "PeopleVote" | "CommunitiesSignal" | "ShowBoth";

const communityPageSize = 100;

type ChildProposal = {
  id: string;
  parentId: string;
  proposedCommunityId: string;
  proposerId: string;
  title: string;
  description: string;
  status: string;
  thresholdPercent: number;
  quorumPercent: number;
  proposedCommunity?: Community | null;
  votes?: Array<{ voterId: string; vote: "Support" | "Oppose" | string }>;
  tally?: {
    support: number;
    oppose: number;
    supportPercent: number;
    quorumPercent: number;
    thresholdMet: boolean;
    quorumMet: boolean;
  };
};

type Question = {
  id: string;
  resubmission?: Resubmission;
  funding?: FundingReview & {
    goalPc: number; committedPc: number; requirePassingVote?: boolean;
    status: "Open" | "Funded" | "Expired" | "AwaitingVote" | "VoteFailed" | "Released";
    closedAt?: string | null;
  };
  title: string;
  status: string;
  version: number;
  bodyHash: string;
  sponsorDisclosureHash?: string | null;
  methodologyLabel: string;
  authorityLevel: string;
  resultMode?: PollResultMode;
  audience?: QuestionAudience;
  proposer: string;
  communityId?: string | null;
  answerSchemaId: string;
  topicIds?: string[];
  createdAt?: string;
  closesAt?: string;
  roundGroups?: { status: "Announced" | "Unavailable"; communityIds: string[] };
  community?: Community | null;
  poll?: {
    id: string;
    status: string;
    result?: {
      id?: string;
      turnout: number;
      resultArtifactHash: string;
      individualResultHash?: string | null;
      communityBlockResultHash?: string | null;
      finalStatus?: string;
    } | null;
    resultChallenges?: ReviewChallenge[];
  } | null;
  challenges: ReviewChallenge[];
};

type DiscussionPost = {
  id: string;
  authorId: string;
  kind: string;
  body: string;
  createdAt: string;
};

type CivicRecord = {
  events?: Array<{ eventType?: string; eventHash?: string; newHash?: string; createdAt?: string }>;
  commitments?: Array<{ kind?: string; commitmentKind?: string; hash?: string; commitmentHash?: string }>;
  result?: {
    resultArtifactHash?: string;
    aggregateCountsHash?: string;
    individualResultHash?: string | null;
    communityBlockResultHash?: string | null;
    privacyReportHash?: string;
    turnout?: number;
    finalStatus?: string;
    authorityLevel?: string;
  } | null;
  discussionCount?: number;
};

type ReplayCheck = {
  status: string;
  eventStreamHash?: string;
  checks?: Array<Record<string, unknown>>;
};

type DataUnionSummary = {
  reuseStatus?: { decision: string; code?: string; error?: string };
  protocol?: { statuses?: Record<string, unknown> };
  activePolicy?: DataUnionPolicy | null;
  policies?: DataUnionPolicy[];
  consents?: DataUnionConsent[];
  products?: DataUnionProduct[];
  buyers?: DataUnionBuyer[];
  accessGrants?: DataUnionAccessGrant[];
  settlements?: DataUnionSettlement[];
  claims?: DataUnionClaim[];
};

type AdoptionPolicy = {
  id: string;
  authorityLevel: "Advisory" | "Recognized" | "Binding";
  status: "Proposed" | "Active" | "Suspended" | "Retired";
  eligibleQuestionTypes?: string[];
  credentialSchemaIds?: string[];
};

type AdoptionSummary = {
  defaultAuthorityLevel: string;
  policies?: AdoptionPolicy[];
  activePolicies?: AdoptionPolicy[];
};

type FeedMode = "home" | "open" | "review" | "results";
type FeedScope = "for-you" | "global" | "following" | "profile" | "community";

type FeedItem = {
  id: string;
  itemType: "question" | "activity";
  activityType?: string;
  visibility: "full" | "redacted" | "shell";
  createdAt: string;
  actorId?: string;
  shellText?: string;
  lockedReason?: string | null;
  activityHash?: string;
  question?: Question | null;
};

type ProfileResolveResponse = {
  profile: UserAccount;
  badges?: ProfileBadge[];
  profileArtifact?: { hash: string } | null;
};

const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000";

const emptyQuestion = {
  title: "",
  body: "",
  sponsorDisclosure: "",
  answerSchemaId: "answer-binary-support-oppose",
  audience: "Public" as QuestionAudience,
  resultMode: "PeopleVote" as PollResultMode
};

type AuthPayload = {
  user: UserAccount;
  session: {
    token?: string;
    expiresAt: string;
    aaAccountAddress: string;
    controllerId: string | null;
  };
  passkeyDeployment?: PasskeyDeploymentChallenge | null;
};

type AaUserOperation = {
  sender: string;
  nonce: string;
  initCode: string;
  callData: string;
  accountGasLimits: string;
  preVerificationGas: string;
  gasFees: string;
  paymasterAndData: string;
  signature: string;
};

type WalletAuthChallenge = {
  challengeId: string;
  message: string;
  aaUserOperation?: {
    userOperation: AaUserOperation;
    userOpHash: string;
    signatureKind: "wallet-personal-sign";
    signingMessage: string;
  } | null;
};

type PasskeyDeploymentChallenge = {
  challengeId: string;
  publicKey: SerializedRequestOptions;
  aaUserOperation: {
    userOperation: AaUserOperation;
    userOpHash: string;
    signatureKind: "passkey-webauthn-p256";
    signingMessage: string;
    signingChallenge: string;
  };
};

type EthereumProvider = {
  request: (input: { method: string; params?: unknown[] }) => Promise<unknown>;
};

type SerializedCreationOptions = Omit<PublicKeyCredentialCreationOptions, "challenge" | "user"> & {
  challenge: string;
  user: Omit<PublicKeyCredentialUserEntity, "id"> & { id: string };
};

type SerializedRequestOptions = Omit<PublicKeyCredentialRequestOptions, "allowCredentials" | "challenge"> & {
  challenge: string;
  allowCredentials?: Array<Omit<PublicKeyCredentialDescriptor, "id"> & { id: string }>;
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function formatDate(value?: string) {
  if (!value) return "Now";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(new Date(value));
}

function formatStatus(value: string) {
  return splitCamel(value);
}

function formatRewardRole(role: string) {
  if (role === "CommunityTreasury") return "Community fund";
  if (role === "OperatorPool") return "Helpers";
  if (role === "PollAuthor") return "Question asker";
  return splitCamel(role);
}

function formatRewardRecord(value: string) {
  if (value === "ResearchPartner") return "Research partner";
  if (value === "AggregateResearch") return "Research use";
  if (value === "AggregateResultDataset") return "Combined results report";
  return splitCamel(value);
}

function formatPaymentStatus(value: string) {
  if (value === "Settled") return "Paid";
  if (value === "Pending") return "Payment pending";
  if (value === "Failed") return "Payment failed";
  return splitCamel(value);
}

function routeSegmentFromUsername(username: string) {
  return username
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function profileHrefForUser(user: Pick<UserAccount, "username">) {
  return `/u/${routeSegmentFromUsername(user.username)}`;
}

function profileHrefForCommunity(community?: Pick<Community, "kind" | "slug"> | null) {
  if (community?.kind !== "Profile") return "";
  const routeSegment = community.slug?.replace(/^user-/, "") ?? "";
  return routeSegment ? `/u/${routeSegment}` : "";
}

function profileHrefForDiscovery(profile: Pick<DiscoveryCommunity, "slug">) {
  const routeSegment = profile.slug.replace(/^user-/, "");
  return `/u/${routeSegment}`;
}

function shortHash(value?: string | null) {
  if (!value) return "Not shared yet";
  if (value.length <= 20) return value;
  return `${value.slice(0, 10)}...${value.slice(-6)}`;
}

function checkLabel(check: Record<string, unknown>) {
  const raw = check.name ?? check.id ?? check.check ?? "Replay check";
  return String(raw).replace(/[-_]/g, " ");
}

function checkStatus(check: Record<string, unknown>) {
  if (typeof check.passed === "boolean") return check.passed ? "Passed" : "Needs review";
  if (typeof check.status === "string") return check.status;
  return "Recorded";
}

async function apiCall<T>(path: string, init?: RequestInit): Promise<T> {
  const token = typeof window === "undefined" ? "" : window.localStorage.getItem("pc.authToken") ?? "";
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {})
    }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Request failed");
  return data as T;
}

async function fetchCommunities(userId: string): Promise<Community[]> {
  const communities: Community[] = [];
  let cursor: string | null = "0";

  while (cursor !== null) {
    const params: URLSearchParams = new URLSearchParams({ limit: String(communityPageSize), cursor });
    if (userId) params.set("userId", userId);
    const data: { communities?: Community[]; page?: { nextCursor?: string | null } } = await apiCall(
      `/communities?${params.toString()}`
    );
    communities.push(...(data.communities ?? []));
    cursor = data.page?.nextCursor ?? null;
  }

  return communities;
}

function storeAuth(payload: AuthPayload) {
  if (payload.session.token) window.localStorage.setItem("pc.authToken", payload.session.token);
  else window.localStorage.removeItem("pc.authToken");
  window.localStorage.setItem("pc.activeUserId", payload.user.id);
  window.localStorage.setItem("pc.smartAccountAddress", payload.session.aaAccountAddress);
  window.dispatchEvent(new Event("pc-auth-changed"));
}

function clearAuth() {
  window.localStorage.removeItem("pc.authToken");
  window.localStorage.removeItem("pc.activeUserId");
  window.localStorage.removeItem("pc.smartAccountAddress");
  window.dispatchEvent(new Event("pc-auth-changed"));
}

function localPasskeyHostRedirectUrl() {
  if (typeof window === "undefined") return "";
  if (window.location.protocol !== "http:") return "";
  if (!["127.0.0.1", "0.0.0.0", "::1"].includes(window.location.hostname)) return "";
  const port = window.location.port ? `:${window.location.port}` : "";
  return `http://localhost${port}${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function useLocalPasskeyHostRedirect() {
  useEffect(() => {
    const redirectUrl = localPasskeyHostRedirectUrl();
    if (redirectUrl) window.location.replace(redirectUrl);
  }, []);
}

async function signWalletUserOperation(ethereum: EthereumProvider, address: string, challenge: WalletAuthChallenge) {
  if (!challenge.aaUserOperation) return {};
  const aaUserOperationSignature = (await ethereum.request({
    method: "personal_sign",
    params: [challenge.aaUserOperation.signingMessage, address]
  })) as string;
  return {
    aaUserOperation: challenge.aaUserOperation.userOperation,
    aaUserOperationSignature
  };
}

async function completePasskeyDeployment(deployment?: PasskeyDeploymentChallenge | null) {
  if (!deployment) return null;
  const credential = (await navigator.credentials.get({
    publicKey: decodeRequestOptions(deployment.publicKey)
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("Demo voting account setup was cancelled.");
  return apiCall<{ ok: true }>("/auth/passkey/deploy/verify", {
    method: "POST",
    body: JSON.stringify({
      challengeId: deployment.challengeId,
      aaUserOperation: deployment.aaUserOperation.userOperation,
      credential: serializeAssertionCredential(credential)
    })
  });
}

function useSocialData(defaultCommunityId = "all") {
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [activeUserId, setActiveUserId] = useState("");
  const [communities, setCommunities] = useState<Community[]>([]);
  const [selectedCommunityId, setSelectedCommunityId] = useState(defaultCommunityId);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [discovery, setDiscovery] = useState<DiscoveryIndex | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function refresh(nextUserId = activeUserId, nextCommunityId = selectedCommunityId) {
    setLoading(true);
    setError("");
    try {
      let sessionUser: UserAccount | null = null;
      try {
        const sessionData = await apiCall<{ user: UserAccount }>("/auth/session");
        sessionUser = sessionData.user;
      } catch (sessionError) {
        // A network interruption is not an authentication rejection.
        if (sessionError instanceof TypeError) throw sessionError;
        if (window.localStorage.getItem("pc.authToken") || window.localStorage.getItem("pc.activeUserId")) clearAuth();
      }
      const effectiveUserId = sessionUser?.id ?? "";
      setUsers(sessionUser ? [sessionUser] : []);
      setActiveUserId(effectiveUserId);
      if (effectiveUserId) window.localStorage.setItem("pc.activeUserId", effectiveUserId);

      const nextCommunities = await fetchCommunities(effectiveUserId);
      setCommunities(nextCommunities);

      const effectiveCommunityId =
        nextCommunityId === "all" || nextCommunities.some((community) => community.id === nextCommunityId)
          ? nextCommunityId
          : nextCommunities[0]?.id ?? "all";
      setSelectedCommunityId(effectiveCommunityId);

      const discoveryParams = new URLSearchParams();
      if (effectiveUserId) discoveryParams.set("userId", effectiveUserId);
      const discoveryData = await apiCall<DiscoveryIndex>(`/discovery?${discoveryParams.toString()}`);
      setDiscovery(discoveryData);

      const questionParams = new URLSearchParams();
      if (effectiveUserId) questionParams.set("userId", effectiveUserId);
      if (effectiveCommunityId !== "all") questionParams.set("communityId", effectiveCommunityId);
      const questionsData = await apiCall<{ questions: Question[] }>(`/questions?${questionParams.toString()}`);
      setQuestions(questionsData.questions ?? []);
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : "Unable to load Popular Consensus");
      setQuestions([]);
      setDiscovery(null);
    } finally {
      setLoading(false);
    }
  }

  function setSessionUser(userId: string) {
    setActiveUserId(userId);
    window.localStorage.setItem("pc.activeUserId", userId);
    void refresh(userId, selectedCommunityId);
  }

  useEffect(() => {
    const storedUserId = window.localStorage.getItem("pc.activeUserId") ?? "";
    void refresh(storedUserId, defaultCommunityId);
  }, [defaultCommunityId]);

  const activeUser = useMemo(() => users.find((user) => user.id === activeUserId) ?? users[0] ?? null, [activeUserId, users]);
  const selectedCommunity = useMemo(
    () => communities.find((community) => community.id === selectedCommunityId) ?? null,
    [communities, selectedCommunityId]
  );
  const discoveryByCommunityId = useMemo(
    () => new Map([...(discovery?.communities ?? []), ...(discovery?.profiles ?? [])].map((community) => [community.id, community])),
    [discovery]
  );

  return {
    users,
    activeUser,
    activeUserId,
    communities,
    selectedCommunity,
    selectedCommunityId,
    questions,
    discovery,
    discoveryByCommunityId,
    loading,
    message,
    error,
    setMessage,
    setSelectedCommunityId,
    setSessionUser,
    refresh
  };
}

function ProfileReputation({ points }: { points: number }) {
  if (!Number.isFinite(points)) return null;
  return (
    <details className="profile-reputation">
      <summary>
        <Award aria-hidden="true" size={17} />
        Reputation
        <strong>{points.toLocaleString("en-US")} {points === 1 ? "point" : "points"}</strong>
        <ChevronDown aria-hidden="true" size={15} />
      </summary>
      <p>
        Members can earn points for opening polls, serving on juries and winning challenges or registry appeals.
        Points are non-transferable and separate from PC bonds. They never give a poll vote extra weight.
      </p>
    </details>
  );
}

function MyBadges({ user, compact = false }: { user: UserAccount; compact?: boolean }) {
  const [badges, setBadges] = useState<ProfileBadge[] | null>(null);
  useEffect(() => {
    let active = true;
    void apiCall<ProfileResolveResponse>("/profiles/resolve?userId=" + encodeURIComponent(user.id))
      .then(data => {
        if (active && data.profile?.id === user.id) setBadges(data.badges ?? []);
      })
      .catch(() => { if (active) setBadges(null); });
    return () => { active = false; };
  }, [user]);
  if (!badges) return null;
  return compact ? <BadgePreview badges={badges} /> : <ProfileBadges badges={badges} />;
}

function ProfileSummary({ user, role, preview = false }: { user: UserAccount | null; role?: string; preview?: boolean }) {
  if (!user) {
    return (
      <section className="panel social-profile">
        <div className="avatar">PC</div>
        <div>
          <h2>Sign in</h2>
          <p className="muted">Use a passkey or wallet</p>
        </div>
        <Link className="button-link profile-login" href="/login">
          <IconLabel icon={LogIn}>Log in</IconLabel>
        </Link>
      </section>
    );
  }

  return (
    <section className="panel social-profile">
      <div className="avatar">{initials(user.displayName)}</div>
      <div>
        <h2>{user.displayName}</h2>
        <p className="muted">@{user.username}</p>
        {preview && <MyBadges key={user.id} user={user} compact />}
      </div>
      <ProfileReputation points={user.reputation} />
      <Link className="mini-action profile-view-link" href={profileHrefForUser(user)}>
        <IconLabel icon={UserRound}>View profile</IconLabel>
      </Link>
      <dl className="profile-metrics compact">
        <div>
          <dt>Role</dt>
          <dd>{publicRoleLabel(role ?? "Member")}</dd>
        </div>
        <div>
          <dt>Account</dt>
          <dd>{user.smartAccountAddress ? "Demo voting" : "Local demo"}</dd>
        </div>
      </dl>
      {user.smartAccountAddress ? <small className="account-address">{user.smartAccountAddress}</small> : null}
    </section>
  );
}

function AuthRequiredCallout({
  title,
  body,
  actionLabel = "Log in"
}: {
  title: string;
  body: string;
  actionLabel?: string;
}) {
  return (
    <div className="auth-required">
      <div>
        <strong>{title}</strong>
        <p className="muted">{body}</p>
      </div>
      <Link className="button-link secondary" href="/login">
        <IconLabel icon={LogIn}>{actionLabel}</IconLabel>
      </Link>
    </div>
  );
}

function bufferToBase64Url(value: ArrayBuffer) {
  const bytes = new Uint8Array(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBuffer(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

function decodeCreationOptions(publicKey: SerializedCreationOptions): PublicKeyCredentialCreationOptions {
  return {
    ...publicKey,
    challenge: base64UrlToBuffer(publicKey.challenge),
    user: { ...publicKey.user, id: base64UrlToBuffer(publicKey.user.id) }
  };
}

function decodeRequestOptions(publicKey: SerializedRequestOptions): PublicKeyCredentialRequestOptions {
  return {
    ...publicKey,
    challenge: base64UrlToBuffer(publicKey.challenge),
    allowCredentials: publicKey.allowCredentials?.map((credential) => ({
      ...credential,
      id: base64UrlToBuffer(credential.id)
    }))
  };
}

function serializeRegistrationCredential(credential: PublicKeyCredential) {
  const response = credential.response as AuthenticatorAttestationResponse;
  return {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      attestationObject: bufferToBase64Url(response.attestationObject)
    }
  };
}

function serializeAssertionCredential(credential: PublicKeyCredential) {
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      authenticatorData: bufferToBase64Url(response.authenticatorData),
      signature: bufferToBase64Url(response.signature),
      userHandle: response.userHandle ? bufferToBase64Url(response.userHandle) : undefined
    }
  };
}

function ethereumProvider() {
  return (window as unknown as { ethereum?: EthereumProvider }).ethereum;
}

function communityPathLabel(community?: Pick<Community, "path" | "slug" | "kind"> | null) {
  if (!community) return "community";
  if (community.kind === "Profile") return `@${community.slug.replace(/^user-/, "")}`;
  return (community.path || community.slug)
    .split("/")
    .filter(Boolean)
    .map((segment) => segment.replace(/-/g, " "))
    .join(" / ");
}

function compactCommunityLabel(community?: Pick<Community, "path" | "slug" | "kind"> | null) {
  if (!community) return "p/community";
  if (community.kind === "Profile") return `@${community.slug.replace(/^user-/, "")}`;
  return `p/${community.slug}`;
}

function publicResultModeLabel(resultMode?: PollResultMode) {
  if (resultMode === "PeopleVote") return "Count people";
  if (resultMode === "CommunitiesSignal") return "Count communities";
  return "Show both views";
}

function fundingLabel(goal: NonNullable<Question["funding"]>) {
  if (goal.status === "Released") return "Pledges released · Deadline passed";
  if (goal.status === "VoteFailed") return "Pledges released · Vote did not pass";
  if (goal.status === "AwaitingVote" && goal.closedAt && goal.releaseAt) {
    if (goal.challengeBlockedBy === "Expired") return "No appeal verdict · Pledges release " + fundingDeadline(goal.releaseAt);
    if (releaseFirst(goal)) return "Review exceeds deadline · Pledges release " + fundingDeadline(goal.releaseAt);
    if (goal.challengeBlockedBy) return "Finalization blocked · Release deadline " + fundingDeadline(goal.releaseAt);
    if (goal.challengeOpen && goal.challengeEndsAt) {
      return (goal.revised ? "Revised result" : "Result under review") + " · Earliest finalization " + fundingDeadline(goal.challengeEndsAt);
    }
    return "Awaiting final vote · Release deadline " + fundingDeadline(goal.releaseAt);
  }
  const action = goal.status === "AwaitingVote" ? "Awaiting final vote" : goal.status === "Funded" ? "Funded" :
    goal.requirePassingVote ? "Pledge with a vote condition" : "Pledge";
  return `${action} · ${goal.committedPc} of ${goal.goalPc} PC`;
}

function PostCard({
  question,
  active,
  href,
  onSelect
}: {
  question: Question;
  active?: boolean;
  href?: string;
  onSelect?: (question: Question) => void;
}) {
  const turnout = question.poll?.result?.turnout;
  const flags = [...question.challenges, ...(question.poll?.resultChallenges ?? [])];
  const hasRefund = flags.some(c => c.settledAt && expiredAppeal(c));
  const audience = question.audience === "Members" ? "Members" : question.audience === "Followers" ? "Followers" : "Everyone";
  const content = (
    <>
      <span className="post-topline">
        <span className="post-community" title={communityPathLabel(question.community)}>{compactCommunityLabel(question.community)}</span>
        <span>{formatDate(question.createdAt)}</span>
      </span>
      <strong>{question.title}</strong>
      <span className="post-summary">{question.methodologyLabel}</span>
      <span className="post-badges">
        <small>{audience}</small>
        <small>{publicQuestionStatus(question.status)}</small>
        <small>{hasRefund ? "Bonds refunded" : flags.some(c => c.appealPending) ? "On appeal" :
          question.poll ? publicPollStatus(question.poll.status) : "No voting yet"}</small>
        <small>{publicResultModeLabel(question.resultMode)}</small>
        <small>{publicAuthorityLabel(question.authorityLevel)}</small>
        {(question.topicIds ?? []).slice(0, 2).map((topic) => (
          <small key={topic}>#{topic}</small>
        ))}
      </span>
      <span className="post-metrics">
        <small>{question.challenges.length} flags</small>
        <small>{turnout == null ? "Count pending" : `${turnout} votes`}</small>
        <small>v{question.version}</small>
      </span>
    </>
  );

  if (href) {
    const post = (
      <Link className={`post feed-post${active ? " active" : ""}`} href={href} title={`Community: ${communityPathLabel(question.community)}`}>
        {content}
      </Link>
    );
    const goal = question.funding;
    if (!goal || goal.status === "Expired") return post;
    return (
      <div className="fund-post">
        {post}
        <Link className="fund-link" href={href + "#funding"}>
          <IconLabel icon={CircleDollarSign}>{fundingLabel(goal)}</IconLabel>
        </Link>
      </div>
    );
  }

  return (
    <button className={`post feed-post${active ? " active" : ""}`} onClick={() => onSelect?.(question)} title={`Community: ${communityPathLabel(question.community)}`}>
      {content}
    </button>
  );
}

function FeedActivityCard({ item, href, onSelect }: { item: FeedItem; href?: string; onSelect?: (question: Question) => void }) {
  const label = item.activityType ? formatStatus(item.activityType) : "Activity";
  return (
    <article className={`post feed-post activity-post${item.visibility === "shell" ? " shell" : ""}`}>
      <span className="post-topline">
        <span className="post-community">{label}</span>
        <span>{formatDate(item.createdAt)}</span>
      </span>
      <strong>{item.shellText ?? "New community activity"}</strong>
      {item.lockedReason ? <span className="post-summary">{item.lockedReason}</span> : null}
      {item.question && href ? (
        <Link className="mini-action" href={href}>
          <IconLabel icon={MessageCircle}>Open question</IconLabel>
        </Link>
      ) : item.question && onSelect ? (
        <button className="mini-action" type="button" onClick={() => onSelect(item.question!)}>
          <IconLabel icon={MessageCircle}>Open question</IconLabel>
        </button>
      ) : null}
    </article>
  );
}

function LockedFeedItemCard({ item }: { item: FeedItem }) {
  return (
    <article className="post feed-post locked-feed-post">
      <span className="post-topline">
        <span className="post-community">Private question</span>
        <span>{formatDate(item.createdAt)}</span>
      </span>
      <strong>{item.lockedReason ?? "This question is only visible to its audience."}</strong>
      <span className="post-summary">{item.shellText ?? "Follow or join the right community to see the full question."}</span>
    </article>
  );
}

function CivicAuditPanel({
  record,
  replay,
  loading,
  message
}: {
  record: CivicRecord | null;
  replay: ReplayCheck | null;
  loading: boolean;
  message: string;
}) {
  const events = record?.events ?? [];
  const commitments = record?.commitments ?? [];
  const checks = replay?.checks ?? [];
  const recentEvents = events.slice(-4).reverse();

  return (
    <section className="audit-panel" aria-label="Review the demo record">
      <div className="rail-heading">
        <h3>Review the demo record</h3>
        <small>{loading ? "Loading" : replay?.status ?? "Waiting"}</small>
      </div>
      {message ? <p className="audit-message">{message}</p> : null}
      <div className="audit-grid">
        <div>
          <span>Public steps</span>
          <strong>{events.length}</strong>
        </div>
        <div>
          <span>Recorded commitments</span>
          <strong>{commitments.length}</strong>
        </div>
        <div>
          <span>Votes</span>
          <strong>{record?.result?.turnout ?? "Count pending"}</strong>
        </div>
      </div>
      <dl className="audit-hashes">
        <div>
          <dt>Step-by-step record</dt>
          <dd>{shortHash(replay?.eventStreamHash)}</dd>
        </div>
        <div>
          <dt>Public receipt</dt>
          <dd>{shortHash(record?.result?.resultArtifactHash)}</dd>
        </div>
        <div>
          <dt>Privacy note</dt>
          <dd>{shortHash(record?.result?.privacyReportHash)}</dd>
        </div>
        <div>
          <dt>Community result</dt>
          <dd>{shortHash(record?.result?.communityBlockResultHash)}</dd>
        </div>
      </dl>
      <div className="audit-list">
        {checks.slice(0, 3).map((check, index) => (
          <div key={`${checkLabel(check)}-${index}`}>
            <span>{checkLabel(check)}</span>
            <strong>{checkStatus(check)}</strong>
          </div>
        ))}
        {!checks.length && recentEvents.map((event, index) => (
          <div key={`${event.eventType ?? "event"}-${index}`}>
            <span>{formatStatus(event.eventType ?? "Proof step")}</span>
            <strong>{shortHash(event.eventHash ?? event.newHash)}</strong>
          </div>
        ))}
        {!checks.length && !recentEvents.length ? (
          <div>
            <span>No proof steps yet</span>
            <strong>Waiting</strong>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function DataUnionPanel({
  dataUnion,
  loading,
  message,
  actionPending,
  canSteward,
  canConsent,
  canWithdrawConsent,
  canApproveBuyer,
  canPublishProduct,
  canGrantAccess,
  canRecordSettlement,
  canClaimReward,
  showActions = true,
  onProposePolicy,
  onActivatePolicy,
  onRecordConsent,
  onWithdrawConsent,
  onApproveBuyer,
  onPublishProduct,
  onGrantAccess,
  onRecordSettlement,
  onClaimReward
}: {
  dataUnion: DataUnionSummary | null;
  loading: boolean;
  message: string;
  actionPending: boolean;
  canSteward: boolean;
  canConsent: boolean;
  canWithdrawConsent: boolean;
  canApproveBuyer: boolean;
  canPublishProduct: boolean;
  canGrantAccess: boolean;
  canRecordSettlement: boolean;
  canClaimReward: boolean;
  showActions?: boolean;
  onProposePolicy: () => void;
  onActivatePolicy: () => void;
  onRecordConsent: () => void;
  onWithdrawConsent: () => void;
  onApproveBuyer: () => void;
  onPublishProduct: () => void;
  onGrantAccess: () => void;
  onRecordSettlement: () => void;
  onClaimReward: () => void;
}) {
  const activePolicy = dataUnion?.activePolicy ?? null;
  const proposedPolicy = (dataUnion?.policies ?? []).find((policy) => policy.status === "Proposed") ?? null;
  const activeConsents = (dataUnion?.consents ?? []).filter((consent) => consent.status === "Active").length;
  const approvedBuyers = (dataUnion?.buyers ?? []).filter((buyer) => buyer.status === "Approved");
  const publishedProducts = (dataUnion?.products ?? []).filter((product) => product.status === "Published");
  const activeGrants = (dataUnion?.accessGrants ?? []).filter((grant) => grant.status === "Active");
  const settlements = dataUnion?.settlements ?? [];
  const claims = dataUnion?.claims ?? [];
  const settledRevenuePc = (dataUnion?.settlements ?? []).filter((settlement) => settlement.status === "Settled").reduce((sum, settlement) => sum + settlement.settledPc, 0);
  const licensedPc = activeGrants.reduce((sum, grant) => sum + grant.paymentPc, 0);
  const participantClaimablePc = claims.filter((claim) => claim.role === "Participant" && claim.status === "Claimable").reduce((sum, claim) => sum + claim.amountPc, 0);
  const participantClaimedPc = claims.filter((claim) => claim.role === "Participant" && claim.status === "Claimed").reduce((sum, claim) => sum + claim.amountPc, 0);
  const rewardRoles = ["CommunityTreasury", "Participant", "PollAuthor", "OperatorPool"] as const;
  const reuseBlocked = dataUnion?.reuseStatus?.decision !== "Accepted";
  const reuseReason = dataUnion?.reuseStatus?.error ?? "Report use is on hold until permission for every included contribution can be verified.";

  return (
    <section className="data-union-panel" aria-label="Rewards">
      <div className="rail-heading">
        <h3>Rewards</h3>
        <small>{loading ? "Loading" : reuseBlocked ? "Report use on hold" : activePolicy ? "Ready" : "Rewards not set up yet"}</small>
      </div>
      {message ? <p className="audit-message">{message}</p> : null}
      <p className="muted">
        {activePolicy
          ? activePolicy.title
          : "Explore optional community reports and how demo rewards could be shared. Small totals can reveal individual answers."}
      </p>
      {reuseBlocked ? (
        <p className="action-hint" id="report-reuse-status" role="status">
          {loading ? "Checking report permissions." : reuseReason} You can still manage your opt-in and claim rewards already owed.
        </p>
      ) : null}
      <div className="data-union-grid">
        <div>
          <span>People opted in</span>
          <strong>{activeConsents}</strong>
        </div>
        <div>
          <span>Approved customers</span>
          <strong>{approvedBuyers.length}</strong>
        </div>
        <div>
          <span>Shared reports</span>
          <strong>{publishedProducts.length}</strong>
        </div>
        <div>
          <span>Shared value</span>
          <strong>{licensedPc} PC</strong>
        </div>
        <div>
          <span>Paid</span>
          <strong>{settledRevenuePc} PC</strong>
        </div>
        <div>
          <span>Member rewards</span>
          <strong>{participantClaimablePc + participantClaimedPc} PC</strong>
        </div>
      </div>
      {activePolicy?.revenueSplit ? (
        <small className="action-hint">
          Reward split: {activePolicy.revenueSplit.communityTreasuryPercent}% community fund, {activePolicy.revenueSplit.participantPoolPercent}% members,{" "}
          {activePolicy.revenueSplit.pollAuthorRoyaltyPercent ?? 0}% question asker, {activePolicy.revenueSplit.operatorPoolPercent}% helpers.
        </small>
      ) : null}
      {showActions ? (
        <div className="data-union-actions">
          <button type="button" onClick={onProposePolicy} disabled={!canSteward || Boolean(proposedPolicy) || Boolean(activePolicy) || actionPending}>
            <IconLabel icon={CircleDollarSign}>Suggest rewards</IconLabel>
          </button>
          <button type="button" onClick={onActivatePolicy} disabled={!canSteward || !proposedPolicy || actionPending}>
            <IconLabel icon={Power}>Activate rewards</IconLabel>
          </button>
          <button type="button" onClick={onRecordConsent} disabled={!canConsent || actionPending}>
            <IconLabel icon={UserCheck}>Opt in</IconLabel>
          </button>
          <button type="button" onClick={onWithdrawConsent} disabled={!canWithdrawConsent || actionPending}>
            <IconLabel icon={X}>Withdraw opt-in</IconLabel>
          </button>
          <button type="button" onClick={onApproveBuyer} disabled={!canApproveBuyer || approvedBuyers.length > 0 || actionPending}>
            <IconLabel icon={BadgeCheck}>Approve customer</IconLabel>
          </button>
          <button type="button" onClick={onPublishProduct} disabled={reuseBlocked || !canPublishProduct || actionPending} aria-describedby={reuseBlocked ? "report-reuse-status" : undefined} title={reuseBlocked ? reuseReason : undefined}>
            <IconLabel icon={FileText}>Publish report</IconLabel>
          </button>
          <button type="button" onClick={onGrantAccess} disabled={reuseBlocked || !canGrantAccess || actionPending} aria-describedby={reuseBlocked ? "report-reuse-status" : undefined} title={reuseBlocked ? reuseReason : undefined}>
            <IconLabel icon={BadgeCheck}>Share report</IconLabel>
          </button>
          <button type="button" onClick={onRecordSettlement} disabled={!canRecordSettlement || actionPending}>
            <IconLabel icon={CircleDollarSign}>Mark paid</IconLabel>
          </button>
          <button type="button" onClick={onClaimReward} disabled={!canClaimReward || actionPending}>
            <IconLabel icon={Wallet}>Claim reward</IconLabel>
          </button>
        </div>
      ) : null}
      {showActions && canWithdrawConsent ? (
        <small className="action-hint">Withdrawal stops your future optional report uses here. Existing copies may remain; earned rewards stay owed.</small>
      ) : null}
      {publishedProducts.slice(0, 2).map((product) => (
        <div className="data-union-product" key={product.id}>
          <span>{product.title}</span>
          <strong>
            {product.cohortSize} people · {product.pricePc} PC
          </strong>
        </div>
      ))}
      {approvedBuyers.slice(0, 2).map((buyer) => (
        <div className="data-union-product" key={buyer.id}>
          <span>{buyer.buyerId}</span>
          <strong>
            {formatRewardRecord(buyer.buyerType)} · {formatRewardRecord(buyer.licenseTemplate)} · {buyer.allowedProductTypes.map(formatRewardRecord).join(", ")}
          </strong>
        </div>
      ))}
      {activeGrants.slice(0, 2).map((grant) => {
        const settlement = settlements.find((item) => item.accessGrantId === grant.id && item.status === "Settled") ?? settlements.find((item) => item.accessGrantId === grant.id);
        return (
          <div className="data-union-product" key={grant.id}>
            <span>
              {grant.buyerId} · {formatRewardRecord(grant.licenseTemplate)}
            </span>
            <strong>
              {grant.paymentPc} PC shared · {settlement ? `${formatPaymentStatus(settlement.status)} ${settlement.settledPc} PC` : "Payment pending"} · {grant.participantPoolPc} PC members ·{" "}
              {grant.pollAuthorRoyaltyPc} PC question asker
            </strong>
          </div>
        );
      })}
      {claims.length ? (
        <div className="data-union-breakdown" aria-label="Reward distribution">
          {rewardRoles.map((role) => {
            const roleClaims = claims.filter((claim) => claim.role === role);
            const totalPc = roleClaims.reduce((sum, claim) => sum + claim.amountPc, 0);
            const claimedPc = roleClaims.filter((claim) => claim.status === "Claimed").reduce((sum, claim) => sum + claim.amountPc, 0);
            return (
              <div key={role}>
                <span>{formatRewardRole(role)}</span>
                <strong>{totalPc} PC</strong>
                <small>{claimedPc ? `${claimedPc} PC claimed` : "Claimable"}</small>
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

function AuthorityPolicyPanel({
  adoption,
  loading,
  message,
  actionPending,
  canSteward,
  showActions = true,
  onProposeRecognized,
  onActivatePolicy,
  onSuspendPolicy
}: {
  adoption: AdoptionSummary | null;
  loading: boolean;
  message: string;
  actionPending: boolean;
  canSteward: boolean;
  showActions?: boolean;
  onProposeRecognized: () => void;
  onActivatePolicy: () => void;
  onSuspendPolicy: () => void;
}) {
  const policies = adoption?.policies ?? [];
  const activePolicy = adoption?.activePolicies?.[0] ?? null;
  const proposedPolicy = policies.find((policy) => policy.status === "Proposed") ?? null;

  return (
    <section className="authority-panel" aria-label="What happens next">
      <div className="rail-heading">
        <h3>What happens next</h3>
        <small>{loading ? "Loading" : publicAuthorityLabel(activePolicy?.authorityLevel ?? adoption?.defaultAuthorityLevel ?? "Advisory")}</small>
      </div>
      {message ? <p className="audit-message">{message}</p> : null}
      <p className="muted">
        {activePolicy
          ? `${publicAuthorityLabel(activePolicy.authorityLevel)} is on for future questions like this.`
          : "A guide can try a follow-up rule. This demo does not commit anyone to act."}
      </p>
      <div className="authority-grid">
        <div>
          <span>Rules</span>
          <strong>{policies.length}</strong>
        </div>
        <div>
          <span>Active</span>
          <strong>{adoption?.activePolicies?.length ?? 0}</strong>
        </div>
        <div>
          <span>Default</span>
          <strong>{publicAuthorityLabel(adoption?.defaultAuthorityLevel ?? "Advisory")}</strong>
        </div>
      </div>
      {showActions ? (
        <div className="data-union-actions">
          <button type="button" onClick={onProposeRecognized} disabled={!canSteward || Boolean(proposedPolicy) || actionPending}>
            <IconLabel icon={ClipboardCheck}>Suggest next-step rule</IconLabel>
          </button>
          <button type="button" onClick={onActivatePolicy} disabled={!canSteward || !proposedPolicy || actionPending}>
            <IconLabel icon={Power}>Turn on rule</IconLabel>
          </button>
          <button type="button" onClick={onSuspendPolicy} disabled={!canSteward || !activePolicy || actionPending}>
            <IconLabel icon={PauseCircle}>Pause rule</IconLabel>
          </button>
        </div>
      ) : null}
    </section>
  );
}

export function LoginPageClient() {
  useLocalPasskeyHostRedirect();
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function loginWithPasskey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      if (!window.PublicKeyCredential) throw new Error("This browser does not expose passkeys.");
      const options = await apiCall<{ challengeId: string; publicKey: SerializedRequestOptions }>(
        "/auth/passkey/login/options",
        { method: "POST", body: JSON.stringify({ username: username || undefined }) }
      );
      const credential = (await navigator.credentials.get({
        publicKey: decodeRequestOptions(options.publicKey)
      })) as PublicKeyCredential | null;
      if (!credential) throw new Error("Passkey login was cancelled.");
      const payload = await apiCall<AuthPayload>("/auth/passkey/login/verify", {
        method: "POST",
        body: JSON.stringify({ challengeId: options.challengeId, credential: serializeAssertionCredential(credential) })
      });
      storeAuth(payload);
      setMessage(`Logged in as ${payload.user.displayName}.`);
      router.push("/feed");
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Passkey login failed");
    } finally {
      setPending(false);
    }
  }

  async function loginWithWallet() {
    setPending(true);
    setError("");
    try {
      const ethereum = ethereumProvider();
      if (!ethereum) throw new Error("No Ethereum wallet provider found.");
      const accounts = (await ethereum.request({ method: "eth_requestAccounts" })) as string[];
      const address = accounts[0];
      if (!address) throw new Error("No wallet account selected.");
      const challenge = await apiCall<WalletAuthChallenge>("/auth/wallet/challenge", {
        method: "POST",
        body: JSON.stringify({ address })
      });
      const signature = (await ethereum.request({ method: "personal_sign", params: [challenge.message, address] })) as string;
      const aaSignature = await signWalletUserOperation(ethereum, address, challenge);
      const payload = await apiCall<AuthPayload>("/auth/wallet/verify", {
        method: "POST",
        body: JSON.stringify({ challengeId: challenge.challengeId, address, signature, ...aaSignature })
      });
      storeAuth(payload);
      setMessage(`Logged in as ${payload.user.displayName}.`);
      router.push("/feed");
    } catch (walletError) {
      setError(walletError instanceof Error ? walletError.message : "Wallet login failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="auth-layout">
      <div className="auth-copy">
        <p className="eyebrow">Welcome back</p>
        <h1>Log in</h1>
        <p className="muted">Use a test passkey or wallet. The demo operator can see votes.</p>
      </div>
      <form className="panel auth-form" onSubmit={loginWithPasskey}>
        <label className="field-label">
          Username
          <input aria-label="Username" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} />
        </label>
        <button className="wide-action" disabled={pending} type="submit">
          <IconLabel icon={KeyRound}>Continue with passkey</IconLabel>
        </button>
        <button className="wide-action secondary" disabled={pending} type="button" onClick={() => void loginWithWallet()}>
          <IconLabel icon={Wallet}>Continue with wallet</IconLabel>
        </button>
        {message ? <p className="message">{message}</p> : null}
        {error ? <p className="message warning-message">{error}</p> : null}
      </form>
    </section>
  );
}

export function SignupPageClient() {
  useLocalPasskeyHostRedirect();
  const [draft, setDraft] = useState({ username: "", displayName: "", bio: "" });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function createPasskeyAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      if (!window.PublicKeyCredential) throw new Error("This browser does not expose passkeys.");
      const options = await apiCall<{ challengeId: string; publicKey: SerializedCreationOptions }>(
        "/auth/passkey/register/options",
        {
          method: "POST",
          body: JSON.stringify(draft)
        }
      );
      const credential = (await navigator.credentials.create({
        publicKey: decodeCreationOptions(options.publicKey)
      })) as PublicKeyCredential | null;
      if (!credential) throw new Error("Passkey creation was cancelled.");
      const payload = await apiCall<AuthPayload>("/auth/passkey/register/verify", {
        method: "POST",
        body: JSON.stringify({ challengeId: options.challengeId, credential: serializeRegistrationCredential(credential) })
      });
      storeAuth(payload);
      let nextMessage = `Account ready for ${payload.user.displayName}.`;
      if (payload.passkeyDeployment) {
        try {
          await completePasskeyDeployment(payload.passkeyDeployment);
          nextMessage = `Account ready for ${payload.user.displayName}. Demo voting account ready.`;
        } catch (deploymentError) {
          nextMessage = `Account ready for ${payload.user.displayName}. Demo voting account still needs retry: ${
            deploymentError instanceof Error ? deploymentError.message : "deployment failed"
          }`;
        }
      }
      setMessage(nextMessage);
      setDraft({ username: "", displayName: "", bio: "" });
    } catch (signupError) {
      setError(signupError instanceof Error ? signupError.message : "Passkey account creation failed");
    } finally {
      setPending(false);
    }
  }

  async function createWalletAccount() {
    setPending(true);
    setError("");
    try {
      const ethereum = ethereumProvider();
      if (!ethereum) throw new Error("No Ethereum wallet provider found.");
      const accounts = (await ethereum.request({ method: "eth_requestAccounts" })) as string[];
      const address = accounts[0];
      if (!address) throw new Error("No wallet account selected.");
      const challenge = await apiCall<WalletAuthChallenge>("/auth/wallet/challenge", {
        method: "POST",
        body: JSON.stringify({ ...draft, address })
      });
      const signature = (await ethereum.request({ method: "personal_sign", params: [challenge.message, address] })) as string;
      const aaSignature = await signWalletUserOperation(ethereum, address, challenge);
      const payload = await apiCall<AuthPayload>("/auth/wallet/verify", {
        method: "POST",
        body: JSON.stringify({ challengeId: challenge.challengeId, address, signature, ...aaSignature })
      });
      storeAuth(payload);
      setMessage(`Account ready for ${payload.user.displayName}.`);
      setDraft({ username: "", displayName: "", bio: "" });
    } catch (walletError) {
      setError(walletError instanceof Error ? walletError.message : "Wallet account creation failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="auth-layout">
      <div className="auth-copy">
        <p className="eyebrow">{siteCopy.actions.joinCrowd}</p>
        <h1>Create your account</h1>
        <p className="muted">Join a community and ask a question. Use made-up details and a test passkey or wallet for this demo.</p>
      </div>
      <form className="panel auth-form" onSubmit={createPasskeyAccount}>
        <label className="field-label">
          Username
          <input
            aria-label="Username"
            autoComplete="username"
            value={draft.username}
            onChange={(event) => setDraft((current) => ({ ...current, username: event.target.value }))}
            required
          />
        </label>
        <label className="field-label">
          Display name
          <input
            aria-label="Display name"
            value={draft.displayName}
            onChange={(event) => setDraft((current) => ({ ...current, displayName: event.target.value }))}
            required
          />
        </label>
        <label className="field-label">
          Bio
          <textarea
            aria-label="Bio"
            value={draft.bio}
            onChange={(event) => setDraft((current) => ({ ...current, bio: event.target.value }))}
          />
        </label>
        <div className="button-row">
          <button className="wide-action" disabled={pending} type="submit">
            <IconLabel icon={KeyRound}>Create with passkey</IconLabel>
          </button>
          <button className="wide-action secondary" disabled={pending} type="button" onClick={() => void createWalletAccount()}>
            <IconLabel icon={Wallet}>Create with wallet</IconLabel>
          </button>
        </div>
        {message ? <p className="message">{message}</p> : null}
        {message ? (
          <Link className="button-link secondary" href="/account">
            <IconLabel icon={UserRound}>Open my account</IconLabel>
          </Link>
        ) : null}
        {error ? <p className="message warning-message">{error}</p> : null}
      </form>
    </section>
  );
}

export function FeedPageClient({ questionId, liveFeed = false }: { questionId?: string; liveFeed?: boolean } = {}) {
  const router = useRouter();
  const demo = useFeedSimulation(!questionId, liveFeed);
  const shown = demo.visible ? demo.run : null;
  const data = useSocialData("all");
  const [feedMode, setFeedMode] = useState<FeedMode>("home");
  const [feedScope, setFeedScope] = useState<FeedScope>("global");
  const [feedScopeTouched, setFeedScopeTouched] = useState(false);
  const [feedItems, setFeedItems] = useState<FeedItem[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedFailed, setFeedFailed] = useState(false);
  const [feedRefreshNonce, setFeedRefreshNonce] = useState(0);
  const [selectedQuestionId, setSelectedQuestionId] = useState("");
  const [directQuestion, setDirectQuestion] = useState<Question | null>(null);
  const [fundingCheck, setFundingCheck] = useState<FundingCheck>();
  const [directQuestionLoading, setDirectQuestionLoading] = useState(Boolean(questionId));
  const [discussion, setDiscussion] = useState<DiscussionPost[]>([]);
  const [discussionDraft, setDiscussionDraft] = useState("");
  const [isComposeOpen, setComposeOpen] = useState(false);
  const [composeCommunityId, setComposeCommunityId] = useState("");
  const [questionDraft, setQuestionDraft] = useState(emptyQuestion);
  const [credential, setCredential] = useState<{ credentialId: string; credentialSecret: string } | null>(null);
  const [civicRecord, setCivicRecord] = useState<CivicRecord | null>(null);
  const [replayCheck, setReplayCheck] = useState<ReplayCheck | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditMessage, setAuditMessage] = useState("");
  const [dataUnion, setDataUnion] = useState<DataUnionSummary | null>(null);
  const [dataUnionLoading, setDataUnionLoading] = useState(false);
  const [dataUnionMessage, setDataUnionMessage] = useState("");
  const [adoption, setAdoption] = useState<AdoptionSummary | null>(null);
  const [adoptionLoading, setAdoptionLoading] = useState(false);
  const [adoptionMessage, setAdoptionMessage] = useState("");
  const [pending, setPending] = useState(false);

  const activeRole = data.selectedCommunity?.activeUserRole ?? (data.selectedCommunity?.isMember ? "Member" : "Visitor");
  const profileTarget = useMemo<Community | null>(() => {
    if (!data.activeUser?.profileCommunityId) return null;
    return {
      id: data.activeUser.profileCommunityId,
      slug: `user-${data.activeUser.username}`,
      name: `${data.activeUser.displayName}'s feed`,
      description: data.activeUser.bio || "Personal question feed.",
      kind: "Profile",
      parentId: null,
      path: `user-${data.activeUser.username}`,
      depth: 0,
      registryStatus: "Active",
      profileUserId: data.activeUser.id,
      visibility: "Public",
      defaultAuthorityLevel: "Advisory",
      credentialSchemaId: data.communities[0]?.credentialSchemaId ?? "credential-vancouver-resident",
      memberCount: 1,
      questionCount: 0,
      isMember: true,
      activeUserRole: "Owner"
    };
  }, [data.activeUser, data.communities]);
  const composeTargets = useMemo(() => [profileTarget, ...data.communities].filter(Boolean) as Community[], [profileTarget, data.communities]);
  const visibleRailCommunities = useMemo(() => {
    const usefulCommunities = data.communities.filter((community) =>
      community.questionCount > 0 ||
      data.discoveryByCommunityId.get(community.id)?.followedByActiveUser ||
      community.id === data.selectedCommunityId
    );
    return (usefulCommunities.length ? usefulCommunities : data.communities).slice(0, 5);
  }, [data.communities, data.discoveryByCommunityId, data.selectedCommunityId]);
  const feedQuestions = useMemo(() => feedItems.flatMap((item) => (item.question ? [item.question] : [])), [feedItems]);
  const selectedQuestion = useMemo(
    () =>
      questionId
        ? directQuestion
        : feedQuestions.find((question) => question.id === selectedQuestionId) ?? feedQuestions[0] ?? data.questions[0] ?? null,
    [data.questions, directQuestion, feedQuestions, questionId, selectedQuestionId]
  );
  const activeAnswerSchema = useMemo(
    () => BuiltInAnswerSchemas.find((schema) => schema.answerSchemaId === selectedQuestion?.answerSchemaId) ?? BuiltInAnswerSchemas[0],
    [selectedQuestion?.answerSchemaId]
  );
  const composeCommunity = composeTargets.find((community) => community.id === composeCommunityId);
  const membersOnly = composeCommunity?.visibility === "Private";
  const selectedQuestionCommunityId = selectedQuestion?.communityId ?? selectedQuestion?.community?.id ?? "";
  const selectedQuestionCommunity = data.communities.find((community) => community.id === selectedQuestionCommunityId)
    ?? selectedQuestion?.community;
  const pollStatus = selectedQuestion?.poll?.status ?? "Configured";
  const pendingChallenge = selectedQuestion?.challenges.find((challenge) => challenge.ruling === "Pending") ?? null;
  const pendingResultChallenge = selectedQuestion?.poll?.resultChallenges?.find((challenge) => challenge.ruling === "Pending") ?? null;
  const heldChallenge = selectedQuestion?.challenges.find(awaitingSettlement);
  const heldResult = selectedQuestion?.poll?.resultChallenges?.find(awaitingSettlement);
  const questionReview = heldChallenge ?? selectedQuestion?.challenges.find(expiredAppeal)
    ?? selectedQuestion?.challenges.find(c => c.appealId);
  const resultReview = heldResult ?? selectedQuestion?.poll?.resultChallenges?.find(expiredAppeal)
    ?? selectedQuestion?.poll?.resultChallenges?.find(c => c.appealId);
  const expired = (questionReview && expiredAppeal(questionReview)) || (resultReview && expiredAppeal(resultReview));
  const deadlinePassed = useDemoDeadline(selectedQuestion?.closesAt);
  const isPollOpen = pollStatus === "Open";
  const isActiveUserProposer = Boolean(selectedQuestion && data.activeUser?.id === selectedQuestion.proposer);
  const isActiveUserChallenger = Boolean(pendingChallenge && data.activeUser?.id === pendingChallenge.challenger);
  const canCurateSelectedQuestion = ["Owner", "Moderator"].includes(selectedQuestionCommunity?.activeUserRole ?? "");
  const canClosePoll = Boolean(selectedQuestion?.poll && data.activeUser && canCurateSelectedQuestion && isPollOpen);
  const canPostResult = Boolean(selectedQuestion?.poll && data.activeUser && canCurateSelectedQuestion && pollStatus === "Closed");
  const canChallengeQuestion = Boolean(
    selectedQuestion && data.activeUser && !isActiveUserProposer && !pendingChallenge && !heldChallenge &&
      ["Submitted", "Challenged", "Accepted"].includes(selectedQuestion.status)
  );
  const canRuleChallenge = Boolean(
    pendingChallenge && data.activeUser && canCurateSelectedQuestion && !isActiveUserProposer && !isActiveUserChallenger
  );
  const canAcceptQuestion = Boolean(
    selectedQuestion?.poll &&
      data.activeUser &&
      canCurateSelectedQuestion &&
      !isActiveUserProposer &&
      pollStatus === "Configured" &&
      ["Submitted", "Accepted"].includes(selectedQuestion.status) &&
      !pendingChallenge && !heldChallenge
  );
  const review = fundingCheck?.pollId === selectedQuestion?.poll?.id ? fundingCheck : undefined;
  const reviewable = Boolean(selectedQuestion?.poll?.result && !expired && !pendingResultChallenge && !heldResult &&
    !review?.blockedBy && !review?.decided &&
    ["Published", "Corrected"].includes(selectedQuestion.poll.result.finalStatus ?? "Published"));
  const canChallengeResult = Boolean(reviewable && data.activeUser);
  const canRuleResultChallenge = Boolean(pendingResultChallenge && data.activeUser && canCurateSelectedQuestion &&
    !isActiveUserProposer && pendingResultChallenge.challenger !== data.activeUser.id);
  const fundingHold = review?.hold ?? (!review && selectedQuestion?.poll?.result && selectedQuestion.audience === "Public" &&
    selectedQuestionCommunity?.visibility === "Public" ? "Checking the funding rules." : null);
  const canFinalizeAndArchive = reviewable && canCurateSelectedQuestion && !fundingHold;
  const ballotDisabledReason = expired ? "The appeal deadline passed without a verdict. The case is closed." : selectedQuestion?.poll
    ? !isPollOpen
      ? pollStatus === "Closed"
        ? "Voting has ended. No result has been posted."
        : pollStatus === "Configured"
        ? "Voting opens after a community guide checks the question."
        : `Voting is disabled while this vote is ${publicPollStatus(pollStatus)}.`
      : !data.activeUser
      ? "Log in to get a demo voting pass."
      : deadlinePassed
      ? "The deadline has passed on your device. The server checks when votes arrive."
      : credential
      ? ""
      : "Get a voting pass to try this ballot."
    : "Voting has not been set up for this question yet.";
  const proposedDataUnionPolicy = (dataUnion?.policies ?? []).find((policy) => policy.status === "Proposed") ?? null;
  const activeDataUnionPolicy = dataUnion?.activePolicy ?? null;
  const activeUserDataUnionConsents = (dataUnion?.consents ?? []).filter(
    (consent) => consent.status === "Active" && consent.userId === data.activeUser?.id
  );
  const userHasDataUnionConsent = activeUserDataUnionConsents.some((consent) => consent.policyId === activeDataUnionPolicy?.id);
  const firstPublishedDataProduct = (dataUnion?.products ?? []).find((product) => product.status === "Published") ?? null;
  const firstApprovedDataUnionBuyer = (dataUnion?.buyers ?? []).find((buyer) => buyer.status === "Approved") ?? null;
  const firstActiveDataUnionGrant = (dataUnion?.accessGrants ?? []).find((grant) => grant.status === "Active") ?? null;
  const firstUnsettledDataUnionGrant =
    (dataUnion?.accessGrants ?? []).find(
      (grant) => grant.status === "Active" && !(dataUnion?.settlements ?? []).some((settlement) => settlement.accessGrantId === grant.id && settlement.status === "Settled")
    ) ?? null;
  const firstClaimableDataUnionClaim = (dataUnion?.claims ?? []).find((claim) => claim.role === "Participant" && claim.status === "Claimable") ?? null;
  const proposedAdoptionPolicy = (adoption?.policies ?? []).find((policy) => policy.status === "Proposed") ?? null;
  const activeAdoptionPolicy = adoption?.activePolicies?.[0] ?? null;
  const selectedResultId = selectedQuestion?.poll?.result?.id;
  const canStewardDataUnion = Boolean(data.activeUser && selectedQuestionCommunity && canCurateSelectedQuestion);
  const canConsentToDataUnion = Boolean(data.activeUser && activeDataUnionPolicy && !userHasDataUnionConsent);
  const canWithdrawDataUnionConsent = Boolean(data.activeUser && activeUserDataUnionConsents.length);
  const canApproveDataUnionBuyer = Boolean(canStewardDataUnion && activeDataUnionPolicy && !firstApprovedDataUnionBuyer);
  const canPublishDataUnionProduct = Boolean(canStewardDataUnion && activeDataUnionPolicy && selectedResultId && !firstPublishedDataProduct);
  const canGrantDataUnionAccess = Boolean(canStewardDataUnion && firstPublishedDataProduct && firstApprovedDataUnionBuyer && !firstActiveDataUnionGrant);
  const canRecordDataUnionSettlement = Boolean(canStewardDataUnion && firstUnsettledDataUnionGrant);
  const canClaimDataUnionReward = Boolean(data.activeUser && firstClaimableDataUnionClaim);
  const canPost = Boolean(
    data.activeUser &&
      composeCommunity &&
      (composeCommunity.kind === "Profile"
        ? composeCommunity.profileUserId === data.activeUser.id
        : composeCommunity.visibility === "Public" || composeCommunity.isMember) &&
      (questionDraft.audience !== "Members" || (composeCommunity.kind !== "Profile" && composeCommunity.isMember))
  );

  const filteredFeedItems = useMemo(() => {
    const matchesQuestion = (question: Question) => {
      if (feedMode === "open") return question.poll?.status === "Open";
      if (feedMode === "review") {
        return (
          question.poll?.status === "Configured" || ["Submitted", "Challenged", "Amendment", "Accepted"].includes(question.status)
        );
      }
      if (feedMode === "results") {
        return question.status === "Archived" || question.poll?.status === "ResultPublished" || Boolean(question.poll?.result);
      }
      return true;
    };
    return feedItems.filter((item) => feedMode === "home" || (item.question ? matchesQuestion(item.question) : false));
  }, [feedItems, feedMode]);

  useEffect(() => {
    if (!composeCommunityId && composeTargets.length) {
      setComposeCommunityId(profileTarget?.id ?? data.communities.find((community) => community.id === "community-vancouver")?.id ?? composeTargets[0].id);
    }
  }, [composeCommunityId, composeTargets, data.communities, profileTarget?.id]);

  useEffect(() => {
    if (feedScopeTouched || !data.activeUser) return;
    setFeedScope("for-you");
  }, [data.activeUser, feedScopeTouched]);

  useEffect(() => {
    if (!questionId) return;
    let active = true;
    let loading = false;
    let timer: number, watching = false;
    const check = () => { if (watching && !document.hidden) void loadQuestion(true); };
    async function loadQuestion(background = false) {
      if (loading) return;
      window.clearTimeout(timer);
      loading = true;
      if (!background) setDirectQuestionLoading(true);
      try {
        const params = new URLSearchParams();
        if (data.activeUser?.id) params.set("userId", data.activeUser.id);
        const suffix = params.toString() ? `?${params.toString()}` : "";
        const payload = await apiCall<{ question: Question }>(`/questions/${questionId}${suffix}`);
        if (active) {
          setDirectQuestion(payload.question);
          // Only a new server snapshot can confirm expiry and the refund.
          const flags = [...payload.question.challenges, ...(payload.question.poll?.resultChallenges ?? [])];
          const renewal = payload.question.resubmission;
          const waiting = data.activeUser?.id === payload.question.proposer && renewal?.eligibleAt &&
            !renewal.ready && !renewal.submissionId && !renewal.successorQuestionId;
          const reviewing = renewal?.submissionStatus === "Pending" || renewal?.submissionStatus === "Appealed";
          const escrow = flags.some(awaitingSettlement);
          watching = escrow || !!waiting || reviewing;
          if (watching) {
            const until = waiting ? Date.parse(renewal!.eligibleAt!) - Date.now() : 0;
            timer = window.setTimeout(check, escrow ? 5000 : until > 0 ? Math.min(until + 50, 86400000) : 15000);
          }
        }
      } catch (questionError) {
        if (!active) return;
        if (background && questionError instanceof TypeError) {
          timer = window.setTimeout(check, 5000);
          return;
        }
        setDirectQuestion(null);
        data.setMessage(questionError instanceof Error ? questionError.message : "Question failed to load");
      } finally {
        loading = false;
        if (active) setDirectQuestionLoading(false);
      }
    }
    void loadQuestion();
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [data.activeUser?.id, questionId, feedRefreshNonce, review?.publishedAt ?? null, review?.blockedBy ?? null, Boolean(review?.decided)]);

  useEffect(() => {
    setCredential(null);
  }, [data.activeUser?.id, selectedQuestion?.id, selectedQuestion?.version, selectedQuestion?.poll?.id]);

  useEffect(() => {
    if (questionId) return;
    // The saved feed and spectator stream have separate requests. Recover
    // either one after an interruption without repeating a write.
    const reconnect = () => {
      if (data.error) void data.refresh();
      setFeedRefreshNonce(value => value + 1);
    };
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, [questionId, data.error, data.selectedCommunityId]);

  useEffect(() => {
    let active = true;
    async function loadFeed() {
      setFeedLoading(true);
      setFeedFailed(false);
      try {
        const params = new URLSearchParams();
        params.set("mode", feedScope);
        if (data.activeUser?.id) params.set("userId", data.activeUser.id);
        if (feedScope === "profile") {
          if (!data.activeUser?.id) {
            setFeedItems([]);
            return;
          }
          params.set("profileUserId", data.activeUser.id);
        }
        if (feedScope === "community") {
          const communityId = data.selectedCommunityId !== "all" ? data.selectedCommunityId : data.communities[0]?.id;
          if (!communityId) {
            setFeedItems([]);
            return;
          }
          params.set("communityId", communityId);
        }
        const payload = await apiCall<{ items: FeedItem[] }>(`/feed?${params.toString()}`);
        if (!active) return;
        setFeedItems(payload.items ?? []);
      } catch {
        if (!active) return;
        setFeedItems([]);
        setFeedFailed(true);
      } finally {
        if (active) setFeedLoading(false);
      }
    }
    void loadFeed();
    return () => {
      active = false;
    };
  }, [feedScope, data.activeUser?.id, data.selectedCommunityId, data.communities, feedRefreshNonce]);

  useEffect(() => {
    if (questionId) return;
    const deadlines = feedQuestions.flatMap(q => {
      const goal = q.funding;
      if (goal?.status !== "AwaitingVote" || !goal.releaseAt) return [];
      const times = [Date.parse(goal.releaseAt)];
      if (goal.challengeOpen && goal.challengeEndsAt) times.push(Date.parse(goal.challengeEndsAt));
      return times;
    }).filter(Number.isFinite);
    if (!deadlines.length) return;
    // Refresh once at the closest deadline. Avoid assuming a payment or
    // release from a client-side clock that may be ahead of the API.
    const remaining = Math.min(...deadlines) - Date.now();
    const refresh = () => setFeedRefreshNonce(value => value + 1);
    const resume = () => { if (!document.hidden) refresh(); };
    const timer = window.setTimeout(refresh, remaining > 0 ? Math.min(remaining + 100, 86_400_000) : 30_000);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [questionId, feedQuestions]);

  useEffect(() => {
    if (selectedQuestionId && feedQuestions.some((question) => question.id === selectedQuestionId)) return;
    setSelectedQuestionId(feedQuestions[0]?.id ?? "");
  }, [feedQuestions, selectedQuestionId]);

  useEffect(() => {
    if (!selectedQuestion?.id) {
      setDiscussion([]);
      return;
    }
    const params = new URLSearchParams();
    if (data.activeUser?.id) params.set("userId", data.activeUser.id);
    void apiCall<{ discussion: DiscussionPost[] }>(`/questions/${selectedQuestion.id}/discussion?${params.toString()}`)
      .then((payload) => setDiscussion(payload.discussion ?? []))
      .catch(() => setDiscussion([]));
  }, [selectedQuestion?.id, data.activeUser?.id]);

  useEffect(() => {
    if (!selectedQuestion?.id) {
      setCivicRecord(null);
      setReplayCheck(null);
      setAuditMessage("");
      return;
    }
    let active = true;
    setAuditLoading(true);
    setAuditMessage("");
    Promise.all([
      apiCall<CivicRecord>(`/public/questions/${selectedQuestion.id}/civic-record`),
      apiCall<ReplayCheck>(`/public/questions/${selectedQuestion.id}/replay-check`)
    ])
      .then(([record, replay]) => {
        if (!active) return;
        setCivicRecord(record);
        setReplayCheck(replay);
      })
      .catch((error) => {
        if (!active) return;
        setCivicRecord(null);
        setReplayCheck(null);
        setAuditMessage(error instanceof Error ? error.message : "Proof records are unavailable for this question.");
      })
      .finally(() => {
        if (active) setAuditLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedQuestion?.id]);

  useEffect(() => {
    if (!selectedQuestionCommunity?.id) {
      setDataUnion(null);
      setDataUnionMessage("");
      return;
    }
    let active = true;
    setDataUnionLoading(true);
    setDataUnionMessage("");
    const params = new URLSearchParams();
    if (data.activeUser?.id) params.set("userId", data.activeUser.id);
    apiCall<DataUnionSummary>(`/communities/${selectedQuestionCommunity.id}/data-union?${params.toString()}`)
      .then((payload) => {
        if (!active) return;
        setDataUnion(payload);
      })
      .catch((error) => {
        if (!active) return;
        setDataUnion(null);
        setDataUnionMessage(error instanceof Error ? error.message : "Rewards records are unavailable for this community.");
      })
      .finally(() => {
        if (active) setDataUnionLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedQuestionCommunity?.id, data.activeUser?.id]);

  useEffect(() => {
    if (!selectedQuestionCommunity?.id) {
      setAdoption(null);
      setAdoptionMessage("");
      return;
    }
    let active = true;
    setAdoptionLoading(true);
    setAdoptionMessage("");
    const params = new URLSearchParams();
    if (data.activeUser?.id) params.set("userId", data.activeUser.id);
    apiCall<AdoptionSummary>(`/communities/${selectedQuestionCommunity.id}/adoption?${params.toString()}`)
      .then((payload) => {
        if (active) setAdoption(payload);
      })
      .catch((error) => {
        if (!active) return;
        setAdoption(null);
        setAdoptionMessage(error instanceof Error ? error.message : "Next-step rules are unavailable for this community.");
      })
      .finally(() => {
        if (active) setAdoptionLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedQuestionCommunity?.id, data.activeUser?.id]);

  async function loadDataUnion(communityId: string) {
    const params = new URLSearchParams();
    if (data.activeUser?.id) params.set("userId", data.activeUser.id);
    return apiCall<DataUnionSummary>(`/communities/${communityId}/data-union?${params.toString()}`);
  }

  async function refreshDataUnion() {
    if (!selectedQuestionCommunity?.id) return;
    setDataUnion(await loadDataUnion(selectedQuestionCommunity.id));
  }

  async function refreshAdoption() {
    if (!selectedQuestionCommunity?.id) return;
    const params = new URLSearchParams();
    if (data.activeUser?.id) params.set("userId", data.activeUser.id);
    setAdoption(await apiCall<AdoptionSummary>(`/communities/${selectedQuestionCommunity.id}/adoption?${params.toString()}`));
  }

  async function selectCommunity(communityId: string) {
    setFeedScopeTouched(true);
    setFeedScope(communityId === "all" ? "for-you" : "community");
    data.setSelectedCommunityId(communityId);
    await data.refresh(data.activeUserId, communityId);
    setFeedRefreshNonce((value) => value + 1);
  }

  async function followCommunity(community: Community) {
    if (!data.activeUser) {
      router.push("/login");
      return;
    }
    setPending(true);
    try {
      await apiCall(`/communities/${community.id}/follow`, { method: "POST", body: JSON.stringify({ userId: data.activeUser.id }) });
      data.setMessage(`${data.activeUser.displayName} is following ${community.kind === "Profile" ? "@" : "p/"}${community.slug.replace(/^user-/, "")}.`);
      await data.refresh(data.activeUser.id, data.selectedCommunityId);
      setFeedRefreshNonce((value) => value + 1);
    } catch (followError) {
      data.setMessage(followError instanceof Error ? followError.message : "Follow failed");
    } finally {
      setPending(false);
    }
  }

  async function followProfile(profile: DiscoveryCommunity) {
    if (!data.activeUser) {
      router.push("/login");
      return;
    }
    if (!profile.profileUserId) return;
    setPending(true);
    try {
      await apiCall(`/users/${profile.profileUserId}/follow`, { method: "POST", body: JSON.stringify({ userId: data.activeUser.id }) });
      data.setMessage(`${data.activeUser.displayName} is following @${profile.slug.replace(/^user-/, "")}.`);
      await data.refresh(data.activeUser.id, data.selectedCommunityId);
      setFeedRefreshNonce((value) => value + 1);
    } catch (followError) {
      data.setMessage(followError instanceof Error ? followError.message : "Follow failed");
    } finally {
      setPending(false);
    }
  }

  async function joinCommunity(community: Community) {
    if (!data.activeUser) {
      router.push("/login");
      return;
    }
    setPending(true);
    try {
      await apiCall(`/communities/${community.id}/join`, { method: "POST", body: JSON.stringify({ userId: data.activeUser.id }) });
      data.setMessage(`${data.activeUser.displayName} joined ${community.name}.`);
      await data.refresh(data.activeUser.id, community.id);
      setFeedRefreshNonce((value) => value + 1);
    } catch (joinError) {
      data.setMessage(joinError instanceof Error ? joinError.message : "Join failed");
    } finally {
      setPending(false);
    }
  }

  async function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data.activeUser || !composeCommunity || !canPost) return;
    setPending(true);
    try {
      const payload = {
        ...questionDraft,
        audience: membersOnly ? "Members" : questionDraft.audience,
        proposer: data.activeUser.id,
        communityId: composeCommunity.id,
        topicIds: [composeCommunity.kind === "Profile" ? "profile" : "community", composeCommunity.slug.replace(/^user-/, "")],
        geoScope: composeCommunity.name,
        methodologyLabel:
          composeCommunity.kind === "Profile"
            ? `Answered by ${data.activeUser.displayName}'s audience who chose to take part`
            : `Answered by ${composeCommunity.name} members who chose to take part`,
        credentialSchemaId: composeCommunity.credentialSchemaId
      };
      const created = await apiCall<{ question: Question } | { submission: { id: string } }>("/questions", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      setQuestionDraft(emptyQuestion);
      setComposeOpen(false);
      if ("submission" in created) {
        router.push("/moderation?mine=1");
        return;
      }
      setSelectedQuestionId(created.question.id);
      data.setMessage("Question asked and sent for review.");
      await data.refresh(data.activeUser.id, composeCommunity.id);
      setFeedScope(composeCommunity.kind === "Profile" ? "profile" : "community");
      setFeedRefreshNonce((value) => value + 1);
      router.push(`/q/${created.question.id}`);
    } catch (postError) {
      data.setMessage(postError instanceof Error ? postError.message : "Question could not be posted");
    } finally {
      setPending(false);
    }
  }

  async function postDiscussion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedQuestion || !data.activeUser || !discussionDraft.trim()) return;
    await apiCall(`/questions/${selectedQuestion.id}/discussion`, {
      method: "POST",
      body: JSON.stringify({ authorId: data.activeUser.id, kind: "Comment", body: discussionDraft })
    });
    setDiscussionDraft("");
    data.setMessage("Comment posted.");
    const params = new URLSearchParams();
    params.set("userId", data.activeUser.id);
    const payload = await apiCall<{ discussion: DiscussionPost[] }>(`/questions/${selectedQuestion.id}/discussion?${params.toString()}`);
    setDiscussion(payload.discussion ?? []);
    await data.refresh(data.activeUser.id, data.selectedCommunityId);
    setFeedRefreshNonce((value) => value + 1);
  }

  async function runCivicAction(action: () => Promise<void>) {
    setPending(true);
    try {
      await action();
    } catch (actionError) {
      data.setMessage(actionError instanceof Error ? actionError.message : "Action failed");
    } finally {
      setPending(false);
    }
  }

  async function refreshSelectedQuestion() {
    await data.refresh(data.activeUser?.id ?? data.activeUserId, data.selectedCommunityId);
    setFeedRefreshNonce((value) => value + 1);
  }

  async function settleBonds(result = false) {
    const challenge = result ? heldResult : heldChallenge;
    if (!selectedQuestion || !challenge || !data.activeUser || (result && !selectedQuestion.poll)) return;
    const base = result ? `/polls/${selectedQuestion.poll!.id}/results` : `/questions/${selectedQuestion.id}`;
    await apiCall(`${base}/challenges/${challenge.id}/settle`, {
      method: "POST", body: JSON.stringify({ curator: data.activeUser.id })
    });
    data.setMessage("The final ruling has been settled.");
    await refreshSelectedQuestion();
  }

  async function challengeQuestion() {
    if (!selectedQuestion || !data.activeUser) return;
    const payload = await apiCall<{ stakedPc: string }>(`/questions/${selectedQuestion.id}/challenges`, {
      method: "POST",
      body: JSON.stringify({ challenger: data.activeUser.id })
    });
      data.setMessage("Question flagged for review.");
    await refreshSelectedQuestion();
  }

  async function ruleChallenge(ruling: "Rejected" | "Sustained") {
    if (!selectedQuestion || !pendingChallenge || !data.activeUser) return;
    await apiCall(`/questions/${selectedQuestion.id}/challenges/${pendingChallenge.id}/ruling`, {
      method: "POST",
      body: JSON.stringify({
        ruling,
        juror: data.activeUser.id,
        resolution:
          ruling === "Sustained"
            ? "The flag is kept from the social client review panel."
            : "The flag is cleared from the social client review panel."
      })
    });
    data.setMessage(ruling === "Sustained" ? "Flag kept." : "Flag cleared.");
    await refreshSelectedQuestion();
  }

  async function acceptQuestion() {
    if (!selectedQuestion || !data.activeUser) return;
    await apiCall(`/questions/${selectedQuestion.id}/accept`, {
      method: "POST",
      body: JSON.stringify({ curator: data.activeUser.id })
    });
    data.setMessage("Question checked. Voting is open.");
    await refreshSelectedQuestion();
  }

  async function issueCredential() {
    if (!data.activeUser || !isPollOpen || deadlinePassed) return;
    const payload = await apiCall<{ credential: { credentialId: string; secret: string } }>("/credentials/demo-resident", {
      method: "POST",
      body: JSON.stringify({
        holderAlias: data.activeUser.id,
        schemaId: selectedQuestionCommunity?.credentialSchemaId ?? undefined
      })
    });
    setCredential({ credentialId: payload.credential.credentialId, credentialSecret: payload.credential.secret });
    data.setMessage("Voting pass issued.");
  }

  async function vote(response: BallotResponse, representedCommunityId: string | undefined, requestId: string): Promise<DemoSubmissionStatus> {
    if (!selectedQuestion?.poll || !credential) throw new Error("Keep the voting pass for this question available to check or retry.");
    setPending(true);
    try {
      const reply = await apiCall(`/polls/${selectedQuestion.poll.id}/vote`,
        submissionRequest({ ...credential, response, representedCommunityId, requestId }));
      const confirmed = readSubmission(reply, { pollId: selectedQuestion.poll.id, questionId: selectedQuestion.id });
      data.setMessage("Demo vote accepted. The count comes later.");
      return confirmed;
    } finally { setPending(false); }
  }

  async function checkSubmission(requestId: string): Promise<DemoSubmissionStatus> {
    if (!selectedQuestion?.poll || !credential) throw new Error("A current voting pass for this question is needed here.");
    const reply = await apiCall(`/polls/${selectedQuestion.poll.id}/submission-status`,
      submissionRequest({ ...credential, requestId }));
    return readSubmission(reply);
  }

  async function closeVoting() {
    if (!selectedQuestion?.poll || !data.activeUser || !canClosePoll) return;
    await apiCall(`/polls/${selectedQuestion.poll.id}/close`, {
      method: "POST",
      body: JSON.stringify({ curator: data.activeUser.id, simulateDeadline: !deadlinePassed })
    });
    data.setMessage("Voting closed. No totals were posted.");
    await refreshSelectedQuestion();
  }

  async function countAndPost() {
    if (!selectedQuestion?.poll || !data.activeUser || !canPostResult) return;
    try {
      await apiCall(`/polls/${selectedQuestion.poll.id}/tally`, {
        method: "POST",
        body: JSON.stringify({ curator: data.activeUser.id })
      });
      data.setMessage("Votes counted. The demo result is posted for review.");
    } catch (error) {
      throw resultActionError(error);
    } finally {
      await refreshSelectedQuestion();
    }
  }

  async function challengeResult() {
    if (!selectedQuestion?.poll || !data.activeUser) return;
    const payload = await apiCall<{ stakedPc: string }>(`/polls/${selectedQuestion.poll.id}/results/challenges`, {
      method: "POST",
      body: JSON.stringify({
        challenger: data.activeUser.id,
        reasonCode: "PrivacyThresholdViolation",
        evidence: "Review the published privacy report before finalization."
      })
    });
    data.setMessage("Result flagged for review.");
    await refreshSelectedQuestion();
  }

  async function ruleResultChallenge(ruling: "Rejected" | "Sustained") {
    if (!selectedQuestion?.poll || !pendingResultChallenge || !data.activeUser) return;
    await apiCall(`/polls/${selectedQuestion.poll.id}/results/challenges/${pendingResultChallenge.id}/ruling`, {
      method: "POST",
      body: JSON.stringify({
        ruling,
        juror: data.activeUser.id,
        resolution:
          ruling === "Sustained"
            ? "Privacy review sustained from the social client review panel."
            : "Privacy review rejected from the social client review panel."
      })
    });
    data.setMessage(ruling === "Sustained" ? "Result flag kept." : "Result flag cleared.");
    await refreshSelectedQuestion();
  }

  async function finalizeAndArchive() {
    if (!selectedQuestion?.poll || !data.activeUser || !canFinalizeAndArchive) return;
    await apiCall(`/polls/${selectedQuestion.poll.id}/finalize`, { method: "POST", body: JSON.stringify({ curator: data.activeUser.id }) });
    await apiCall(`/questions/${selectedQuestion.id}/archive`, { method: "POST", body: JSON.stringify({ curator: data.activeUser.id }) });
    data.setMessage("Final result saved to the public record.");
    await refreshSelectedQuestion();
  }

  async function proposeDataUnionPolicy() {
    if (!selectedQuestionCommunity || !data.activeUser) return;
    await apiCall(`/communities/${selectedQuestionCommunity.id}/data-union/policies`, {
      method: "POST",
      body: JSON.stringify({
        steward: data.activeUser.id,
        title: `${selectedQuestionCommunity.name} reward rules`.slice(0, 140),
        purpose: "Allow people to opt in to demo reports under these community rules.",
        minimumCohortSize: 1,
        revenueSplit: { communityTreasuryPercent: 55, participantPoolPercent: 25, pollAuthorRoyaltyPercent: 10, operatorPoolPercent: 10 }
      })
    });
    data.setMessage("Reward rules suggested.");
    await refreshDataUnion();
  }

  async function activateDataUnionPolicy() {
    if (!selectedQuestionCommunity || !data.activeUser || !proposedDataUnionPolicy) return;
    await apiCall(`/communities/${selectedQuestionCommunity.id}/data-union/policies/${proposedDataUnionPolicy.id}/activate`, {
      method: "POST",
      body: JSON.stringify({
        steward: data.activeUser.id,
        activationRecord: "Community guide turned on the reward rules from the social client."
      })
    });
    data.setMessage("Reward rules turned on.");
    await refreshDataUnion();
  }

  async function recordDataUnionConsent() {
    if (!selectedQuestionCommunity || !data.activeUser || !activeDataUnionPolicy) return;
    await apiCall(`/communities/${selectedQuestionCommunity.id}/data-union/consents`, {
      method: "POST",
      body: JSON.stringify({
        userId: data.activeUser.id,
        policyId: activeDataUnionPolicy.id,
        scope: "AggregateAnalytics",
        consentStatement: "I opt in to demo community reports under these reward rules."
      })
    });
    data.setMessage("Rewards opt-in recorded.");
    await refreshDataUnion();
  }

  async function withdrawDataUnionConsent() {
    if (!selectedQuestionCommunity || !data.activeUser || !activeUserDataUnionConsents.length) return;
    try {
      for (const consent of activeUserDataUnionConsents) {
        await apiCall(`/communities/${selectedQuestionCommunity.id}/data-union/consents/${consent.id}/revoke`, {
          method: "POST",
          body: JSON.stringify({
            userId: data.activeUser.id,
            revocationReason: "I withdraw permission for future optional community reports."
          })
        });
      }
      data.setMessage("Report opt-in withdrawn. Existing copies may remain; earned rewards stay owed.");
    } finally {
      await refreshDataUnion();
    }
  }

  async function approveDataUnionBuyer() {
    if (!selectedQuestionCommunity || !data.activeUser) return;
    await apiCall(`/communities/${selectedQuestionCommunity.id}/data-union/buyers`, {
      method: "POST",
      body: JSON.stringify({
        steward: data.activeUser.id,
        buyerId: "public-interest-research-lab",
        buyerType: "ResearchPartner",
        allowedProductTypes: ["AggregateResultDataset"],
        approvedPurpose: "Study combined demo answers and avoid trying to identify voters.",
        eligibilityEvidence: "Demo community guide approval for a public-interest research customer.",
        licenseTemplate: "AggregateResearch",
        licenseTerms: "Use only the combined results. Do not identify or rebuild individual responses."
      })
    });
    data.setMessage("Customer approved for rewards reports.");
    await refreshDataUnion();
  }

  async function publishDataUnionProduct() {
    if (!selectedQuestionCommunity || !data.activeUser || !activeDataUnionPolicy || !selectedQuestion || !selectedResultId) return;
    await apiCall(`/communities/${selectedQuestionCommunity.id}/data-union/products`, {
      method: "POST",
      body: JSON.stringify({
        steward: data.activeUser.id,
        policyId: activeDataUnionPolicy.id,
        resultId: selectedResultId,
        productType: "AggregateResultDataset",
        title: `${selectedQuestion.title} combined answer`.slice(0, 140),
        description: "Combined demo totals, method notes, and proof links for approved customers.",
        methodology: "Built only from the public result receipt and proof record.",
        pricePc: 1000
      })
    });
    data.setMessage("Rewards report published.");
    await refreshDataUnion();
  }

  async function grantDataUnionAccess() {
    if (!selectedQuestionCommunity || !data.activeUser || !firstPublishedDataProduct || !firstApprovedDataUnionBuyer) return;
    await apiCall(`/communities/${selectedQuestionCommunity.id}/data-union/products/${firstPublishedDataProduct.id}/access-grants`, {
      method: "POST",
      body: JSON.stringify({
        steward: data.activeUser.id,
        buyerId: firstApprovedDataUnionBuyer.buyerId,
        buyerType: firstApprovedDataUnionBuyer.buyerType,
        accessPurpose: "Study combined demo answers and avoid trying to identify voters.",
        licenseTemplate: "AggregateResearch",
        paymentPc: firstPublishedDataProduct.pricePc
      })
    });
    data.setMessage("Report sharing recorded.");
    await refreshDataUnion();
  }

  async function recordDataUnionSettlement() {
    if (!selectedQuestionCommunity || !data.activeUser || !firstUnsettledDataUnionGrant) return;
    await apiCall(`/communities/${selectedQuestionCommunity.id}/data-union/access-grants/${firstUnsettledDataUnionGrant.id}/settlements`, {
      method: "POST",
      body: JSON.stringify({
        steward: data.activeUser.id,
        rail: "ExternalReference",
        unit: "PC",
        amountPc: firstUnsettledDataUnionGrant.paymentPc,
        feesPc: 0,
        externalReference: `demo-settlement-${firstUnsettledDataUnionGrant.id}`,
        settlementProof: "Demo external payment reference recorded by the community guide.",
        status: "Settled"
      })
    });
    data.setMessage("Payment recorded and rewards are ready to claim.");
    await refreshDataUnion();
  }

  async function claimDataUnionReward() {
    if (!selectedQuestionCommunity || !data.activeUser || !firstClaimableDataUnionClaim) return;
    await apiCall(`/communities/${selectedQuestionCommunity.id}/data-union/access-grants/${firstClaimableDataUnionClaim.accessGrantId}/claims`, {
      method: "POST",
      body: JSON.stringify({
        demoClaimantId: data.activeUser.id,
        destinationAccount: data.activeUser.smartAccountAddress ?? data.activeUser.id
      })
    });
    data.setMessage("Reward claimed.");
    await refreshDataUnion();
  }

  async function proposeRecognizedPolicy() {
    if (!selectedQuestionCommunity || !data.activeUser) return;
    await apiCall(`/communities/${selectedQuestionCommunity.id}/adoption/proposals`, {
      method: "POST",
      body: JSON.stringify({
        steward: data.activeUser.id,
        authorityLevel: "Recognized",
        eligibleQuestionTypes: ["community", selectedQuestionCommunity.slug],
        credentialSchemaIds: [selectedQuestionCommunity.credentialSchemaId],
        quorumRule: "Community guide recognition for this local demo.",
        approvalRule: "Community guide turns the rule on under a public record."
      })
    });
    data.setMessage("Next-step rule suggested.");
    await refreshAdoption();
  }

  async function activateRecognizedPolicy() {
    if (!selectedQuestionCommunity || !data.activeUser || !proposedAdoptionPolicy) return;
    await apiCall(`/communities/${selectedQuestionCommunity.id}/adoption/policies/${proposedAdoptionPolicy.id}/activate`, {
      method: "POST",
      body: JSON.stringify({
        steward: data.activeUser.id,
        adoptionRecord: "Community guide turned on a next-step rule from the social client."
      })
    });
    data.setMessage("Next-step rule turned on.");
    await refreshAdoption();
  }

  async function suspendRecognizedPolicy() {
    if (!selectedQuestionCommunity || !data.activeUser || !activeAdoptionPolicy) return;
    await apiCall(`/communities/${selectedQuestionCommunity.id}/adoption/policies/${activeAdoptionPolicy.id}/suspend`, {
      method: "POST",
      body: JSON.stringify({
        steward: data.activeUser.id,
        reason: "Community guide paused a next-step rule from the social client pending review."
      })
    });
    data.setMessage("Next-step rule paused.");
    await refreshAdoption();
  }

  function renderComposeDialog() {
    if (!isComposeOpen) return null;

    return (
      <div className="modal-backdrop" role="presentation" onClick={() => setComposeOpen(false)}>
        <section className="panel compose-modal" role="dialog" aria-modal="true" aria-labelledby="compose-title" onClick={(event) => event.stopPropagation()}>
          <div className="composer-head">
            <div className="avatar small">{initials(data.activeUser?.displayName ?? "PC")}</div>
            <div>
              <h2 id="compose-title">{siteCopy.actions.askCrowd}</h2>
              <p className="muted">{data.activeUser ? `Asking as ${data.activeUser.displayName}` : "Log in to ask the crowd."}</p>
            </div>
            <button className="modal-close" type="button" aria-label="Close compose" onClick={() => setComposeOpen(false)}>
              <IconOnly icon={X} />
            </button>
          </div>
          {!data.activeUser ? (
            <div className="empty-state">
              <h3>Log in to ask a question</h3>
              <p>Ask a community to weigh in. Keep questions and answers fictional in this demo.</p>
              <div className="button-row">
                <Link className="button-link" href="/login">
                  <IconLabel icon={LogIn}>Log in</IconLabel>
                </Link>
                <Link className="button-link secondary" href="/signup">
                  <IconLabel icon={UserPlus}>Create account</IconLabel>
                </Link>
              </div>
            </div>
          ) : (
            <form className="compose-form" onSubmit={submitQuestion}>
              <label className="field-label">
                Post to
                <select
                  aria-label="Post destination"
                  value={composeCommunity?.id ?? ""}
                  onChange={(event) => {
                    setComposeCommunityId(event.target.value);
                    setQuestionDraft((current) => ({ ...current, audience: "Members" }));
                  }}
                >
                  {!composeCommunity ? <option value="" disabled>Choose a destination</option> : null}
                  {composeTargets.map((community) => (
                    <option key={community.id} value={community.id}>
                      {community.kind === "Profile" ? "My profile" : communityPathLabel(community)}
                    </option>
                  ))}
                </select>
              </label>
              {composeCommunity?.reviewPolicy?.enabled && (
                <div className="review-rule">
                  <b>Moderators review questions before posting</b>
                  <p>{composeCommunity.reviewPolicy.rule}</p>
                  <small>Check My questions for feedback. Voting stays closed until a separate review.</small>
                </div>
              )}
              <label className="field-label">
                Who can see it?
                <select
                  aria-label="Question audience"
                  disabled={membersOnly}
                  value={membersOnly ? "Members" : questionDraft.audience}
                  onChange={(event) => setQuestionDraft((current) => ({ ...current, audience: event.target.value as QuestionAudience }))}
                >
                  {composeCommunity?.kind === "Profile" && questionDraft.audience === "Members" ? (
                    <option value="Members" disabled>Choose an audience</option>
                  ) : null}
                  {!membersOnly ? <option value="Public">Everyone</option> : null}
                  {!membersOnly ? <option value="Followers">Followers</option> : null}
                  {composeCommunity?.kind !== "Profile" ? <option value="Members">Members</option> : null}
                </select>
              </label>
              <input
                aria-label="Question title"
                placeholder="What should this community decide or estimate?"
                value={questionDraft.title}
                onChange={(event) => setQuestionDraft((current) => ({ ...current, title: event.target.value }))}
                required
              />
              <textarea
                aria-label="Question body"
                placeholder="Add context. Keep it simple."
                value={questionDraft.body}
                onChange={(event) => setQuestionDraft((current) => ({ ...current, body: event.target.value }))}
                required
              />
              <details className="compose-advanced">
                <summary>More options</summary>
                {!membersOnly && questionDraft.audience === "Public" && (
                  <small>Want to crowdfund? Once voting opens, choose <b>Add a funding goal</b> below the ballot. Pledges use demo credits.</small>
                )}
                <label className="field-label">
                  How should results count?
                  <select
                    aria-label="Result mode"
                    value={questionDraft.resultMode}
                    onChange={(event) => setQuestionDraft((current) => ({ ...current, resultMode: event.target.value as PollResultMode }))}
                  >
                    <option value="ShowBoth">Show both people and communities</option>
                    <option value="PeopleVote">Count individual people</option>
                    <option value="CommunitiesSignal">Count community groups</option>
                  </select>
                </label>
                <label className="field-label">
                  Answer type
                  <select
                    aria-label="Answer type"
                    value={questionDraft.answerSchemaId}
                    onChange={(event) => setQuestionDraft((current) => ({ ...current, answerSchemaId: event.target.value }))}
                  >
                    {BuiltInAnswerSchemas.map((schema) => (
                      <option key={schema.answerSchemaId} value={schema.answerSchemaId}>
                        {schema.label}
                      </option>
                    ))}
                  </select>
                </label>
                <input
                  aria-label="Sponsor disclosure"
                  placeholder="Who is asking? (optional)"
                  value={questionDraft.sponsorDisclosure}
                  onChange={(event) => setQuestionDraft((current) => ({ ...current, sponsorDisclosure: event.target.value }))}
                />
              </details>
              <button className="wide-action" disabled={!canPost || pending} title={canPost ? undefined : "Check your membership, destination and audience before asking."}>
                <IconLabel icon={Send}>{composeCommunity?.reviewPolicy?.enabled ? "Send for review" : "Ask question"}</IconLabel>
              </button>
            </form>
          )}
        </section>
      </div>
    );
  }

  function renderQuestionDetail() {
    // Keep open review controls mounted during background updates on the
    // same public poll. Always hide a previous or restricted question.
    if (directQuestionLoading && questionId && (directQuestion?.id !== questionId ||
      directQuestion.audience !== "Public" || directQuestion.community?.visibility !== "Public")) {
      return (
        <div className="empty-state">
          <strong>Loading question</strong>
          <p>Opening the conversation and results.</p>
        </div>
      );
    }

    if (!selectedQuestion) {
      return (
        <div className="empty-state">
          <strong>Select a question</strong>
          <p>The conversation and results will open here.</p>
        </div>
      );
    }

    return (
      <>
        <section className="panel question-primary">
          <div className="statusline">
            <span>{publicQuestionStatus(selectedQuestion.status)}</span>
            <span>{expired ? (heldChallenge || heldResult ? "Appeal bond refunded" : "Bonds refunded") :
              isPollOpen && deadlinePassed ? "Deadline passed" : selectedQuestion.poll ? publicPollStatus(selectedQuestion.poll.status) : "No voting yet"}</span>
            <span>{publicAuthorityLabel(selectedQuestion.authorityLevel)}</span>
            <span>{publicResultModeLabel(selectedQuestion.resultMode)}</span>
          </div>
          <h1>{selectedQuestion.title}</h1>
          <p className="muted">{selectedQuestion.methodologyLabel}</p>
          <dl className="meta-grid">
            <div>
              <dt>Community</dt>
              <dd>
                {profileHrefForCommunity(selectedQuestion.community) ? (
                  <Link href={profileHrefForCommunity(selectedQuestion.community)}>
                    @{selectedQuestion.community?.slug?.replace(/^user-/, "") ?? "profile"}
                  </Link>
                ) : (
                  <>{compactCommunityLabel(selectedQuestion.community)}</>
                )}
              </dd>
            </div>
            <div>
              <dt>Votes</dt>
              <dd>{selectedQuestion.poll?.result?.turnout ?? "Count pending"}</dd>
            </div>
            <div>
              <dt>Draft</dt>
              <dd>{selectedQuestion.version}</dd>
            </div>
          </dl>
        </section>

        {selectedQuestion.resubmission && <QuestionRenewal key={[selectedQuestion.id, data.activeUser?.id].join("/")}
          id={selectedQuestion.id} title={selectedQuestion.title} author={selectedQuestion.proposer}
          actor={data.activeUser?.id} review={selectedQuestion.resubmission} apiCall={apiCall} refresh={refreshSelectedQuestion} />}
        {questionReview && <BondedAppeal challenge={questionReview} questionId={selectedQuestion.id} actor={data.activeUser?.id} proposer={selectedQuestion.proposer}
          base={"/questions/" + selectedQuestion.id} result={false} curator={canCurateSelectedQuestion}
          apiCall={apiCall} onRefresh={refreshSelectedQuestion} />}
        {resultReview && selectedQuestion.poll && <BondedAppeal challenge={resultReview} questionId={selectedQuestion.id} actor={data.activeUser?.id} proposer={selectedQuestion.proposer}
          base={"/polls/" + selectedQuestion.poll.id + "/results"} result curator={canCurateSelectedQuestion}
          apiCall={apiCall} onRefresh={refreshSelectedQuestion} />}

        <section className="panel vote-panel">
          <div className="group-heading">
            <h2>Vote</h2>
            {credential ? <p>Voting pass ready</p> : null}
          </div>
          <DemoVoteNotice closesAt={selectedQuestion.closesAt} />
          {data.activeUser ? (
            <>
              <div className="actions">
                <button type="button" onClick={() => void runCivicAction(issueCredential)} disabled={!isPollOpen || deadlinePassed || pending || Boolean(credential)}>
                  <IconLabel icon={BadgeCheck}>Get voting pass</IconLabel>
                </button>
              </div>
              <DemoBallot
                key={`${data.activeUser.id}:${selectedQuestion.id}:${selectedQuestion.version}:${selectedQuestion.poll?.id}:${credential?.credentialId ?? "no-pass"}`}
                question={selectedQuestion}
                communities={data.communities}
                activeAnswerSchema={activeAnswerSchema}
                disabledReason={ballotDisabledReason}
                actionPending={pending}
                canCheckSubmission={Boolean(credential)}
                onVote={vote}
                onCheckSubmission={checkSubmission}
              />
            </>
          ) : (
            <AuthRequiredCallout
              title="Log in to vote"
              body="Open your demo account to get a voting pass."
              actionLabel="Log in to vote"
            />
          )}
        </section>

        {selectedQuestion.poll && selectedQuestion.poll.status !== "Configured" && selectedQuestion.audience === "Public" && (
          <PollFunding key={`${selectedQuestion.poll.id}:${selectedQuestion.poll.status}:${data.activeUser?.id}`}
            actor={data.activeUser?.id} pollId={selectedQuestion.poll.id} closesAt={selectedQuestion.closesAt} apiCall={apiCall}
            onCheck={setFundingCheck} refreshNonce={feedRefreshNonce} />
        )}

        <section className="panel thread-panel">
          <div className="rail-heading">
            <h2>Thread</h2>
            <small>{discussion.length} notes</small>
          </div>
          {data.activeUser ? (
            <form className="stacked-form" onSubmit={postDiscussion}>
              <textarea
                aria-label="Discussion note"
                placeholder="Add context, a source, or a concern"
                value={discussionDraft}
                onChange={(event) => setDiscussionDraft(event.target.value)}
              />
              <button className="wide-action" disabled={!discussionDraft.trim()}>
                <IconLabel icon={MessageCircle}>Post comment</IconLabel>
              </button>
            </form>
          ) : (
            <AuthRequiredCallout title="Log in to comment" body="Sign in before adding context, sources, or concerns to this thread." actionLabel="Log in to comment" />
          )}
          <div className="discussion-list">
            {discussion.length ? (
              discussion.map((post) => (
                <article className="discussion-entry" key={post.id}>
                  <small>{publicDiscussionLabel(post.kind)}</small>
                  <p>{post.body}</p>
                </article>
              ))
            ) : (
              <div className="empty-state">
                <strong>No comments yet</strong>
              </div>
            )}
          </div>
        </section>

        <details className="panel civic-actions-panel advanced-panel">
          <summary>
            <span>Actions</span>
            <small>{data.activeUser ? `Acting as ${data.activeUser.displayName}` : "Sign in to act"}</small>
          </summary>
          {data.activeUser ? (
            <div className="action-groups">
              <section className="action-group">
                <div className="group-heading">
                  <h3>Question check</h3>
                  <p>Flag unclear wording, review flags, or open the question for voting.</p>
                </div>
                <div className="actions">
                  <button type="button" onClick={() => void runCivicAction(challengeQuestion)} disabled={!canChallengeQuestion || pending}>
                    <IconLabel icon={Flag}>Flag question</IconLabel>
                  </button>
                  <button type="button" onClick={() => void runCivicAction(() => ruleChallenge("Rejected"))} disabled={!canRuleChallenge || pending}>
                    <IconLabel icon={CheckCircle2}>Clear flag</IconLabel>
                  </button>
                  <button type="button" onClick={() => void runCivicAction(() => ruleChallenge("Sustained"))} disabled={!canRuleChallenge || pending}>
                    <IconLabel icon={ShieldCheck}>Keep flag</IconLabel>
                  </button>
                  <button type="button" onClick={() => void runCivicAction(acceptQuestion)} disabled={!canAcceptQuestion || pending}>
                    <IconLabel icon={Vote}>Open voting</IconLabel>
                  </button>
                </div>
                {pendingChallenge ? <small className="action-hint">Open flag: {pendingChallenge.reasonCode}</small> : null}
                {heldChallenge?.appealId ? <a className="back-link" href="#question-appeal">View question appeal</a> :
                  <SettlementPanel challenge={heldChallenge} canSettle={canCurateSelectedQuestion} pending={pending}
                    onSettle={() => void runCivicAction(() => settleBonds())} />}
              </section>
              <section className="action-group" id="result-actions">
                <div className="group-heading">
                  <h3>Results</h3>
                  <p>{resultActionHint(pollStatus)}</p>
                </div>
                <div className="actions">
                  <button type="button" onClick={() => void runCivicAction(closeVoting)} disabled={!canClosePoll || pending}>
                    <IconLabel icon={BarChart3}>{isPollOpen && deadlinePassed ? "Close voting" : "Simulate deadline"}</IconLabel>
                  </button>
                  <button type="button" onClick={() => void runCivicAction(countAndPost)} disabled={!canPostResult || pending}>
                    <IconLabel icon={BarChart3}>Count and post demo result</IconLabel>
                  </button>
                  <button type="button" onClick={() => void runCivicAction(challengeResult)} disabled={!canChallengeResult || pending}>
                    <IconLabel icon={Flag}>Flag result</IconLabel>
                  </button>
                  <button type="button" onClick={() => void runCivicAction(() => ruleResultChallenge("Rejected"))} disabled={!canRuleResultChallenge || pending}>
                    <IconLabel icon={CheckCircle2}>Clear result flag</IconLabel>
                  </button>
                  {canRuleResultChallenge && <button type="button" onClick={() => void runCivicAction(() => ruleResultChallenge("Sustained"))} disabled={pending}>
                    <IconLabel icon={ShieldCheck}>Keep result flag</IconLabel>
                  </button>}
                  <button type="button" onClick={() => void runCivicAction(finalizeAndArchive)} disabled={!canFinalizeAndArchive || pending}>
                    <IconLabel icon={Archive}>Save final result</IconLabel>
                  </button>
                </div>
                {pendingResultChallenge ? <small className="action-hint">Result flag open: {pendingResultChallenge.reasonCode}</small> : null}
                {fundingHold && canCurateSelectedQuestion &&
                  <small className="action-hint" role="status">{fundingHold} <a href="#funding">View pledge deadlines</a></small>}
                {heldResult?.appealId ? <a className="back-link" href="#result-appeal">View result appeal</a> :
                  <SettlementPanel result challenge={heldResult} canSettle={canCurateSelectedQuestion} pending={pending}
                    onSettle={() => void runCivicAction(() => settleBonds(true))} />}
              </section>
            </div>
          ) : (
            <AuthRequiredCallout title="Log in to act" body="Question checks and result actions belong to signed-in community members." actionLabel="Log in to act" />
          )}
        </details>

        <details className="panel advanced-panel">
          <summary>
            <span>Review the demo record</span>
            <small>Receipt and recorded steps</small>
          </summary>
          <CivicAuditPanel record={civicRecord} replay={replayCheck} loading={auditLoading} message={auditMessage} />
        </details>
        <details className="panel advanced-panel">
          <summary>
            <span>Rewards</span>
            <small>Reports and payments</small>
          </summary>
          <DataUnionPanel
            dataUnion={dataUnion}
            loading={dataUnionLoading}
            message={dataUnionMessage}
            actionPending={pending}
            canSteward={canStewardDataUnion}
            canConsent={canConsentToDataUnion}
            canWithdrawConsent={canWithdrawDataUnionConsent}
            canApproveBuyer={canApproveDataUnionBuyer}
            canPublishProduct={canPublishDataUnionProduct}
            canGrantAccess={canGrantDataUnionAccess}
            canRecordSettlement={canRecordDataUnionSettlement}
            canClaimReward={canClaimDataUnionReward}
            showActions={Boolean(data.activeUser)}
            onProposePolicy={() => void runCivicAction(proposeDataUnionPolicy)}
            onActivatePolicy={() => void runCivicAction(activateDataUnionPolicy)}
            onRecordConsent={() => void runCivicAction(recordDataUnionConsent)}
            onWithdrawConsent={() => void runCivicAction(withdrawDataUnionConsent)}
            onApproveBuyer={() => void runCivicAction(approveDataUnionBuyer)}
            onPublishProduct={() => void runCivicAction(publishDataUnionProduct)}
            onGrantAccess={() => void runCivicAction(grantDataUnionAccess)}
            onRecordSettlement={() => void runCivicAction(recordDataUnionSettlement)}
            onClaimReward={() => void runCivicAction(claimDataUnionReward)}
          />
          {!data.activeUser ? (
            <AuthRequiredCallout
              title="Log in for rewards"
              body="Signed-in members can manage their opt-in and review reward rules."
              actionLabel="Log in"
            />
          ) : null}
        </details>
        <details className="panel advanced-panel">
          <summary>
            <span>What happens next</span>
            <small>Community next-step rules</small>
          </summary>
          <AuthorityPolicyPanel
            adoption={adoption}
            loading={adoptionLoading}
            message={adoptionMessage}
            actionPending={pending}
            canSteward={canStewardDataUnion}
            showActions={Boolean(data.activeUser)}
            onProposeRecognized={() => void runCivicAction(proposeRecognizedPolicy)}
            onActivatePolicy={() => void runCivicAction(activateRecognizedPolicy)}
            onSuspendPolicy={() => void runCivicAction(suspendRecognizedPolicy)}
          />
          {!data.activeUser ? (
            <AuthRequiredCallout
              title="Log in for next-step rules"
              body="Community guides can propose or turn on what happens after a result."
              actionLabel="Log in"
            />
          ) : null}
        </details>
      </>
    );
  }

  if (questionId) {
    return (
      <section className="question-page">
        <Link className="back-link" href="/feed">
          <IconLabel icon={ArrowLeft}>Back to questions</IconLabel>
        </Link>
        {renderQuestionDetail()}
        <HelpRequest apiBase={apiBase} questionRef={selectedQuestion?.id} questionVersion={selectedQuestion?.version} questionBodyHash={selectedQuestion?.bodyHash} />
        {data.message ? <p className="message">{data.message}</p> : null}
        {data.error ? <p className="message warning-message">{data.error}</p> : null}
      </section>
    );
  }

  return (
    <section className={shown ? "social-page with-simulation" : "social-page"}>
      <aside className="social-rail">
        {shown && <FeedActivity key={shown.id} run={shown} onReview={demo.focusReview} />}
        <ProfileSummary user={data.activeUser} role={activeRole} preview />
        <section className="panel rail-panel">
          <div className="rail-heading">
            <h2>Communities</h2>
            <small>{data.discovery?.communityFollows.length ?? 0} followed</small>
          </div>
          <div className="community-list">
            {visibleRailCommunities.map((community) => {
              const discovered = data.discoveryByCommunityId.get(community.id);
              const followed = Boolean(discovered?.followedByActiveUser);
              return (
                <div key={community.id} className={`community-row${feedScope === "community" && data.selectedCommunityId === community.id ? " active" : ""}`}>
                  <button
                    className="community-select"
                    onClick={() => void selectCommunity(community.id)}
                    title={communityPathLabel(community)}
                    aria-label={`Choose ${community.name}. ${communityPathLabel(community)}.`}
                  >
                    <strong>{community.name}</strong>
                    <small>{community.questionCount} questions</small>
                  </button>
                  {!data.activeUser ? (
                    <Link className="mini-action secondary" href="/login">
                      <IconLabel icon={LogIn}>Log in</IconLabel>
                    </Link>
                  ) : community.visibility === "Private" && !community.isMember ? (
                    <button className="mini-action" disabled={pending} onClick={() => void joinCommunity(community)}>
                      <IconLabel icon={UsersRound}>Join</IconLabel>
                    </button>
                  ) : (
                    <button className="mini-action" disabled={pending || followed} onClick={() => void followCommunity(community)}>
                      <IconLabel icon={Heart}>{followed ? "Following" : "Follow"}</IconLabel>
                    </button>
                  )}
                </div>
              );
            })}
            {data.communities.length > visibleRailCommunities.length ? (
              <details className="rail-drawer community-browser">
                <summary>Browse all communities</summary>
                <label className="field-label compact-field community-jump">
                  Jump to community
                  <select
                    aria-label="Jump to community"
                    value={data.selectedCommunityId === "all" ? "" : data.selectedCommunityId}
                    onChange={(event) => {
                      if (event.target.value) void selectCommunity(event.target.value);
                    }}
                  >
                    <option value="">Choose any community</option>
                    {data.communities.map((community) => (
                      <option key={community.id} value={community.id}>
                        {communityPathLabel(community)}
                      </option>
                    ))}
                  </select>
                </label>
              </details>
            ) : null}
          </div>
        </section>
        <details className="panel rail-panel rail-drawer">
          <summary className="rail-heading">
            <h2>People</h2>
            <small>{data.discovery?.profiles?.length ?? 0} profiles</small>
          </summary>
          <div className="community-list">
            {(data.discovery?.profiles ?? [])
              .filter((profile) => profile.profileUserId !== data.activeUser?.id)
              .slice(0, 5)
              .map((profile) => (
                <div key={profile.id} className="community-row">
                  <Link className="community-select" href={profileHrefForDiscovery(profile)}>
                    <strong>@{profile.slug.replace(/^user-/, "")}</strong>
                    <small>
                      {profile.followerCount} followers · {profile.questionCount} questions
                    </small>
                  </Link>
                  {!data.activeUser ? (
                    <Link className="mini-action secondary" href="/login">
                      <IconLabel icon={LogIn}>Log in</IconLabel>
                    </Link>
                  ) : (
                    <button
                      className="mini-action"
                      disabled={pending || profile.followedByActiveUser}
                      onClick={() => void followProfile(profile)}
                    >
                      <IconLabel icon={Heart}>{profile.followedByActiveUser ? "Following" : "Follow"}</IconLabel>
                    </button>
                  )}
                </div>
              ))}
          </div>
        </details>
        <details className="panel rail-panel rail-drawer">
          <summary className="rail-heading">
            <h2>Topics</h2>
            <small>{data.discovery?.topicFollows.length ?? 0} followed</small>
          </summary>
          <div className="topic-list">
            {(data.discovery?.topics ?? []).slice(0, 6).map((topic) => (
              <div className="topic-pill" key={topic.topicId}>
                <strong>#{topic.topicId}</strong>
                <small>
                  {topic.questionCount} questions · {topic.followerCount} followers
                </small>
              </div>
            ))}
          </div>
        </details>
      </aside>

      <div className="social-main">
        <FeedControls demo={demo} />
        {shown && <FeedPosts key={shown.id} run={shown} focus={demo.review} />}

        <button className="compose-fab" type="button" aria-label="Ask a question" onClick={() => setComposeOpen(true)}>
          <IconOnly icon={Plus} />
        </button>
        {renderComposeDialog()}

        <section className="panel feed-list-panel">
          <div className="section-heading">
            <div>
              <h2>{feedScope === "profile" ? "My profile" : feedScope === "community" ? "This community" : feedScope === "global" ? "Everyone" : feedScope === "following" ? "Following" : "For You"}</h2>
              <p className="muted">{data.loading || feedLoading ? "Loading questions" : `${filteredFeedItems.length} visible ${filteredFeedItems.length === 1 ? "post" : "posts"}`}</p>
            </div>
          </div>
          <div className="feed-tabs" role="tablist" aria-label="Feed scopes">
            {[
              { key: "for-you", label: "For You" },
              { key: "global", label: "Everyone" },
              { key: "following", label: "Following" },
              { key: "profile", label: "My profile" }
            ].map((scope) => (
              <button
                key={scope.key}
                className={feedScope === scope.key ? "active" : ""}
                onClick={() => {
                  setFeedScopeTouched(true);
                  setFeedScope(scope.key as FeedScope);
                }}
                type="button"
              >
                {scope.label}
              </button>
            ))}
          </div>
          <details className="feed-filter-drawer">
            <summary>
              <span>Filter</span>
              <small>{feedMode === "home" ? "All" : feedMode === "open" ? "Voting" : feedMode === "review" ? "Checking" : "Results"}</small>
            </summary>
            <div className="feed-tabs" role="tablist" aria-label="Feed filters">
              {[
                { key: "home", label: "All" },
                { key: "open", label: "Voting" },
                { key: "review", label: "Checking" },
                { key: "results", label: "Results" }
              ].map((mode) => (
                <button
                  key={mode.key}
                  className={feedMode === mode.key ? "active" : ""}
                  onClick={() => setFeedMode(mode.key as FeedMode)}
                  type="button"
                >
                  {mode.label}
                  <small>{mode.key === "home" ? feedItems.length : filteredFeedItems.length}</small>
                </button>
              ))}
            </div>
          </details>
          <div className="post-list">
            {feedFailed ? (
              <div className="empty-state">
                <strong>Saved questions couldn’t load.</strong>
                <button type="button" onClick={() => setFeedRefreshNonce(value => value + 1)}>Retry saved feed</button>
              </div>
            ) : filteredFeedItems.length ? (
              filteredFeedItems.map((item) =>
                item.itemType === "question" && item.question ? (
                  <PostCard
                    key={item.id}
                    question={item.question}
                    href={`/q/${item.question.id}`}
                  />
                ) : item.itemType === "question" ? (
                  <LockedFeedItemCard key={item.id} item={item} />
                ) : (
                  <FeedActivityCard key={item.id} item={item} href={item.question ? `/q/${item.question.id}` : undefined} />
                )
              )
            ) : (
              <div className="empty-state">
                <strong>No questions here yet</strong>
                <p>Switch feeds or ask the first question.</p>
              </div>
            )}
          </div>
        </section>
        <HelpRequest apiBase={apiBase} />
        {data.message ? <p className="message">{data.message}</p> : null}
        {data.error ? <p className="message warning-message">{data.error}</p> : null}
      </div>

    </section>
  );
}

export function PublicProfilePageClient({ username }: { username: string }) {
  const router = useRouter();
  const data = useSocialData("all");
  const [profile, setProfile] = useState<UserAccount | null>(null);
  const [profileArtifactHash, setProfileArtifactHash] = useState("");
  const [badges, setBadges] = useState<ProfileBadge[]>([]);
  const [feedItems, setFeedItems] = useState<FeedItem[]>([]);
  const [selectedQuestionId, setSelectedQuestionId] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [feedRefreshNonce, setFeedRefreshNonce] = useState(0);

  const profileDiscovery = useMemo(
    () => (profile?.profileCommunityId ? data.discoveryByCommunityId.get(profile.profileCommunityId) ?? null : null),
    [data.discoveryByCommunityId, profile?.profileCommunityId]
  );
  const selectedQuestion = useMemo(
    () => feedItems.flatMap((item) => (item.question ? [item.question] : [])).find((question) => question.id === selectedQuestionId) ?? null,
    [feedItems, selectedQuestionId]
  );
  const fullQuestionCount = feedItems.filter((item) => item.question).length;
  const profileQuestionCount = Math.max(profileDiscovery?.questionCount ?? 0, fullQuestionCount);
  const lockedCount = feedItems.filter((item) => item.itemType === "question" && !item.question).length;
  const isOwnProfile = Boolean(profile && data.activeUser?.id === profile.id);
  const isFollowing = Boolean(profileDiscovery?.followedByActiveUser);

  useEffect(() => {
    let active = true;
    async function loadProfile() {
      setLoading(true);
      setError("");
      try {
        const profileData = await apiCall<ProfileResolveResponse>(`/profiles/resolve?username=${encodeURIComponent(username)}`);
        const params = new URLSearchParams();
        params.set("mode", "profile");
        params.set("profileUserId", profileData.profile.id);
        if (data.activeUser?.id) params.set("userId", data.activeUser.id);
        const feedData = await apiCall<{ items: FeedItem[] }>(`/feed?${params.toString()}`);
        if (!active) return;
        setProfile(profileData.profile);
        setBadges(profileData.badges ?? []);
        setProfileArtifactHash(profileData.profileArtifact?.hash ?? "");
        setFeedItems(feedData.items ?? []);
      } catch (profileError) {
        if (!active) return;
        setProfile(null);
        setFeedItems([]);
        setError(profileError instanceof Error ? profileError.message : "Profile not found");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadProfile();
    return () => {
      active = false;
    };
  }, [username, data.activeUser?.id, feedRefreshNonce]);

  useEffect(() => {
    const firstQuestion = feedItems.find((item) => item.question)?.question ?? null;
    if (!firstQuestion) {
      setSelectedQuestionId("");
      return;
    }
    if (!selectedQuestionId || !feedItems.some((item) => item.question?.id === selectedQuestionId)) {
      setSelectedQuestionId(firstQuestion.id);
    }
  }, [feedItems, selectedQuestionId]);

  async function followProfile() {
    if (!profile) return;
    if (!data.activeUser) {
      router.push("/login");
      return;
    }
    setPending(true);
    setMessage("");
    setError("");
    try {
      await apiCall(`/users/${profile.id}/follow`, { method: "POST", body: JSON.stringify({ userId: data.activeUser.id }) });
      setMessage(`You are following @${routeSegmentFromUsername(profile.username)}.`);
      await data.refresh(data.activeUser.id, "all");
      setFeedRefreshNonce((value) => value + 1);
    } catch (followError) {
      setError(followError instanceof Error ? followError.message : "Follow failed");
    } finally {
      setPending(false);
    }
  }

  if (loading || data.loading) {
    return (
      <section className="profile-page">
        <section className="feed-hero profile-hero">
          <div>
            <p className="eyebrow">Profile</p>
            <h1>Loading profile</h1>
            <p className="muted">Finding the questions this person has shared.</p>
          </div>
        </section>
      </section>
    );
  }

  if (!profile) {
    return (
      <section className="profile-page">
        <section className="empty-state warning">
          <strong>Profile not found</strong>
          <p>{error || "This profile is not available."}</p>
          <Link className="button-link" href="/feed">
            <IconLabel icon={ArrowLeft}>Back to feed</IconLabel>
          </Link>
        </section>
      </section>
    );
  }

  return (
    <section className="profile-page">
      <section className="feed-hero profile-hero">
        <div className="profile-identity">
          <div className="avatar large">{initials(profile.displayName)}</div>
          <div>
            <p className="eyebrow">Public profile</p>
            <h1>{profile.displayName}</h1>
            <p className="muted">@{profile.username}</p>
            {profile.bio ? <p>{profile.bio}</p> : <p className="muted">A Popular Consensus member sharing questions with the crowd.</p>}
            <ProfileReputation points={profile.reputation} />
          </div>
        </div>
        <div className="profile-action-stack">
          {isOwnProfile ? (
            <Link className="button-link secondary" href="/account">
              <IconLabel icon={UserRound}>Edit account</IconLabel>
            </Link>
          ) : data.activeUser ? (
            <button className="wide-action" disabled={pending || isFollowing} onClick={() => void followProfile()}>
              <IconLabel icon={Heart}>{isFollowing ? "Following" : "Follow"}</IconLabel>
            </button>
          ) : (
            <Link className="button-link" href="/login">
              <IconLabel icon={LogIn}>Log in to follow</IconLabel>
            </Link>
          )}
          {!isOwnProfile && data.activeUser && <Link className="button-link secondary"
            href={"/inbox?tab=messages&to=" + encodeURIComponent(profile.username)}>
            <IconLabel icon={MessagesSquare}>Message</IconLabel>
          </Link>}
          <Link className="button-link secondary" href="/feed">
            <IconLabel icon={Rss}>See questions</IconLabel>
          </Link>
        </div>
      </section>

      <ProfileBadges badges={badges} />
      <section className="profile-stats-row">
        <div>
          <small>Followers</small>
          <strong>{profileDiscovery?.followerCount ?? 0}</strong>
        </div>
        <div>
          <small>Questions</small>
          <strong>{profileQuestionCount}</strong>
        </div>
        <div>
          <small>Visible to you</small>
          <strong>{fullQuestionCount}</strong>
        </div>
        <div>
          <small>Private</small>
          <strong>{lockedCount}</strong>
        </div>
      </section>

      <section className="profile-grid">
        <section className="panel feed-list-panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Profile questions</p>
              <h2>{profile.displayName}'s questions</h2>
              <p className="muted">Public questions appear here. Follower-only questions stay hidden unless you are part of that audience.</p>
            </div>
          </div>
          <div className="post-list">
            {feedItems.length ? (
              feedItems.map((item) =>
                item.itemType === "question" && item.question ? (
                  <PostCard
                    key={item.id}
                    question={item.question}
                    active={selectedQuestion?.id === item.question.id}
                    onSelect={(nextQuestion) => setSelectedQuestionId(nextQuestion.id)}
                  />
                ) : item.itemType === "question" ? (
                  <LockedFeedItemCard key={item.id} item={item} />
                ) : (
                  <FeedActivityCard key={item.id} item={item} onSelect={(nextQuestion) => setSelectedQuestionId(nextQuestion.id)} />
                )
              )
            ) : (
              <div className="empty-state">
                <strong>No questions yet</strong>
                <p>This profile has not shared a question visible to you.</p>
              </div>
            )}
          </div>
          {message ? <p className="message">{message}</p> : null}
          {error ? <p className="message warning-message">{error}</p> : null}
        </section>

        <aside className="panel social-detail profile-detail-panel">
          {selectedQuestion ? (
            <>
              <div className="statusline">
                <span>{publicQuestionStatus(selectedQuestion.status)}</span>
                <span>{selectedQuestion.poll ? publicPollStatus(selectedQuestion.poll.status) : "No voting yet"}</span>
                <span>{selectedQuestion.audience === "Members" ? "Members" : selectedQuestion.audience === "Followers" ? "Followers" : "Everyone"}</span>
              </div>
              <h2>{selectedQuestion.title}</h2>
              <p className="muted">{selectedQuestion.methodologyLabel}</p>
              <dl className="meta-grid">
                <div>
                  <dt>Community</dt>
                  <dd>{compactCommunityLabel(selectedQuestion.community)}</dd>
                </div>
                <div>
                  <dt>Votes</dt>
                  <dd>{selectedQuestion.poll?.result?.turnout ?? "Count pending"}</dd>
                </div>
                <div>
                  <dt>Result receipt</dt>
                  <dd>{shortHash(selectedQuestion.poll?.result?.resultArtifactHash)}</dd>
                </div>
              </dl>
            </>
          ) : (
            <div className="empty-state">
              <strong>No open question</strong>
              <p>Choose a visible question from this profile feed.</p>
            </div>
          )}
          <div className="profile-receipt">
            <span>Profile proof</span>
            <strong>{shortHash(profileArtifactHash)}</strong>
          </div>
        </aside>
      </section>
    </section>
  );
}

export function AccountPageClient() {
  const data = useSocialData("all");
  const [communityDraft, setCommunityDraft] = useState({ name: "", description: "", visibility: "Public" as "Public" | "Private", parentId: "" });
  const [childProposals, setChildProposals] = useState<ChildProposal[]>([]);
  const [pending, setPending] = useState(false);

  const ownedCommunities = useMemo(
    () => (data.activeUser ? data.communities.filter((community) => community.activeUserRole === "Owner") : []),
    [data.activeUser, data.communities]
  );
  const joinedCommunities = useMemo(
    () => (data.activeUser ? data.communities.filter((community) => community.isMember) : []),
    [data.activeUser, data.communities]
  );
  const parentOptions = useMemo(
    () => joinedCommunities.filter((community) => community.kind !== "Profile" && community.registryStatus !== "Pending"),
    [joinedCommunities]
  );
  const ownedCommunityIds = useMemo(() => new Set(ownedCommunities.map((community) => community.id)), [ownedCommunities]);
  const parentById = useMemo(() => new Map(parentOptions.map((community) => [community.id, community])), [parentOptions]);
  const authoredQuestions = data.questions.filter((question) => question.proposer === data.activeUser?.id);

  useEffect(() => {
    if (communityDraft.parentId || !parentOptions.length) return;
    setCommunityDraft((current) => ({ ...current, parentId: parentOptions[0]?.id ?? "" }));
  }, [communityDraft.parentId, parentOptions]);

  useEffect(() => {
    let active = true;
    async function loadChildProposals() {
      if (!data.activeUser || !parentOptions.length) {
        setChildProposals([]);
        return;
      }
      const proposalSets = await Promise.all(
        parentOptions.map((community) =>
          apiCall<{ proposals: ChildProposal[] }>(`/communities/${community.id}/child-proposals?userId=${data.activeUser?.id}&status=Pending`).catch(() => ({
            proposals: []
          }))
        )
      );
      if (active) setChildProposals(proposalSets.flatMap((set) => set.proposals));
    }
    void loadChildProposals();
    return () => {
      active = false;
    };
  }, [data.activeUser?.id, parentOptions]);

  async function createCommunity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data.activeUser) return;
    setPending(true);
    try {
      const payload = { ...communityDraft, parentId: communityDraft.parentId || undefined, creatorId: data.activeUser.id };
      const created = await apiCall<{ community: Community; childProposal?: ChildProposal | null }>("/communities", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      setCommunityDraft({ name: "", description: "", visibility: "Public", parentId: communityDraft.parentId });
      data.setMessage(
        created.community.registryStatus === "Pending"
          ? `${created.community.name} proposed under ${parentOptions.find((community) => community.id === communityDraft.parentId)?.name ?? "the parent community"}.`
          : `${created.community.name} created.`
      );
      await data.refresh(data.activeUser.id, created.community.id);
    } catch (createError) {
      data.setMessage(createError instanceof Error ? createError.message : "Community creation failed");
    } finally {
      setPending(false);
    }
  }

  async function approveChildProposal(proposal: ChildProposal) {
    if (!data.activeUser) return;
    setPending(true);
    try {
      await apiCall(`/communities/${proposal.parentId}/child-proposals/${proposal.id}/approve`, {
        method: "POST",
        body: JSON.stringify({ curator: data.activeUser.id, reason: "Approved from the profile community tools." })
      });
      data.setMessage(`${proposal.title} approved under its parent community.`);
      setChildProposals((current) => current.filter((item) => item.id !== proposal.id));
      await data.refresh(data.activeUser.id, proposal.parentId);
    } catch (approveError) {
      data.setMessage(approveError instanceof Error ? approveError.message : "Proposal approval failed");
    } finally {
      setPending(false);
    }
  }

  async function voteChildProposal(proposal: ChildProposal, vote: "Support" | "Oppose") {
    if (!data.activeUser) return;
    setPending(true);
    try {
      const voted = await apiCall<{ proposal: ChildProposal; tally?: ChildProposal["tally"] }>(
        `/communities/${proposal.parentId}/child-proposals/${proposal.id}/votes`,
        {
          method: "POST",
          body: JSON.stringify({ voterId: data.activeUser.id, vote })
        }
      );
      if (voted.proposal.status === "Pending") {
        setChildProposals((current) =>
          current.map((item) => (item.id === proposal.id ? { ...item, ...voted.proposal, tally: voted.tally ?? voted.proposal.tally } : item))
        );
        data.setMessage(`${vote === "Support" ? "Support" : "Opposition"} recorded for ${proposal.title}.`);
      } else {
        setChildProposals((current) => current.filter((item) => item.id !== proposal.id));
        data.setMessage(`${proposal.title} approved by parent community support.`);
      }
      await data.refresh(data.activeUser.id, proposal.parentId);
    } catch (voteError) {
      data.setMessage(voteError instanceof Error ? voteError.message : "Proposal vote failed");
    } finally {
      setPending(false);
    }
  }

  if (data.loading) {
    return (
      <section className="account-page">
        <section className="feed-hero account-title">
          <div>
            <p className="eyebrow">Popular Consensus</p>
            <h1>{siteCopy.nav.account}</h1>
            <p className="muted">Opening your account.</p>
          </div>
        </section>
        <div className="empty-state">
          <strong>Loading account</strong>
        </div>
      </section>
    );
  }

  if (!data.activeUser) {
    return (
      <section className="account-page">
        <section className="feed-hero account-title">
          <div>
            <p className="eyebrow">Popular Consensus</p>
            <h1>{siteCopy.nav.account}</h1>
            <p className="muted">Log in to update your profile, communities, and questions.</p>
          </div>
        </section>
        <section className="panel account-gate">
          <AuthRequiredCallout
            title="Log in to view your profile"
            body="Your profile page includes account controls, community tools, and questions you have asked."
            actionLabel="Log in"
          />
          <Link className="button-link" href="/signup">
            <IconLabel icon={UserPlus}>Create account</IconLabel>
          </Link>
          {data.error ? <p className="message warning-message">{data.error}</p> : null}
        </section>
      </section>
    );
  }

  return (
    <section className="account-page">
      <section className="feed-hero account-title">
        <div>
          <p className="eyebrow">Popular Consensus</p>
          <h1>{siteCopy.nav.account}</h1>
          <p className="muted">Update your profile, communities, and questions.</p>
          <Link className="review-entry" href="/inbox?tab=messages"><MessagesSquare size={17}/> Private messages</Link>{" "}
          <Link className="review-entry" href="/inbox?tab=settings"><Bell size={17}/> Notification settings</Link>{" "}
          <Link className="review-entry" href="/moderation"><ShieldCheck size={17}/> Question review</Link>
        </div>
      </section>
      <div className="account-hero">
        <ProfileSummary user={data.activeUser} role={data.activeUser ? "Member" : undefined} />
        <section className="panel account-session-panel">
          {data.activeUser ? (
            <div className="account-row">
              <strong>{data.activeUser.smartAccountAddress ? "Demo voting account" : "Local account"}</strong>
              <span>Ready</span>
              <small>{data.activeUser.smartAccountAddress ?? "Local account only"}</small>
            </div>
          ) : (
            <Link className="button-link" href="/login">
              <IconLabel icon={LogIn}>Log in</IconLabel>
            </Link>
          )}
          <div className="feed-stat-grid">
            <div>
              <small>Communities</small>
              <strong>{joinedCommunities.length}</strong>
            </div>
            <div>
              <small>Following</small>
              <strong>{data.discovery?.communityFollows.length ?? 0}</strong>
            </div>
            <div>
              <small>Questions</small>
              <strong>{authoredQuestions.length}</strong>
            </div>
          </div>
        </section>
      </div>

      <MyBadges key={data.activeUser.id} user={data.activeUser} />
      <section className="account-grid">
        <form className="panel auth-form" onSubmit={createCommunity}>
          <div className="section-heading">
            <div>
              <p className="eyebrow">Community</p>
              <h2>Start a community</h2>
            </div>
          </div>
          <label className="field-label">
            Community name
            <input
              aria-label="Community name"
              value={communityDraft.name}
              onChange={(event) => setCommunityDraft((current) => ({ ...current, name: event.target.value }))}
              required
            />
          </label>
          <label className="field-label">
            Parent community
            <select
              aria-label="Parent community"
              value={communityDraft.parentId}
              onChange={(event) => setCommunityDraft((current) => ({ ...current, parentId: event.target.value }))}
            >
              <option value="">No parent</option>
              {parentOptions.map((community) => (
                <option key={community.id} value={community.id}>
                  {communityPathLabel(community)}
                </option>
              ))}
            </select>
            <small>Joining a subgroup does not join you to the parent community. Each has its own membership.</small>
          </label>
          <label className="field-label">
            Description
            <textarea
              aria-label="Community description"
              value={communityDraft.description}
              onChange={(event) => setCommunityDraft((current) => ({ ...current, description: event.target.value }))}
              required
            />
          </label>
          <label className="field-label">
            Visibility
            <select
              aria-label="Community visibility"
              aria-describedby={communityDraft.visibility === "Private" ? "account-community-privacy" : undefined}
              value={communityDraft.visibility}
              onChange={(event) =>
                setCommunityDraft((current) => ({ ...current, visibility: event.target.value as "Public" | "Private" }))
              }
            >
              <option>Public</option>
              <option>Private</option>
            </select>
            {communityDraft.visibility === "Private" ? (
              <small id="account-community-privacy">Demo privacy is limited: anyone here can join or switch accounts. Use fictional details even in a private community.</small>
            ) : null}
          </label>
          <button className="wide-action" disabled={pending || !data.activeUser}>
            <IconLabel icon={UsersRound}>Start community</IconLabel>
          </button>
          {!data.activeUser ? <small className="form-hint">Log in with a passkey or wallet before starting a community.</small> : null}
          {data.message ? <p className="message">{data.message}</p> : null}
        </form>

        <section className="panel account-list">
          <div className="section-heading">
            <div>
              <p className="eyebrow">New communities</p>
              <h2>Communities to check</h2>
            </div>
          </div>
          <div className="post-list">
            {childProposals.map((proposal) => (
              <article className="account-row" key={proposal.id}>
                <strong>{proposal.title}</strong>
                <span>{proposal.status}</span>
                <small>
                  Under {compactCommunityLabel(parentById.get(proposal.parentId))} · Member approval needs at least{" "}
                  {proposal.thresholdPercent}% support among votes cast and {proposal.quorumPercent}% turnout among eligible members.
                </small>
                <small>
                  {proposal.tally ? `${proposal.tally.support} support · ${proposal.tally.oppose} oppose` : "Count unavailable"}.
                  {" "}The demo operator can see your vote. Small counts can reveal it to others.
                </small>
                <div className="proposal-actions">
                  <button
                    className="mini-action"
                    type="button"
                    disabled={pending || proposal.votes?.some((vote) => vote.voterId === data.activeUser?.id && vote.vote === "Support")}
                    onClick={() => void voteChildProposal(proposal, "Support")}
                  >
                    <IconLabel icon={CheckCircle2}>Support</IconLabel>
                  </button>
                  <button
                    className="mini-action secondary"
                    type="button"
                    disabled={pending || proposal.votes?.some((vote) => vote.voterId === data.activeUser?.id && vote.vote === "Oppose")}
                    onClick={() => void voteChildProposal(proposal, "Oppose")}
                  >
                    <IconLabel icon={X}>Oppose</IconLabel>
                  </button>
                  {ownedCommunityIds.has(proposal.parentId) ? (
                    <button className="mini-action" type="button" disabled={pending} onClick={() => void approveChildProposal(proposal)}>
                      <IconLabel icon={ShieldCheck}>Approve</IconLabel>
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
            {!childProposals.length ? (
              <div className="empty-state">
                <strong>No new communities waiting</strong>
              </div>
            ) : null}
          </div>
        </section>

        <section className="panel account-list">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Communities I'm in</p>
              <h2>Communities I'm in</h2>
            </div>
          </div>
          <div className="post-list">
            {joinedCommunities.map((community) => (
              <article className="account-row" key={community.id}>
                <strong>{compactCommunityLabel(community)}</strong>
                <span>{publicRoleLabel(community.activeUserRole ?? "Member")}</span>
                <small>
                  {communityPathLabel(community)} · {community.memberCount} members · {community.questionCount} questions · {community.visibility}
                </small>
                {community.activeUserRole && ["Owner", "Moderator"].includes(community.activeUserRole) && (
                  <Link className="review-entry" href={"/moderation?group=" + encodeURIComponent(community.id)}>
                    <ShieldCheck size={16}/> {community.activeUserRole === "Owner" ? "Review settings and queue" : "Review questions"}
                  </Link>
                )}
              </article>
            ))}
            {!joinedCommunities.length ? (
              <div className="empty-state">
                <strong>No communities yet</strong>
              </div>
            ) : null}
          </div>
        </section>

        <section className="panel account-list">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Asked</p>
              <h2>Questions I asked</h2>
            </div>
          </div>
          <div className="post-list">
            {authoredQuestions.map((question) => (
              <article className="account-row" key={question.id}>
                <strong>{question.title}</strong>
                <span>{publicQuestionStatus(question.status)}</span>
                <small>{compactCommunityLabel(question.community)}</small>
              </article>
            ))}
            {!authoredQuestions.length ? (
              <div className="empty-state">
                <strong>No questions yet</strong>
              </div>
            ) : null}
          </div>
        </section>

        <section className="panel account-list">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Guiding</p>
              <h2>Communities I guide</h2>
            </div>
          </div>
          <div className="post-list">
            {ownedCommunities.map((community) => (
              <article className="account-row" key={community.id}>
                <strong>{compactCommunityLabel(community)}</strong>
                <span>{publicAuthorityLabel(community.defaultAuthorityLevel)}</span>
                <small>{communityPathLabel(community)} · {community.description}</small>
              </article>
            ))}
            {!ownedCommunities.length ? (
              <div className="empty-state">
                <strong>No guided communities yet</strong>
              </div>
            ) : null}
          </div>
        </section>
      </section>
      {data.error ? <p className="message warning-message">{data.error}</p> : null}
    </section>
  );
}
