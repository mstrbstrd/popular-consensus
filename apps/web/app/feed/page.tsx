import { AppFrame } from "../../components/AppFrame";
import { FeedPageClient } from "../../components/SocialClient";

export default async function FeedPage({ searchParams }: { searchParams: Promise<{ live?: string }> }) {
  const { live } = await searchParams;
  return (
    <AppFrame active="feed">
      <FeedPageClient liveFeed={live === "1"} />
    </AppFrame>
  );
}
