"use client";
import { LeagueResults } from "@/components/LeagueResults";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CourtWeather } from "@/components/CourtWeather";
import { berlinNow, firstStarts, type Day } from "@/lib/day-view";

type Post = {
  id: string;
  kind: string;
  title: string;
  note: string;
  starts: string | null;
};
type Home = {
  name: string | null;
  next: { startTime: string; court: { name: string } } | null;
  posts: Post[];
  events: Post[];
};
function stamp(date: string) {
  return new Date(date).toLocaleString("de-DE", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
export default function HomePage() {
  const [home, setHome] = useState<Home | null>(),
    [day, setDay] = useState<Day | null>(),
    [now, setNow] = useState("");
  useEffect(() => {
    let ctrl = new AbortController();
    function refresh() {
      ctrl.abort();
      ctrl = new AbortController();
      const { signal } = ctrl;
      const t = berlinNow();
      setNow(t);
      async function get(url: string) {
        const r = await fetch(url, { signal, cache: "no-store" });
        if (!r.ok) throw Error();
        return r.json();
      }
      get("/api/club/home")
        .then((v) => {
          if (!signal.aborted) setHome(v);
        })
        .catch(() => {
          if (!signal.aborted) setHome(null);
        });
      get("/api/availability?date=" + t.slice(0, 10))
        .then((v) => {
          if (!signal.aborted) setDay(v);
        })
        .catch(() => {
          if (!signal.aborted) setDay(null);
        });
    }
    function reset() {
      setHome(undefined);
      setDay(undefined);
      refresh();
    }
    refresh();
    const id = setInterval(() => {
      if (!document.hidden) refresh();
    }, 120000);
    window.addEventListener("session-changed", reset);
    window.addEventListener("focus", refresh);
    return () => {
      ctrl.abort();
      clearInterval(id);
      window.removeEventListener("session-changed", reset);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  const free = day ? firstStarts(day, now) : [];
  return (
    <div className="landing">
      <section className="welcome">
        <Image
          src="/tennisanlage-hero.jpg"
          alt=""
          fill
          priority
          sizes="100vw"
          style={{ objectFit: "cover" }}
        />
        <div>
          <p>Tennisanlage Marburg-Marbach</p>
          <h1>
            {home?.name ? "Hallo, " + home.name + "!" : "Zeit für Tennis."}
          </h1>
          {home?.next ? (
            <Link className="next-game" href="/meine-buchungen">
              Nächste Buchung · {stamp(home.next.startTime)} Uhr ·{" "}
              {home.next.court.name} →
            </Link>
          ) : (
            <span>
              {home?.name
                ? "Du hast aktuell keine anstehenden Buchungen."
                : "Für Mitglieder und Gäste des TV Europabad Marbach"}
            </span>
          )}
          <Link className="start-game" href="/buchen">
            Platz buchen <span aria-hidden>↗</span>
          </Link>
        </div>
      </section>
      <section className="today-panel">
        <div className="landing-line">
          <h2>Heute auf der Anlage</h2>
          {now && <CourtWeather date={now.slice(0, 10)} time={now.slice(11)} />}
        </div>
        {free.length ? (
          <>
            <p>Früheste freie Startzeiten pro Platz</p>
            <div className="starts">
              {free.map(({ court, time, duration }) => (
                <Link
                  key={court.id}
                  href={
                    "/buchen?date=" +
                    day?.date +
                    "&court=" +
                    court.id +
                    "&time=" +
                    time +
                    "&duration=" +
                    duration
                  }
                >
                  <span>{court.name}</span>
                  <strong>{time} Uhr ↗</strong>
                  <small>{duration} Minuten</small>
                </Link>
              ))}
            </div>
          </>
        ) : (
          <div className="landing-line">
            <span>
              {day === undefined
                ? "Freie Zeiten werden geladen …"
                : day === null
                  ? "Verfügbarkeit momentan nicht abrufbar."
                  : "Heute gibt es keine weiteren freien Zeiten."}
            </span>
            <Link href="/buchen">Kalender öffnen →</Link>
          </div>
        )}
      </section>
      <div className="news-grid">
        {[
          ["Neuigkeiten", "Meldung"],
          ["Veranstaltungen", "Termin"],
          ["Mannschaftsergebnisse", "Ergebnis"],
        ].map(([label, kind]) => {
          const items =
            kind === "Termin"
              ? home?.events
              : home?.posts.filter((p) => p.kind === kind);
          return (
            <section key={kind}>
              <h2>{label}</h2>
              {kind === "Ergebnis" && <LeagueResults compact />}
              {kind === "Ergebnis" && !items?.length ? null : items?.length ? (
                items.map((p) => (
                  <article key={p.id}>
                    {p.starts && <small>{stamp(p.starts)} Uhr</small>}
                    <strong>{p.title}</strong>
                    <p>{p.note}</p>
                  </article>
                ))
              ) : (
                <p>
                  {home === null
                    ? "Zurzeit nicht abrufbar."
                    : home === undefined
                      ? "Lädt …"
                      : kind === "Termin" && !home.name
                        ? "Melde dich für den Vereinskalender an."
                        : kind === "Termin"
                          ? "Keine anstehenden Veranstaltungen."
                          : kind === "Meldung"
                            ? "Keine aktuellen Meldungen."
                            : "Noch keine Ergebnisse veröffentlicht."}
                </p>
              )}
              {kind === "Termin" && home?.name && (
                <Link href="/verein?bereich=Termine">
                  Zum Vereinskalender →
                </Link>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
