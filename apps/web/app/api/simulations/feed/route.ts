import { FeedManager, feedResponse } from "../../../../src/feed-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A single process owns the local feed. Open tabs observe the same trial.
const host = globalThis as typeof globalThis & { pcFeedManager?: FeedManager };
const manager = host.pcFeedManager ??= new FeedManager();

function handle(request: Request) {
  return feedResponse(request, manager, process.env.PC_SIMULATION_ROOT);
}

export { handle as GET, handle as POST, handle as DELETE };
