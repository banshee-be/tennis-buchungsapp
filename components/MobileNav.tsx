"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
const items = [
  ["/", "Start", "M3 11 12 3l9 8v10h-6v-7H9v7H3Z"],
  ["/buchen", "Buchen", "M4 3h16v18H4zM4 12h16M8 3v18M16 3v18"],
  [
    "/meine-buchungen",
    "Buchungen",
    "M3 5h18v16H3zM7 3v4m10-4v4M3 10h18M8 15l3 3 5-5",
  ],
  [
    "/verein",
    "Verein",
    "M16 21v-2a6 6 0 0 0-12 0v2M10 3a4 4 0 1 0 .01 0M17 5a4 4 0 0 1 0 7m1 2q4 1 4 7",
  ],
];
export function MobileNav() {
  const path = usePathname();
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
      {items.map(([href, label, d]) => (
        <Link
          key={href}
          href={href}
          aria-current={path === href ? "page" : undefined}
        >
          <svg
            aria-hidden
            width="21"
            height="21"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
          >
            <path d={d} />
          </svg>
          {label}
        </Link>
      ))}
    </nav>
  );
}
