"use client";
import { useEffect, useState } from "react";
type Stats = {
  year: number;
  pending: number | null;
  fulfillment: number | null;
  daily?: { ok: boolean; time: string };
  series: Record<string, number[]>;
  hours: number[];
  heat: number[][];
  courts: { name: string; count: number }[];
  birthdays: { name: string; date: string }[];
  ages: number[];
  missing: number;
  open: number | null;
};
export function ClubStats() {
  const [previous, setPrevious] = useState(false),
    [metric, setMetric] = useState("Bestätigte Buchungen"),
    [data, set] = useState<Stats>(),
    [error, fail] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/admin/statistics?previous=" + Number(previous), {
      signal: ctrl.signal,
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(set)
      .catch(() => {
        if (!ctrl.signal.aborted) fail(true);
      });
    return () => ctrl.abort();
  }, [previous]);
  if (!data)
    return (
      <p>
        {error ? "Auswertung nicht verfügbar." : "Auswertung wird geladen …"}
      </p>
    );
  const values = data.series[metric] ?? [],
    max = Math.max(1, ...values);
  return (
    <section className="club-panel">
      <div className="club-row">
        <strong>🟢 Datenbank erreichbar</strong>
        <span>
          {data.daily
            ? (data.daily.ok &&
              Date.now() - Date.parse(data.daily.time) < 36 * 3600000
                ? "🟢"
                : "🔴") +
              " Tageslauf · " +
              new Date(data.daily.time).toLocaleString("de-DE")
            : "🟡 Erster Tagesbericht steht aus"}
        </span>
        {data.pending != null && <span>{data.pending} offene Freigaben</span>}
        {data.fulfillment != null && (
          <span>Arbeitsstunden aktuell · {data.fulfillment} % erfüllt</span>
        )}
      </div>
      <h2>Vereinsentwicklung · {data.year}</h2>
      <div className="club-row">
        <select
          aria-label="Kennzahl"
          value={metric}
          onChange={(e) => setMetric(e.target.value)}
        >
          {Object.keys(data.series).map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <button onClick={() => setPrevious(!previous)}>
          {previous ? "Aktuelles Jahr" : "Vorjahr"}
        </button>
      </div>
      <div className="club-bars">
        {values.map((v, i) => (
          <div key={i}>
            <small>{v.toLocaleString("de-DE")}</small>
            <i style={{ height: (105 * v) / max }} />
            <span>
              {new Date(2024, i).toLocaleString("de-DE", { month: "short" })}
            </span>
          </div>
        ))}
      </div>
      <p>
        {data.courts.map((c) => c.name + " · " + c.count).join("　")} ·{" "}
        {data.missing} nicht erschienen{" "}
        {data.open !== null &&
          " · Offene Beiträge " +
            data.open.toLocaleString("de-DE", {
              style: "currency",
              currency: "EUR",
            })}
      </p>
      <details>
        <summary>Auslastung nach Wochentag und Stunde</summary>
        <p>
          Anteil gebuchter Minuten an allen Platzstunden im Kalenderjahr,
          einschließlich Sperrzeiten.
        </p>
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Tag</th>
                {data.hours.map((h) => (
                  <th key={h}>{h} Uhr</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.heat.map((row, i) => (
                <tr key={i}>
                  <th>{["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"][i]}</th>
                  {row.map((v, j) => (
                    <td
                      key={j}
                      style={{ background: "rgba(34,130,90," + v / 150 + ")" }}
                    >
                      {v}%
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      {!!data.ages.length && (
        <details>
          <summary>Altersgruppen und Geburtstage</summary>
          <p>
            {data.ages
              .map(
                (v, i) =>
                  ["Unter 18", "18–29", "30–49", "50–64", "65+"][i] + ": " + v,
              )
              .join(" · ")}
          </p>
          {data.birthdays.map((b, i) => (
            <p key={i}>
              {b.date.split("-").reverse().join(".")}. {b.name}
            </p>
          ))}
        </details>
      )}
    </section>
  );
}
