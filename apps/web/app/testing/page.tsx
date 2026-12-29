import { ArrowRight, CirclePlay, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { AppFrame } from "../../components/AppFrame";
import { CommunityDemo } from "../../components/CommunityDemo";
import { IconLabel } from "../../components/IconLabel";

export default function TestingPage() {
  return (
    <AppFrame active="testing">
      <div className="testing-page">
        <div className="testing-simulations">
          <Link href="/moderation?practice=1">
            <IconLabel icon={ShieldCheck}>Try moderating questions</IconLabel>
          </Link>
          <Link href="/simulations">
            <IconLabel icon={CirclePlay}>Watch simulations</IconLabel>
            <ArrowRight className="ui-icon" aria-hidden="true" />
          </Link>
        </div>
        <CommunityDemo />
      </div>
    </AppFrame>
  );
}
