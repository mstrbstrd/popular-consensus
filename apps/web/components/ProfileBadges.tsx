import type { ProfileBadge } from "@pc/shared";
import { Award, Flag, ShieldCheck } from "lucide-react";
import "./profile-badges.css";

function Emblem({ category }: Pick<ProfileBadge, "category">) {
  const Icon = category === "Conduct" ? Flag : category === "Role" ? ShieldCheck : Award;
  return <Icon size={16} aria-hidden />;
}

function BadgeDate({ value }: { value: number }) {
  const date = new Date(value);
  return <time dateTime={date.toISOString()}>{date.toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric"
  })}</time>;
}

export function BadgePreview({ badges }: { badges: ProfileBadge[] }) {
  if (!badges.length) return null;
  const [first] = badges;
  return <span className="pc-badge-peek" data-badge={first.category}>
    <Emblem category={first.category} />
    <span>{first.label}{first.group && " · " + first.group.name}{badges.length > 1 && " +" + (badges.length - 1)}</span>
  </span>;
}

function BadgeCard({ badge }: { badge: ProfileBadge }) {
  return <div className="pc-badge-card" data-badge={badge.category}>
    <div className="pc-badge-title">
      <Emblem category={badge.category} />
      <strong>{badge.label}</strong>
      {badge.count !== undefined && <span>×{badge.count}</span>}
    </div>
    {badge.group && <strong>{badge.group.name}</strong>}
    <span>{badge.description}</span>
    {badge.latestAt !== undefined && <small>
      {badge.count === 1 ? "Recorded " : "Latest "} <BadgeDate value={badge.latestAt} />
      {badge.expiresAt !== undefined && <> · Expires <BadgeDate value={badge.expiresAt} /></>}
    </small>}
  </div>;
}

export function ProfileBadges({ badges }: { badges: ProfileBadge[] }) {
  const cards = badges.map(badge => <BadgeCard key={badge.label + "/" + (badge.group?.id ?? "")} badge={badge} />);
  return <section className="pc-badges" aria-label="Community badges">
    <h3>Community badges <span>{badges.length}</span></h3>
    {!cards.length && <p>No public badges yet. A public question reaching a vote earns the Poll author badge.</p>}
    <div className="pc-badge-list">{cards.slice(0, 6)}</div>
    {cards.length > 6 && <details>
      <summary>Show {cards.length - 6} more badges</summary>
      <div className="pc-badge-list">{cards.slice(6)}</div>
    </details>}
  </section>;
}
