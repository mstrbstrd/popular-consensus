import { ArrowRight, CirclePlay } from "lucide-react";
import Link from "next/link";
import { AppFrame } from "../../components/AppFrame";
import { CommunityDemo } from "../../components/CommunityDemo";
import { IconLabel } from "../../components/IconLabel";

export default function TestingPage() {
  return (
    <AppFrame active="testing">
      <div className="testing-page">
        <div className="testing-simulations">
          <span>What happens when hundreds vote at once?</span>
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
