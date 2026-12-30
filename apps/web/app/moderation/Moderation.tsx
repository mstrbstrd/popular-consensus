"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, CircleCheck, CornerUpRight, FlaskConical, Inbox, RefreshCw,
  RotateCcw, ScrollText, Settings2, ShieldCheck, X } from "lucide-react";
import type { ReviewBoard, ReviewGroup, Submission } from "../../src/moderation-types";

type Role = ReviewGroup["role"] | "Author";
type Appointment = "appealJuror" | "reserveJuror" | "councilJuror" | "arbitrator";
type Change =
  | { action: "Publish" | "Redirect" | "Withdraw" }
  | { action: "Appeal" | "Uphold" | "Reopen"; reason: string }
  | { action: "Decline" | "Suggest"; reason: string; code: NonNullable<Submission["code"]>; destinationId?: string }
  | { enabled: boolean; rule: string }
  | { homeCommunityId: string; grant: boolean }
  | { userId: string; grant: boolean; position: "moderator" | Appointment };
type Write = (id: string, change: Change) => Promise<void>;

const storageKey = "pc.question-review.practice.1";
const api = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000";
const labels = { Unserious: "Unserious", OffTopic: "Off topic", Other: "Other group rule" };
const statuses = {
  Pending: "In review", Declined: "Declined", Published: "Published", Suggested: "Group suggested",
  Redirected: "Sent for review", Withdrawn: "Withdrawn", Appealed: "Appeal in review", Upheld: "Decline upheld"
};

function practiceBoard(): ReviewBoard {
  const groups: ReviewGroup[] = [
    ["library", "Library Friends", "Ask about library hours, services or spaces. Send playful polls to the Picnic Club."],
    ["picnic", "Picnic Club", "Playful questions are welcome here. Keep them friendly and suitable for all ages."],
    ["makers", "Makers Club", "Ask about workshops, repairs or tools that members can share."]
  ].map(([id, name, rule]) => ({
    id, name, rule, role: "Moderator", enabled: true,
    members: [
      { id: "guide", displayName: "Jo Linden", moderator: true },
      { id: "member", displayName: "Alex Vega", moderator: false }
    ]
  }));
  const submissions: Submission[] = [
    ["library", "Should the ducks get their own library cards?", "We could start a summer reading challenge for everyone at the pond."],
    ["library", "Should we keep the study room open until 9 pm?", "A six-week trial could give evening students more time to study."],
    ["makers", "Could we host a monthly repair café?", "Volunteer mentors could help neighbours mend clothes and fix small items."]
  ].map(([communityId, title, body], i) => {
    const group = groups.find(g => g.id === communityId)!;
    return {
      id: "draft-" + i, communityId, communityName: group.name, title, body, audience: "Public", rule: group.rule,
      mine: false, canRedirect: true, status: "Pending", createdAt: new Date().toISOString(), reason: null,
      code: null, destinationId: null, destinationName: null, questionId: null
    };
  });
  return { groups, submissions, destinations: groups.map(({ id, name }) => ({ id, name })) };
}

// Only these fictional submissions are ever written to browser storage.
function rehearse(board: ReviewBoard, id: string, change: Change, role: Role) {
  const next = structuredClone(board);
  if ("action" in change) {
    const draft = next.submissions.find(s => s.id === id)!;
    switch (change.action) {
      case "Publish": draft.status = "Published"; break;
      case "Withdraw": draft.status = "Withdrawn"; break;
      case "Appeal":
        draft.status = "Appealed";
        draft.appeal = {
          originalCode: draft.code!, originalReason: draft.reason!, reason: change.reason, outcome: null, ruling: null
        };
        draft.practiceDeclinedBy ??= "Moderator";
        break;
      case "Uphold":
      case "Reopen":
        draft.appeal!.outcome = change.action;
        draft.appeal!.ruling = change.reason;
        draft.status = change.action === "Reopen" ? "Pending" : "Upheld";
        if (change.action === "Reopen") {
          draft.reason = null;
          draft.code = null;
        }
        break;
      case "Decline":
      case "Suggest": {
        const target = next.destinations.find(d => d.id === change.destinationId);
        draft.status = target ? "Suggested" : "Declined";
        if (!target && role !== "Author" && !draft.appeal) draft.practiceDeclinedBy = role;
        draft.code = change.code;
        draft.reason = change.reason;
        draft.destinationId = target?.id ?? null;
        draft.destinationName = target?.name ?? null;
        break;
      }
      case "Redirect": {
        const group = next.groups.find(g => g.id === draft.destinationId)!;
        draft.status = "Redirected";
        next.submissions.unshift({
          ...draft, id: "draft-" + next.submissions.length, communityId: group.id, communityName: group.name,
          rule: group.rule, status: "Pending", createdAt: new Date().toISOString(), reason: null, code: null,
          destinationId: null, destinationName: null, appeal: undefined, practiceDeclinedBy: undefined
        });
      }
    }
  } else {
    const group = next.groups.find(g => g.id === id)!;
    if ("enabled" in change) Object.assign(group, change);
    else if ("userId" in change && change.position === "moderator") group.members.find(m => m.id === change.userId)!.moderator = change.grant;
  }
  return next;
}

async function request<T>(path: string, payload?: object): Promise<T> {
  const token = localStorage.getItem("pc.authToken");
  const response = await fetch(api + path, {
    credentials: "include", cache: "no-store",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
    ...(payload && { method: "POST", body: JSON.stringify(payload) })
  });
  if (response.status === 401) throw new Error("SignIn");
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "Unable to load question review.");
  return body;
}

function path(id: string, change: Change) {
  if ("action" in change) {
    const base = "/question-reviews/" + encodeURIComponent(id);
    if (change.action === "Appeal") return base + "/appeal";
    if (change.action === "Reopen" || change.action === "Uphold") return base + "/appeal-decision";
    return base + (change.action === "Redirect" || change.action === "Withdraw" ? "/response" : "/decision");
  }
  const group = "/communities/" + encodeURIComponent(id);
  if ("enabled" in change) return group + "/question-review";
  if ("homeCommunityId" in change) return group + "/appeal-council";
  return group + (change.position === "moderator" ? "/question-moderators" : "/appeal-jurors");
}

function AppealRoster({ group, write }: { group: ReviewGroup; write: Write }) {
  const candidates = group.members.filter(member => typeof member.appealJuror === "boolean");
  if (!candidates.length && group.members.length) return null;
  const primary = candidates.filter(m => m.appealJuror && (m.appealJurorRole ?? "Primary") === "Primary").length;
  const reserves = candidates.filter(m => m.appealJurorRole === "Reserve").length;
  const delegates = candidates.filter(m => m.appealJurorRole === "Council").length;
  const arbitrators = candidates.filter(m => m.appealJurorRole === "Arbitrator").length;
  return <section className="qr-jurors" aria-label="Standing appeal jurors">
    <h3>Standing appeal jurors</h3>
    <p>Appoint jurors before a challenge starts. The earliest eligible appointee hears the appeal and must confirm they have no conflict.</p>
    <p>If all primary jurors withdraw, a reserve can take over after the escalation deadline.</p>
    {group.councilPartners && <p>Nominate delegates and final arbitrators for other public groups. An arbitrator must be independent of both the group and the council hearing the case.</p>}
    {!candidates.length ? <p>Invite a direct member to make an appointment.</p> : <>
      <div className="qr-roster">
        <span>{primary} primary</span>
        <span>{reserves} reserve</span>
        {group.councilPartners && <span>{delegates} {delegates === 1 ? "delegate" : "delegates"}</span>}
        {group.councilPartners && <span>{arbitrators} {arbitrators === 1 ? "arbitrator" : "arbitrators"}</span>}
      </div>
      <p>Each member can hold one jury role per group. Removing a juror ends their pending assignments.</p>
      {candidates.map(member => {
        const appointed = member.appealJurorRole ?? "Primary";
        const position = appointed === "Arbitrator" ? "arbitrator" :
          appointed === "Council" ? "councilJuror" : appointed === "Reserve" ? "reserveJuror" : "appealJuror";
        const remove = "Remove " + (appointed === "Council" ? "delegate" : appointed.toLowerCase());
        const change = (position: Appointment) =>
          void write(group.id, { userId: member.id, grant: !member.appealJuror, position });
        return <div key={member.id} className="qr-member">
          <b>{member.displayName}{member.appealJuror && <span>{appointed === "Council" ? "Council delegate" : appointed}</span>}</b>
          <div className="qr-appointments">
            {member.appealJuror ? <button type="button"
              aria-label={remove + " " + member.displayName}
              onClick={() => change(position)}>
              {remove}
            </button> : <>
              <button type="button" aria-label={"Appoint primary " + member.displayName}
                onClick={() => change("appealJuror")}>Appoint primary</button>
              {member.appealJurorRole === null && <button type="button" aria-label={"Appoint reserve " + member.displayName}
                onClick={() => change("reserveJuror")}>Appoint reserve</button>}
              {group.councilPartners && member.appealJurorRole === null &&
                <button type="button" aria-label={"Nominate delegate " + member.displayName}
                  onClick={() => change("councilJuror")}>Nominate delegate</button>}
              {group.councilPartners && member.appealJurorRole === null &&
                <button type="button" aria-label={"Nominate arbitrator " + member.displayName}
                  onClick={() => change("arbitrator")}>Nominate arbitrator</button>}
            </>}
          </div>
        </div>;
      })}
    </>}
  </section>;
}

function CouncilPartners({ group, write }: { group: ReviewGroup; write: Write }) {
  const [selected, select] = useState("");
  if (!group.councilPartners) return null;
  const active = group.councilPartners.filter(p => p.enabled);
  const options = group.councilPartners.filter(p => !p.enabled);
  const choice = options.find(p => p.id === selected);
  const roles = (p: typeof options[number]) => !p.arbitrators ? "" :
    [p.delegates && p.delegates + (p.delegates === 1 ? " delegate" : " delegates"),
      p.arbitrators + (p.arbitrators === 1 ? " arbitrator" : " arbitrators")].filter(Boolean).join(" · ");
  return <section className="qr-jurors" aria-label="Cross-community appeals council">
    <h3>Cross-community appeals council</h3>
    <p>Choose partners before a challenge. If reserves withdraw or miss the council deadline, a curator can refer a public appeal to three outside delegates.</p>
    <p>Each partner must have a different owner. Delegates cannot belong to this group. Two matching votes decide the appeal.</p>
    <p>Approve a separate partner with an arbitrator for unresolved public appeals. After 72 hours from filing, the arbitrator has 24 hours to decide. If nobody rules, every bond returns to its depositor.</p>
    {active.map(partner => <div key={partner.id} className="qr-member">
      <b>{partner.name}<span>{roles(partner) || "Partner"}</span></b>
      <button type="button" aria-label={"Remove partner " + partner.name}
        onClick={() => void write(group.id, { homeCommunityId: partner.id, grant: false })}>Remove partner</button>
    </div>)}
    {active.length > 0 && <p>Removing a partner ends its pending assignments.</p>}
    {options.length > 0 ? <form className="qr-partner" onSubmit={event => {
      event.preventDefault();
      if (!choice) return;
      void write(group.id, { homeCommunityId: choice.id, grant: true });
      select("");
    }}>
      <label>Outside group
        <select value={choice?.id ?? ""} onChange={e => select(e.target.value)}>
          <option value="">Choose a partner</option>
          {options.map(p => <option key={p.id} value={p.id}>{p.name}{roles(p) && " · " + roles(p)}</option>)}
        </select>
      </label>
      <button className="qr-primary" disabled={!choice}>Add partner</button>
    </form> : !active.length && <p>No partners available yet. Another public group must nominate a delegate or arbitrator first.</p>}
  </section>;
}

function Settings({ group, write, practice }: { group: ReviewGroup; write: Write; practice: boolean }) {
  const [enabled, setEnabled] = useState(group.enabled);
  const [rule, setRule] = useState(group.rule);
  return (
    <details className="qr-settings">
      <summary><Settings2 size={17} /> Group settings</summary>
      <form onSubmit={e => { e.preventDefault(); void write(group.id, { enabled, rule: rule.trim() }); }}>
        <label className="qr-check"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />
          Review new questions before posting
        </label>
        <label>Public group rule
          <textarea maxLength={280} required={enabled} value={rule} onChange={e => setRule(e.target.value)}
            placeholder="Explain which questions belong here." />
        </label>
        <button className="qr-primary" disabled={enabled && !rule.trim()}>Save settings</button>
      </form>
      <h3>Question moderators</h3>
      <p>Appoint a direct member to review this group’s questions. An appeal needs someone other than the author and the first reviewer.</p>
      {!group.members.length && <p>There are no eligible members yet.</p>}
      {group.members.map(member => (
        <div key={member.id} className="qr-member">
          <b>{member.displayName}</b>
          <button type="button" aria-label={(member.moderator ? "Remove " : "Appoint ") + member.displayName}
            onClick={() => void write(group.id, { userId: member.id, grant: !member.moderator, position: "moderator" })}>
            {member.moderator ? "Remove" : "Appoint"}
          </button>
        </div>
      ))}
      {!practice && <AppealRoster group={group} write={write} />}
      {!practice && <CouncilPartners group={group} write={write} />}
    </details>
  );
}

function Decision({ draft, destinations, write }: {
  draft: Submission; destinations: ReviewBoard["destinations"]; write: Write;
}) {
  const [form, setForm] = useState<"Suggest" | "Decline" | null>(null);
  const [code, setCode] = useState<NonNullable<Submission["code"]>>("Unserious");
  const [reason, setReason] = useState("");
  const [target, setTarget] = useState("");
  const options = destinations.filter(d => d.id !== draft.communityId);
  if (!form) return (
    <div className="qr-actions">
      <button type="button" className="qr-primary" onClick={() => void write(draft.id, { action: "Publish" })}>
        <Check size={16} /> Publish to feed
      </button>
      {draft.canRedirect && options.length > 0 &&
        <button type="button" onClick={() => { setCode("OffTopic"); setForm("Suggest"); }}>
          <CornerUpRight size={16} /> Suggest another group
        </button>}
      <button type="button" className="qr-negative" onClick={() => { setCode("Unserious"); setForm("Decline"); }}>
        <X size={16} /> Decline
      </button>
    </div>
  );

  const suggest = form === "Suggest";
  return (
    <form className="qr-decision" onSubmit={e => {
      e.preventDefault();
      void write(draft.id, { action: form, code, reason: reason.trim(), ...(suggest && { destinationId: target }) });
    }}>
      <div className="qr-selects">
        {suggest && <label>Destination group
          <select required value={target} onChange={e => setTarget(e.target.value)}>
            <option value="">Choose a public group</option>
            {options.map(d => <option value={d.id} key={d.id}>{d.name}</option>)}
          </select>
        </label>}
        <label>Reason
          <select value={code} onChange={e => setCode(e.target.value as typeof code)}>
            {Object.entries(labels).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
        </label>
      </div>
      <label>Message to the author
        <textarea required minLength={5} maxLength={400} value={reason} onChange={e => setReason(e.target.value)}
          placeholder="Explain how the group rule applies. Use 5–400 characters." />
      </label>
      {suggest && <p>The author decides whether to send it. A moderator in the new group reviews it next.</p>}
      <div className="qr-actions">
        <button className={suggest ? "qr-primary" : "qr-negative"} disabled={reason.trim().length < 5 || (suggest && !target)}>
          {suggest ? "Send suggestion" : "Decline question"}
        </button>
        <button type="button" onClick={() => setForm(null)}>Cancel</button>
      </div>
    </form>
  );
}

function AppealActions({ draft, mine, write }: { draft: Submission; mine: boolean; write: Write }) {
  const [reason, setReason] = useState("");
  const [action, setAction] = useState<"Appeal" | "Reopen" | "Uphold" | null>(null);
  if (!action) return mine ? (
    <div className="qr-actions">
      <button type="button" onClick={() => setAction("Appeal")}><RotateCcw size={15} /> Appeal this decision</button>
    </div>
  ) : (
    <div className="qr-actions">
      <button type="button" className="qr-primary" onClick={() => setAction("Reopen")}>Reopen for review</button>
      <button type="button" className="qr-negative" onClick={() => setAction("Uphold")}>Uphold decline</button>
    </div>
  );
  return (
    <form className="qr-decision" onSubmit={e => {
      e.preventDefault();
      void write(draft.id, { action, reason: reason.trim() });
    }}>
      <p>{mine ? "You can appeal once at no cost. A different moderator will review your explanation privately." :
        action === "Reopen" ? "The question will return to the queue for a separate publication decision." :
        "This closes the appeal. The question will stay out of the feed."}</p>
      <label>{mine ? "Why should the group reconsider?" : "Explanation for the author"}
        <textarea required minLength={5} maxLength={400} value={reason} onChange={e => setReason(e.target.value)}
          placeholder="Explain how the rule applies in 5–400 characters." />
      </label>
      <div className="qr-actions">
        <button className={action === "Uphold" ? "qr-negative" : "qr-primary"} disabled={reason.trim().length < 5}>
          {mine ? "Send appeal" : action === "Reopen" ? "Confirm reopening" : "Confirm decline"}
        </button>
        <button type="button" onClick={() => setAction(null)}>Cancel</button>
      </div>
    </form>
  );
}

function Question({ draft, mine, board, write }: {
  draft: Submission; mine: boolean; board: ReviewBoard; write: Write;
}) {
  const pending = draft.status === "Pending";
  const suggested = draft.status === "Suggested";
  const appealed = draft.status === "Appealed";
  const { appeal } = draft;
  const current = board.groups.find(g => g.id === draft.communityId);
  return (
    <article aria-label={draft.title} className="qr-card">
      <div className="qr-meta">
        <span>{mine ? draft.communityName : draft.audience === "Public" ? "Public question" : draft.audience + " only"}</span>
        <span>{statuses[draft.status]}</span>
      </div>
      <h3>{draft.title}</h3>
      {draft.originalQuestionId && <Link href={"/q/" + encodeURIComponent(draft.originalQuestionId)}>
        Resubmitted · View original dispute <ArrowRight size={16} /></Link>}
      <p className="qr-copy">{draft.body}</p>
      {draft.rule && (mine || draft.rule !== current?.rule) && <p>Rule at submission · {draft.rule}</p>}
      {appeal && <div className="qr-note qr-appeal">
        <b>Original decline · {labels[appeal.originalCode]}</b>
        <p>{appeal.originalReason}</p>
        <b>{mine ? "Your appeal" : "Author’s appeal"}</b>
        <p>{appeal.reason}</p>
        {appeal.outcome && <>
          <b>{appeal.outcome === "Reopen" ? "Reopened for review" : "Decision upheld"}</b>
          <p>{appeal.ruling}</p>
        </>}
        {appealed && mine && <p>{draft.practiceDeclinedBy ?
          "Switch to " + (draft.practiceDeclinedBy === "Moderator" ? "Owner" : "Moderator") + " to review the appeal." :
          "Waiting for a different moderator to review your appeal."}</p>}
      </div>}
      {draft.reason && (!appeal || appeal.outcome === "Reopen") && <div className="qr-note">
        <b>{draft.code && labels[draft.code]}{draft.destinationName && " · " + draft.destinationName}</b>
        <p>{draft.reason}</p>
      </div>}
      {((mine && draft.status === "Declined" && !appeal) || (!mine && appealed)) &&
        <AppealActions draft={draft} mine={mine} write={write} />}
      {pending && !mine && !draft.originalQuestionId && !draft.canRedirect && <p>Restricted questions must stay in their original group.</p>}
      {pending && !mine && <Decision draft={draft} destinations={board.destinations} write={write} />}
      {mine && (pending || suggested || appealed) && <>
        {suggested && <p>{draft.destinationName
          ? "Sending this question to " + draft.destinationName + " lets its moderators review it for their public feed."
          : "That group is no longer available."}</p>}
        <div className="qr-actions">
          {suggested && draft.destinationName && <button type="button" className="qr-primary" onClick={() => void write(draft.id, { action: "Redirect" })}>
            Send for review <ArrowRight size={16} />
          </button>}
          <button type="button" onClick={() => void write(draft.id, { action: "Withdraw" })}>Withdraw</button>
        </div>
      </>}
      {draft.status === "Published" && (draft.questionId ?
        <Link href={"/q/" + encodeURIComponent(draft.questionId)}>View question <ArrowRight size={16} /></Link> :
        <p><CircleCheck size={15} /> Posted in the {draft.communityName} practice feed.</p>)}
    </article>
  );
}

const feedback = {
  Publish: "Published to the group feed. Opening a vote is a separate step.",
  Suggest: "Suggestion sent. The author decides whether to send it for review.",
  Decline: "Declined. The author can read your explanation.",
  Appeal: "Appeal sent to the group for review by a different moderator.",
  Reopen: "Reopened. The question still needs a publication decision.",
  Uphold: "Decline upheld. The author can read your explanation.",
  Redirect: "Sent to the new group for review.",
  Withdraw: "Question withdrawn."
};

export function Moderation({ practice, initialSection }: { practice: boolean; initialSection: string }) {
  const [role, setRole] = useState<Role>("Moderator");
  const [board, setBoard] = useState<ReviewBoard | null>(null);
  const [actor, setActor] = useState("");
  const [section, setSection] = useState(initialSection);
  const [signedOut, setSignedOut] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const revision = useRef(0);

  useEffect(() => {
    if (practice) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null") as ReviewBoard | null;
        setBoard(saved ?? practiceBoard());
      } catch { setBoard(practiceBoard()); }
      return;
    }
    async function load() {
      const token = ++revision.current;
      setBoard(null); setActor(""); setSignedOut(false); setNotice(""); setError(""); setBusy(false);
      try {
        const { user } = await request<{ user: { id: string } }>("/auth/session");
        const data = await request<ReviewBoard>("/question-reviews?userId=" + encodeURIComponent(user.id));
        if (token === revision.current) { setActor(user.id); setBoard(data); }
      } catch (e) {
        if (token !== revision.current) return;
        if (e instanceof Error && e.message === "SignIn") setSignedOut(true);
        else setError("Could not load your reviews. Try refreshing.");
      }
    }
    const authChanged = () => {
      if (localStorage.getItem("pc.activeUserId")) return void load();
      // Log out immediately. An outstanding request may still carry an old cookie.
      revision.current++;
      setBoard(null); setActor(""); setSignedOut(true); setBusy(false); setError(""); setNotice("");
    };
    const sync = (e: StorageEvent) => {
      if (!e.key || e.key === "pc.authToken" || e.key === "pc.activeUserId") authChanged();
    };
    void load();
    window.addEventListener("pc-auth-changed", authChanged);
    window.addEventListener("storage", sync);
    return () => {
      revision.current++;
      window.removeEventListener("pc-auth-changed", authChanged);
      window.removeEventListener("storage", sync);
    };
  }, [practice, reload]);

  function setPractice(data: ReviewBoard) {
    setBoard(data);
    try { sessionStorage.setItem(storageKey, JSON.stringify(data)); }
    catch { setError("Session storage is unavailable. Practice changes will only last on this page."); }
  }

  const write: Write = async (id, change) => {
    if (!board || busy) return;
    const token = revision.current;
    setBusy(true); setNotice(""); setError("");
    try {
      if (practice) setPractice(rehearse(board, id, change, role));
      else {
        const payload = "userId" in change ? { actor, userId: change.userId, grant: change.grant,
          ...(change.position === "reserveJuror" && { role: "Reserve" }),
          ...(change.position === "arbitrator" && { role: "Arbitrator" }),
          ...(change.position === "councilJuror" && { role: "Council" }) } :
          "action" in change && change.action === "Appeal" ? { actor, reason: change.reason } : { actor, ...change };
        await request(path(id, change), payload);
        if (token !== revision.current) return;
        const updated = await request<ReviewBoard>("/question-reviews?userId=" + encodeURIComponent(actor));
        if (token !== revision.current) return;
        setBoard(updated);
      }
      setNotice("action" in change ? feedback[change.action] :
        "enabled" in change ? "Group settings saved." :
        "homeCommunityId" in change ? (change.grant ? "Council partner added for future challenges." : "Council partner removed.") :
        change.position === "moderator" ? "Question moderators updated." :
        change.position === "arbitrator" ? (change.grant ? "Final arbitrator nominated for other groups." : "Arbitrator removed.") :
        change.position === "councilJuror" ? (change.grant ? "Council delegate nominated for other groups." : "Council delegate removed.") :
        change.position === "reserveJuror" ? (change.grant ? "Reserve juror appointed for future challenges." : "Reserve juror removed.") :
        change.grant ? "Appeal juror appointed for future challenges." : "Appeal juror removed.");
    } catch (e) {
      if (token !== revision.current) return;
      if (e instanceof Error && e.message === "SignIn") { setSignedOut(true); setBoard(null); }
      else setError(e instanceof Error ? e.message + " Refresh before retrying." : "Refresh before retrying.");
    } finally {
      if (token === revision.current) setBusy(false);
    }
  };

  const groups = (board?.groups ?? []).filter(g => !practice ||
    (role === "Moderator" ? g.members.some(m => m.id === "guide" && m.moderator) : role === "Owner"));
  const mine = practice ? role === "Author" : section === "mine" || !groups.length;
  const group = mine ? undefined : groups.find(g => g.id === section) ?? groups[0];
  const owns = practice ? role === "Owner" : group?.role === "Owner";
  const all = board?.submissions ?? [];
  const canReview = (s: Submission) => !s.mine && !(practice && s.appeal && s.practiceDeclinedBy === role);
  const needsReview = (s: Submission) => s.status === "Pending" || s.status === "Appealed";
  const rows = all.filter(s => mine ? practice || s.mine : canReview(s) && s.communityId === group?.id);
  const open = rows.filter(s => needsReview(s) || (mine && s.status === "Suggested"));
  const history = rows.filter(s => !open.includes(s));
  const count = (id: string) => all.filter(s => s.communityId === id && canReview(s) && needsReview(s)).length;
  const choose = (id: string) => { setSection(id); setError(""); setNotice(""); };
  const card = (draft: Submission) =>
    <Question key={draft.id} draft={draft} board={board!} write={write} mine={mine} />;

  return (
    <div className="qr">
      <header className="qr-header">
        <div><h1>Question review</h1><p>Each group decides which questions belong in its feed.</p></div>
        {practice ? <Link href="/moderation">Leave practice <ArrowRight size={16} /></Link> :
          <Link href="/moderation?practice=1"><FlaskConical size={17} /> Try a practice review</Link>}
      </header>
      {practice && <div className="qr-practice">
        <div><b><FlaskConical size={16} /> Practice only</b> <span>Fictional questions stay in this tab.</span></div>
        <label>Practice role
          <select value={role} onChange={e => { setRole(e.target.value as Role); choose(section); }}>
            <option value="Moderator">Moderator</option><option value="Author">Author</option><option value="Owner">Owner</option>
          </select>
        </label>
        <button type="button" onClick={() => {
          choose(""); setRole("Moderator"); setPractice(practiceBoard()); setReload(n => n + 1);
        }}><RotateCcw size={15} /> Reset</button>
      </div>}
      {signedOut ? <div className="qr-empty">
        <ShieldCheck size={26} /><h2>See your questions and groups</h2>
        <p>Log in to review submissions or follow a question you sent.</p>
        <Link href="/login">Log in <ArrowRight size={16} /></Link>
      </div> : !board && !error && <p role="status">Loading reviews…</p>}
      {!board && error && <div className="qr-empty"><p role="alert">{error}</p>
        <button type="button" onClick={() => setReload(n => n + 1)}>Refresh</button></div>}
      {board && <fieldset className="qr-layout" disabled={busy} aria-busy={busy}>
        <aside aria-label="Review groups">
          {groups.length > 0 && <>
            <h2>Group queues</h2>
            {groups.map(g => (
              <button type="button" key={g.id} aria-pressed={g.id === group?.id} onClick={() => choose(g.id)}>
                {g.name} <span>{count(g.id)}</span>
              </button>
            ))}
          </>}
          {!practice && <button type="button" aria-pressed={mine} onClick={() => choose("mine")}>
            My questions <Inbox size={17} />
          </button>}
          {practice && <p>{mine ? "Respond to a suggestion or appeal a decline. A different reviewer decides the appeal." :
            owns ? "Use group settings to appoint moderators and set the rule for each group." :
            "Switch to Author to respond, or Owner to review an appeal and change group settings."}</p>}
        </aside>
        <section className="qr-list" key={role + section + reload}>
          <div className="qr-line">
            <h2>{mine ? "My questions" : group?.name ?? "Review queue"}</h2>
            {!practice && <button type="button" onClick={() => setReload(n => n + 1)}><RefreshCw size={15} /> Refresh</button>}
          </div>
          {group && <div className="qr-rule">
            <b><ScrollText size={16} /> {group.enabled ? "Group rule" : "New questions skip review"}</b>
            {group.rule && <p>{group.rule}</p>}
            {owns && <Settings key={group.id + group.rule + group.enabled} group={group} write={write} practice={practice} />}
          </div>}
          {error && <p className="qr-error" role="alert">{error}</p>}
          {notice && <p className="qr-success" role="status">{notice}</p>}
          {open.length ? open.map(card) : <div className="qr-empty">
            <CircleCheck size={23} /><b>{mine ? "No questions waiting for review" : "No questions waiting here"}</b>
            {!practice && mine && <Link href="/feed">Go to Questions <ArrowRight size={16} /></Link>}
          </div>}
          {history.length > 0 && <details className="qr-history" open={mine || !open.length}>
            <summary>{mine ? "Decisions" : "Review history"} ({history.length})</summary>
            {history.map(card)}
          </details>}
        </section>
      </fieldset>}
    </div>
  );
}
