import { SimulationManager, simulationResponse } from "../../../src/simulation-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// All tabs observe the same child in the single-process local demo. Keep it
// across route reloads, including while the runner cleans up its own services.
const host = globalThis as typeof globalThis & { pcSimulationManager?: SimulationManager };
const manager = host.pcSimulationManager ??= new SimulationManager();

function handle(request: Request) {
  return simulationResponse(request, manager, process.env.PC_SIMULATION_ROOT);
}

export { handle as GET, handle as POST, handle as DELETE };
