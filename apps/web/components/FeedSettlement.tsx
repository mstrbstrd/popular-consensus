import { ArrowRight, ArrowUpRight, CheckCircle2, Download, ShieldCheck, Wallet } from "lucide-react";
import { cases, cast, openingPc, reviewGroups, type CaseStep } from "../src/feed-cast";
import type { CivicEvent } from "../src/feed-types";
import "./feed-settlement.css";

type View = { events: CivicEvent[]; show: (account: number) => void; choose: (caseId: number) => void };
const step = (e: CivicEvent) => cases[e.caseId].steps[e.step];
const short = (hash: string) => hash.slice(0, 8) + "…" + hash.slice(-6);
const format = (pc: number) => pc.toLocaleString("en-US") + " PC";
const groupOf = (e: CivicEvent) => step(e).group ?? cases[e.caseId].group;

export function Receipt({ event, events }: { event: CivicEvent; events: CivicEvent[] }) {
  const directory = events[0]?.directory;
  const { wallet, evidence } = event;
  if (!directory || (!wallet.tx && !evidence)) return null;
  const group = reviewGroups.findIndex(g => g.name === groupOf(event));
  const signer = wallet.signer;
  const prev = events[events.indexOf(event) - 1]?.wallet;
  return <details className="trial-receipt">
    <summary>
      <CheckCircle2 size={14} aria-hidden />
      {wallet.tx ? "Confirmed · Block " + wallet.block + " · " + cast[signer!].name : "Review record"}
    </summary>
    {wallet.tx && signer !== undefined && <>
      <div>Transaction <code>{wallet.tx}</code></div>
      <div>Signer · {cast[signer].name} <code>{directory.addresses[signer]}</code></div>
      <div>Escrow · {groupOf(event)} <code>{directory.escrowAddresses[group]}</code></div>
      {prev && <div>{wallet.balances.map((pc, i) => pc !== prev.balances[i] &&
        <p key={i}>{cast[i].name} · {prev.balances[i]} → {format(pc)}</p>)}
        {prev.held !== wallet.held && <p>Held in escrow · {prev.held} → {format(wallet.held)}</p>}
        {prev.treasury !== wallet.treasury && <p>Treasury · {prev.treasury} → {format(wallet.treasury)}</p>}
      </div>}
    </>}
    {evidence && <div>Review artifact <code>{evidence}</code></div>}
  </details>;
}

function saveRecord(events: CivicEvent[], status: string) {
  const directory = events[0].directory!;
  const record = {
    scope: "Local simulation on a disposable test chain.",
    status, unit: "PC", initialPerPerson: openingPc, chainId: directory.chainId, token: directory.tokenAddress,
    treasury: directory.treasuryAddress,
    escrows: reviewGroups.map((g, i) => ({ name: g.name, address: directory.escrowAddresses[i] })),
    actors: cast.map((person, i) => ({ name: person.name, role: person.role, address: directory.addresses[i] })),
    events: events.map(e => ({
      time: new Date(e.ts).toISOString(), group: groupOf(e), question: cases[e.caseId].title,
      actor: cast[step(e).actor].name, action: step(e).op, details: step(e).detail,
      artifact: e.evidence, ...e.wallet, reputation: e.reputation, questionBonds: e.bonds
    }))
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "local-pc-" + directory.chainId + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Wallets({ events, show, choose, status }: View & { status: string }) {
  const directory = events[0]?.directory;
  const wallet = events.at(-1)?.wallet;
  if (!wallet || !directory) return <p>Wallet balances appear after the local funding check.</p>;
  const transactions = events.filter(e => e.wallet.tx).reverse();
  const last = transactions[0];
  const total = wallet.balances.reduce((sum, n) => sum + n, 0);
  const active = Array.from(new Set(events.flatMap(e => e.bonds.map(b => b.account))));
  const indexes = [...active, ...cast.map((_, i) => i).filter(i => !active.includes(i))];
  return <>
    <div className="trial-title">
      <h2>Funded test wallets</h2>
      <button type="button" onClick={() => saveRecord(events, status)}><Download size={15} /> Save record</button>
    </div>
    <div className="trial-funding">
      <b><Wallet size={17} />{format(total)} in wallets</b>
      <span>{format(wallet.held)} in escrow</span>
      <span>{format(wallet.treasury)} in treasury</span>
      <strong><CheckCircle2 size={14} /> {format(openingPc * cast.length)} accounted for</strong>
    </div>
    <p className="civic-note">Each person starts with {openingPc} PC on a fresh local chain. Only test tokens move. Balances below reflect confirmed transactions.</p>
    {last && <div className="trial-recent" key={last.wallet.tx}>
      <small>Latest transfer · {transactions.length} confirmed</small>
      <button type="button" className="civic-link" onClick={() => choose(last.caseId)}>
        {step(last).action} · {cases[last.caseId].title}<ArrowUpRight size={14} />
      </button>
      <Receipt event={last} events={events} />
    </div>}
    <div className="trial-wallets" aria-label="Wallet balances">
      <div className="trial-column"><span>Participant</span><span>Address</span><span>Change</span><span>Balance</span></div>
      {indexes.map(i => {
        const pc = wallet.balances[i], delta = pc - openingPc;
        return <button type="button" key={i} onClick={() => show(i)}>
          <span>{cast[i].name}</span>
          <code>{short(directory.addresses[i])}</code>
          <span data-sign={Math.sign(delta)}>{delta > 0 ? "+" : ""}{delta}</span>
          <b>{format(pc)}</b>
        </button>;
      })}
    </div>
    <details className="trial-receipt">
      <summary>Local contracts and transaction history</summary>
      <p>Local chain {directory.chainId} · The addresses and transaction references remain visible after cleanup.</p>
      <div>PC token <code>{directory.tokenAddress}</code></div>
      <div>Treasury <code>{directory.treasuryAddress}</code></div>
      {reviewGroups.map((g, i) => <div key={g.name}>{g.name} <code>{directory.escrowAddresses[i]}</code></div>)}
      {transactions.map(event => <div key={event.wallet.tx}>
        <b>{groupOf(event)} · {step(event).action}</b>
        <Receipt event={event} events={events} />
      </div>)}
    </details>
  </>;
}

export function Appeals({ events, show, choose }: View) {
  const appeals = events.filter(e => step(e).op === "BondedAppeal");
  return <>
    <h2>Bonded appeals</h2>
    <p className="civic-note">Each group names an appeal juror before a challenge. The first juror, author and challenger cannot decide the appeal. The assigned juror must disclose conflicts before ruling.</p>
    {!appeals.length && <div className="trial-recent">
      <b>No bonded appeal filed yet</b>
      <p>Watch for a challenge after a question enters the registry. Earlier appeals of a moderator’s decline are free and appear in Moderation.</p>
    </div>}
    {appeals.map(filed => {
      const history = events.filter(e => e.caseId === filed.caseId);
      const find = (op: CaseStep["op"]) => history.find(e => step(e).op === op);
      const original = find("Sustained")!;
      const assigned = find("SelectJuror"), clear = find("ClearConflict");
      const verdict = find("Upheld") ?? find("Overturned");
      const won = verdict && step(verdict).op === "Overturned";
      const current = history.at(-1)!;
      const reviewer = reviewGroups.find(g => g.name === groupOf(filed))!.appealJuror;
      const actor = step(original).actor;
      const appellant = step(filed).actor;
      const bond = current.bonds.find(b => b.type === "Appeal")!;
      return <article className="trial-appeal" key={filed.caseId}>
        <div className="civic-heading"><span>{groupOf(filed)}</span>
          <b data-op={step(current).op}>{step(current).stage}</b></div>
        <button type="button" className="civic-link" onClick={() => choose(filed.caseId)}>
          {cases[filed.caseId].title}<ArrowUpRight size={15} />
        </button>
        <div className="trial-jurors">
          <button type="button" onClick={() => show(actor)}><small>First ruling</small>{cast[actor].name}</button>
          <ArrowRight size={16} aria-hidden />
          <button type="button" onClick={() => show(reviewer)}><small>{assigned ? "Assigned juror" : "Standing juror"}</small>{cast[reviewer].name}</button>
          <span><ShieldCheck size={16} />{clear ? "No conflict declared" : assigned ? "Disclosure pending" : "Assignment pending"}</span>
        </div>
        <p><b>{cast[appellant].name} appealed</b> · {step(filed).detail}</p>
        {verdict && <p><b>{cast[reviewer].name} {won ? "overturned" : "upheld"}</b> · {step(verdict).detail}</p>}
        <p className="trial-result">{bond.amount} PC {bond.refunded ? "returned to " + cast[appellant].name :
          bond.slashed ? "sent to treasury" : "held for review"}</p>
        {won && <p className="civic-note">Only the appeal bond returns. The original slash and reward stand.</p>}
        <details className="trial-receipt">
          <summary>Review history and receipts</summary>
          {[original, filed, assigned, clear, verdict].map(e => e && <div key={e.step}>
            <b>{cast[step(e).actor].name} · {step(e).action}</b>
            <p>{step(e).detail}</p>
            <Receipt event={e} events={events} />
          </div>)}
        </details>
      </article>;
    })}
  </>;
}
