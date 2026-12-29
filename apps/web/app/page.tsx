import Link from "next/link";
import { ArrowUpRight, CirclePlay, Rss, Sparkles, UsersRound, House } from "lucide-react";
import { AppFrame } from "../components/AppFrame";
import { IconLabel } from "../components/IconLabel";

export default function Page() {
  return (
    <AppFrame active="home">
      <div className="home-page">
        <section className="home-intro" aria-labelledby="home-title">
          <p className="eyebrow">A town square for questions</p>
          <h1 id="home-title">What’s on your mind?</h1>
          <p className="home-description">Ask something playful, share an idea or find out where your community stands.</p>
          <div className="home-entry-actions">
            <Link className="button-link home-primary" href="/feed">
              <IconLabel icon={Rss}>Open feed</IconLabel>
            </Link>
            <Link className="home-simulations" href="/simulations">
              <IconLabel icon={CirclePlay}>Watch simulations</IconLabel>
            </Link>
          </div>
          <small className="home-demo-note">This is a demo. Use made-up details and test accounts. The operator can see votes.</small>
        </section>

        <section className="home-examples" aria-labelledby="example-title">
          <div className="home-examples-heading">
            <h2 id="example-title">Start with a little curiosity</h2>
            <p>Fictional polls to explore</p>
          </div>
          <div className="home-example-grid">
            <Link className="home-example" href="/q/question-geese-demo">
              <span className="home-example-kind"><IconLabel icon={Sparkles}>Just for fun</IconLabel></span>
              <h3>Should the geese have their own seat at the neighbourhood picnic?</h3>
              <span className="home-example-link">View question <ArrowUpRight aria-hidden="true" className="ui-icon" /></span>
            </Link>
            <Link className="home-example" href="/q/question-picnic-demo">
              <span className="home-example-kind"><IconLabel icon={UsersRound}>Make a plan</IconLabel></span>
              <h3>What should we bring to the neighbourhood picnic?</h3>
              <span className="home-example-link">View question <ArrowUpRight aria-hidden="true" className="ui-icon" /></span>
            </Link>
            <Link className="home-example" href="/q/question-repairs-demo">
              <span className="home-example-kind"><IconLabel icon={House}>Life together</IconLabel></span>
              <h3>Should our fictional co-op get quotes for roof repairs in stages?</h3>
              <span className="home-example-link">View question <ArrowUpRight aria-hidden="true" className="ui-icon" /></span>
            </Link>
          </div>
        </section>
      </div>
    </AppFrame>
  );
}
