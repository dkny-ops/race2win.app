"use client";
import type { MouseEvent, ReactNode } from "react";

export function ReferralSignInLink({ className, children }: { className: string; children: ReactNode }) {
  const origin = process.env.NODE_ENV === "development" ? "http://localhost:3000" : "https://play.racetowin.app";
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    const referral = new URL(window.location.href).searchParams.get("ref");
    if (!referral || !/^[A-Za-z0-9_-]{32}$/.test(referral)) return;
    event.preventDefault();
    const capture = new URL("/api/referrals/capture", origin);
    capture.searchParams.set("game", "sign-in");
    capture.searchParams.set("ref", referral);
    window.location.assign(capture.toString());
  }
  return <a className={className} href={`${origin}/sign-in`} onClick={follow}>{children}</a>;
}
