"use client";

import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Activity, Inbox, FlaskConical, Home, LogIn, LogOut, Menu, Rss, UserPlus, UserRound, X, type LucideIcon } from "lucide-react";
import logoMark from "../src/logo2026_nobackground.png";
import "../app/simulation-entry.css";
import { inbox } from "../src/inbox";
import { siteCopy } from "./copy";
import { IconLabel, IconOnly } from "./IconLabel";

type AppFrameProps = {
  active?: "home" | "feed" | "account" | "login" | "signup" | "testing" | "simulations" | "inbox";
  children: ReactNode;
};

type NavItem = {
  href: string;
  icon: LucideIcon;
  key: NonNullable<AppFrameProps["active"]>;
  label: string;
};

const publicNavItems: NavItem[] = [
  { href: "/", icon: Home, key: "home", label: siteCopy.nav.home },
  { href: "/feed", icon: Rss, key: "feed", label: siteCopy.nav.feed },
  { href: "/testing", icon: FlaskConical, key: "testing", label: siteCopy.nav.testing },
  { href: "/simulations", icon: Activity, key: "simulations", label: siteCopy.nav.simulations },
];

const inboxNavItem: NavItem = { href: "/inbox", icon: Inbox, key: "inbox", label: "Inbox" };
const accountNavItem: NavItem = { href: "/account", icon: UserRound, key: "account", label: siteCopy.nav.account };
const apiBase = process.env.NEXT_PUBLIC_API_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:4000";

function hasLocalSession() {
  if (typeof window === "undefined") return false;
  return Boolean(window.localStorage.getItem("pc.activeUserId"));
}

export function AppFrame({ active = "home", children }: AppFrameProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const navItems = isSignedIn ? [...publicNavItems, inboxNavItem, accountNavItem] : publicNavItems;

  useEffect(() => {
    const syncAuthState = () => setIsSignedIn(hasLocalSession());
    syncAuthState();
    window.addEventListener("storage", syncAuthState);
    window.addEventListener("pc-auth-changed", syncAuthState);
    return () => {
      window.removeEventListener("storage", syncAuthState);
      window.removeEventListener("pc-auth-changed", syncAuthState);
    };
  }, []);

  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!isSignedIn) { setUnread(0); return; }
    const count = (event: Event) => setUnread((event as CustomEvent<number>).detail);
    window.addEventListener("pc-inbox-count", count);
    let active = true;
    const check = async () => {
      if (document.hidden || pathname === "/inbox") return;
      try {
        const result = await inbox<{ unread: number }>("/count", undefined, AbortSignal.timeout(8000));
        if (active) setUnread(result.unread);
      } catch { if (active) setUnread(0); }
    };
    void check();
    const timer = window.setInterval(check, 20000);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pc-inbox-count", count);
    };
  }, [isSignedIn, pathname]);

  function logOut() {
    const token = window.localStorage.getItem("pc.authToken");
    void fetch(`${apiBase}/auth/logout`, {
      method: "POST", credentials: "include", keepalive: true,
      headers: token ? { authorization: "Bearer " + token } : {}
    }).catch(() => undefined);
    window.localStorage.removeItem("pc.authToken");
    window.localStorage.removeItem("pc.activeUserId");
    window.localStorage.removeItem("pc.smartAccountAddress");
    window.dispatchEvent(new Event("pc-auth-changed"));
    setIsSignedIn(false);
    setIsMenuOpen(false);
    if (pathname?.startsWith("/account") || pathname === "/inbox") router.push("/feed");
  }

  return (
    <main className="app-shell">
      <header className={`site-nav${isMenuOpen ? " menu-open" : ""}`}>
        <Link className="site-brand" href="/">
          <Image className="site-logo" src={logoMark} alt="" priority />
          <span>
            <small>Popular Consensus</small>
          </span>
        </Link>
        <button
          aria-controls="primary-nav-menu"
          aria-expanded={isMenuOpen}
          aria-label={isMenuOpen ? "Close navigation" : "Open navigation"}
          className="nav-toggle"
          type="button"
          data-mail={unread > 0 || undefined}
          onClick={() => setIsMenuOpen((open) => !open)}
        >
          <IconOnly icon={isMenuOpen ? X : Menu} />
        </button>
        <div className="nav-menu" id="primary-nav-menu">
          <nav aria-label="Primary navigation" className="nav-links">
            {navItems.map((item) => (
              <Link
                key={item.href}
                aria-current={active === item.key ? "page" : undefined}
                className={active === item.key ? "active" : ""}
                href={item.href}
                onClick={() => setIsMenuOpen(false)}
              >
                <IconLabel icon={item.icon}>{item.label}</IconLabel>
                {item.key === "inbox" && unread > 0 && <span className="inbox-count" aria-label={unread + " unread"}>{unread}</span>}
              </Link>
            ))}
          </nav>
          <div className="nav-actions">
            {isSignedIn ? (
              <button className="nav-button" type="button" onClick={logOut}>
                <IconLabel icon={LogOut}>Log out</IconLabel>
              </button>
            ) : (
              <>
                <Link className={active === "login" ? "active" : ""} href="/login" onClick={() => setIsMenuOpen(false)}>
                  <IconLabel icon={LogIn}>Log in</IconLabel>
                </Link>
                <Link className="button-link" href="/signup" onClick={() => setIsMenuOpen(false)}>
                  <IconLabel icon={UserPlus}>{siteCopy.actions.joinCrowd}</IconLabel>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>
      {children}
    </main>
  );
}
