import { AppFrame } from "../../components/AppFrame";
import { Moderation } from "./Moderation";
import "./moderation.css";

export const metadata = { title: "Question review · Popular Consensus" };

export default async function ModerationPage({ searchParams }: {
  searchParams: Promise<{ group?: string; practice?: string; mine?: string }>;
}) {
  const { group, practice, mine } = await searchParams;
  const sandbox = practice === "1";
  const section = mine === "1" ? "mine" : group ?? "";
  return (
    <AppFrame active="feed">
      <Moderation key={String(sandbox) + section} practice={sandbox} initialSection={section} />
    </AppFrame>
  );
}
