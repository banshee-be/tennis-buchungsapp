"use client";
import { useEffect, useState } from "react";
import type { Score } from "@/lib/league-scores";
type Feed = { scores: Score[]; url: string; updated: string };
export function LeagueResults({ compact = false }: { compact?: boolean }) {
  const [feed, set] = useState<Feed | null>(),
    [filter, choose] = useState(""),
    [expanded, expand] = useState(false),
    [offline, fail] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    async function refresh() {
      try {
        const r = await fetch("/api/club/results", { signal: ctrl.signal });
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!ctrl.signal.aborted) {
          set(data);
          fail(false);
        }
      } catch {
        if (!ctrl.signal.aborted) {
          fail(true);
          set((v) => v ?? null);
        }
      }
    }
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 3600000);
    return () => {
      ctrl.abort();
      clearInterval(timer);
    };
  }, []);
  const leagues = [...new Set(feed?.scores.map((x) => x.league))].sort();
  const rows = feed?.scores.filter((x) => !filter || x.league === filter) ?? [];
  const limit = compact ? 3 : 6;
  return (
    <div className="league-feed">
      {feed === undefined && <p>Ergebnisse werden geladen …</p>}
      {offline && <p>nuLiga ist gerade nicht erreichbar.</p>}
      {feed && (
        <>
          {!compact && leagues.length > 1 && (
            <select
              aria-label="Liga auswählen"
              value={filter}
              onChange={(e) => {
                choose(e.target.value);
                expand(false);
              }}
            >
              <option value="">Alle Ligen</option>
              {leagues.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          )}
          {!rows.length && (
            <p>Keine bestätigten Ergebnisse in den letzten zwölf Monaten.</p>
          )}
          {rows.slice(0, expanded ? undefined : limit).map((x) => {
            const [h, a] = x.score.split(":");
            return (
              <a
                className="scorecard"
                key={x.report}
                href={x.report}
                target="_blank"
                rel="noopener noreferrer"
                title="Spielbericht bei nuLiga öffnen"
              >
                <small>
                  {x.date.split("-").reverse().join(".")} · {x.league}
                </small>
                <span>
                  {x.home}
                  <b>{h}</b>
                </span>
                <span>
                  {x.away}
                  <b>{a}</b>
                </span>
                <small>
                  {x.sets && "Sätze " + x.sets + " · "}Spielbericht ↗
                </small>
              </a>
            );
          })}
          {rows.length > limit && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => expand(!expanded)}
            >
              {expanded
                ? "Weniger anzeigen"
                : "Alle " + rows.length + " Ergebnisse"}
            </button>
          )}
          <small>
            Stand{" "}
            {new Date(feed.updated).toLocaleString("de-DE", {
              timeZone: "Europe/Berlin",
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}{" "}
            ·{" "}
            <a target="_blank" rel="noopener noreferrer" href={feed.url}>
              nuLiga HTV ↗
            </a>
          </small>
        </>
      )}
    </div>
  );
}
