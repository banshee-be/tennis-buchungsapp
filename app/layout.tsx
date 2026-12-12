import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/Header";
import "./globals.css";
import "./club.css";
import "./design.css";
import {MobileNav} from "@/components/MobileNav";

export const metadata: Metadata = {
  title: "TV Europabad Marbach Platzbuchung",
  description: "Platzbuchung der Tennisanlage Marburg-Marbach"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const clubName = process.env.NEXT_PUBLIC_CLUB_NAME ?? "TV Europabad Marbach";

  return (
    <html lang="de">
      <body>
        <a href="#inhalt" className="skip-nav">Zum Inhalt</a>
        <Header clubName={clubName} />
        <main id="inhalt">{children}</main>
        <MobileNav/>
        <footer className="site-footer">
          <div>
            <strong>{clubName}</strong>
            <span>Platzbuchung für Mitglieder und Gastspieler</span>
          </div>
          <div className="footer-links">
            <Link href="/buchungsbedingungen">Buchungsbedingungen</Link>
            <Link href="/datenschutz">Datenschutz</Link>
            <Link href="/impressum">Impressum</Link>
            <Link href="/admin">Admin-Bereich</Link>
          </div>
        </footer>
      </body>
    </html>
  );
}
