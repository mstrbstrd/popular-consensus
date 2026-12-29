import { AppFrame } from "../../components/AppFrame";
import { SimulationViewer } from "./SimulationViewer";
import "./simulations.css";

export const metadata = { title: "Simulations · Popular Consensus" };

export default function SimulationsPage() {
  return <AppFrame active="simulations"><SimulationViewer /></AppFrame>;
}
