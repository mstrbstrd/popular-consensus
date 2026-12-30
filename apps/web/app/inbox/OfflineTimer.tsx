import { Timer } from "lucide-react";
import type { Mailbox } from "../../src/inbox";
import type { TtlHours } from "../../src/offline-crypto";

const durations = [[1, "1 hour"], [24, "24 hours"], [168, "7 days"], [720, "30 days"]] as const;

export function TimerSelect({ label, value, change, disabled, limit = 720 }: {
  label: string; value: TtlHours; change: (n: TtlHours) => void; disabled: boolean; limit?: TtlHours;
}) {
  return <select aria-label={label} value={value} disabled={disabled}
    onChange={e => change(Number(e.target.value) as TtlHours)}>
    {durations.map(([n, text]) => <option key={n} value={n} disabled={n > limit}>{text}</option>)}
  </select>;
}

export function DemoTimer({ timersMs, hours }: { timersMs: Mailbox["timersMs"]; hours: TtlHours }) {
  if (timersMs[hours] === hours * 3600000) return null;
  return <small className="mail-speed"><Timer size={15}/> Demo timer · {timersMs[hours] / 1000} seconds</small>;
}
