import Image from "next/image";
import Link from "next/link";
import { FlaskConical, Rss, UserPlus } from "lucide-react";
import { AppFrame } from "../components/AppFrame";
import { IconLabel } from "../components/IconLabel";
import logoMark from "../src/logo2026_nobackground.png";

export default function Page() {
  return (
    <AppFrame active="home">
      <section className="home-hero">
        <div className="home-brand-signal">
          <Image src={logoMark} alt="" priority />
        </div>
        <div className="home-copy">
          <p className="eyebrow">Popular Consensus</p>
          <h1>Seek the Wisdom of the Crowd.</h1>
          <p>From the best picnic snack to the next bus route, what would you ask your neighbours?</p>
          <div className="button-row">
            <Link className="button-link" href="/feed">
              <IconLabel icon={Rss}>Open feed</IconLabel>
            </Link>
            <Link className="button-link secondary" href="/signup">
              <IconLabel icon={UserPlus}>Create account</IconLabel>
            </Link>
          </div>
          <small className="home-demo-note">This is a demo. Use made-up details and test accounts. The operator can see votes.</small>
        </div>
      </section>
      <section className="home-grid">
        <Link className="home-tile" href="/feed">
          <span>01</span>
          <strong>
            <IconLabel icon={Rss}>Questions</IconLabel>
          </strong>
          <small>
            Find a conversation or start one in your community
          </small>
        </Link>
        <Link className="home-tile" href="/signup">
          <span>02</span>
          <strong>
            <IconLabel icon={UserPlus}>Create account</IconLabel>
          </strong>
          <small>Try signing in with a test passkey or wallet</small>
        </Link>
        <Link className="home-tile" href="/testing">
          <span>03</span>
          <strong>
            <IconLabel icon={FlaskConical}>Try demo</IconLabel>
          </strong>
          <small>Switch roles, try a ballot and see how the count works</small>
        </Link>
      </section>
    </AppFrame>
  );
}
