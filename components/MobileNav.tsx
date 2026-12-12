"use client";
import { useEffect } from "react";
import Link from "next/link";
export function MobileNav() {
  useEffect(() => {
    document.documentElement.classList.toggle(
      "club-dark",
      localStorage.getItem("club-theme") === "dark",
    );
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("/club-sw.js").catch(() => undefined);
  }, []);
  return (
    <nav className="club-mobile" aria-label="Schnellzugriff">
      <Link href="/">Start</Link>
      <Link href="/buchen">Buchen</Link>
      <Link href="/meine-buchungen">Termine</Link>
      <Link href="/verein">Verein</Link>
    </nav>
  );
}
