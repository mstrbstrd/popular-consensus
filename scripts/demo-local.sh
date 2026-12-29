#!/usr/bin/env bash
# Start the local rehearsal on loopback. Own only the Anvil process we start.
set -euo pipefail
cd "$(dirname "$0")/.."
for tool in pnpm node forge anvil; do
  command -v "$tool" >/dev/null || { echo "Install $tool before starting the demo." >&2; exit 1; }
done

if [[ -z "${PC_DEMO_DATABASE_URL:-}" ]]; then
  docker compose up -d --wait postgres
  export PC_DEMO_DATABASE_URL="postgresql://pc:pc@127.0.0.1:5432/popular_consensus"
fi
# Ignore inherited production database, wallet, RPC and bundler settings.
unset DEPLOYER_PRIVATE_KEY P256_VERIFIER_ADDRESS PC_AA_P256_VERIFIER PC_AA_BUNDLER_URL PC_AA_BUNDLER_PRIVATE_KEY
unset PC_AA_ENTRY_POINT PC_AA_ACCOUNT_FACTORY PC_AA_PAYMASTER PC_LOCAL_DEPLOYMENT_FILE PC_AUTH_ORIGINS
unset NODE_ENV NEXT_DIST_DIR PC_SECURE_AUTH_COOKIES
db=$(node --input-type=module <<'JS'
import { createServer } from "node:net";
const db = new URL(process.env.PC_DEMO_DATABASE_URL);
if (!["postgres:", "postgresql:"].includes(db.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(db.hostname)) {
  throw new Error("Use a local PostgreSQL database for practice.");
}
db.search = "?schema=pc_local_demo";
for (const port of [3000, 4000, 8545]) {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.on("error", () => reject(new Error("Free local port " + port + " before starting the demo.")));
    probe.listen(port, "127.0.0.1", () => probe.close(resolve));
  });
}
console.log(db.href);
JS
)
export DATABASE_URL="$db" HOST=127.0.0.1 PORT=4000 ARTIFACT_DIR="$PWD/data/demo-artifacts"
export PC_DEV_MODE=true PC_DEMO_MODE=true PC_REQUIRE_AUTH=false
export RPC_URL=http://127.0.0.1:8545 PC_AA_RPC_URL=http://127.0.0.1:8545 PC_AA_CHAIN_ID=31337
export NEXT_PUBLIC_API_URL=http://127.0.0.1:4000 NEXT_TELEMETRY_DISABLED=1
# Enable the bounded local simulation runner for this loopback demo only.
export PC_SIMULATION_ROOT="$PWD"
export NO_PROXY="localhost,127.0.0.1,${NO_PROXY:-}" no_proxy="localhost,127.0.0.1,${no_proxy:-}"

pnpm db:migrate
anvil --silent --host 127.0.0.1 --port 8545 &
chain=$!
trap 'kill "$chain" 2>/dev/null || true' EXIT
trap 'exit 130' INT TERM
# The normal deploy command uses offline builds. Fetch the pinned compiler on first use.
(cd packages/contracts && forge build)
kill -0 "$chain"
pnpm contracts:deploy:local
pnpm --filter @pc/web build
echo "Local demo only. Use made-up details. Open http://127.0.0.1:3000/testing when the API is ready."
pnpm --parallel --filter @pc/api --filter @pc/web start
