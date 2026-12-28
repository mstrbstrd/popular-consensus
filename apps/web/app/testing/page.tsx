import { AppFrame } from "../../components/AppFrame";
import { CommunityDemo } from "../../components/CommunityDemo";

export default function TestingPage() {
  return (
    <AppFrame active="testing">
      <div className="testing-page">
        <CommunityDemo />
      </div>
    </AppFrame>
  );
}
