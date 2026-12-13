"use client";
import { useState } from "react";
import { freeStarts, berlinNow, type Day } from "@/lib/day-view";
import { courtQuote, type CourtOptions } from "@/lib/court-options";
type Court = Day["courts"][number] & CourtOptions & { isActive: boolean };
type Props = {
  day: Omit<Day, "settings" | "courts"> & {
    settings: Day["settings"] & { externalHourlyRateCents: number };
    courts: Court[];
  };
  duration: number;
  member: boolean;
  favorites: number[];
  selected: { courtId: number; date: string; time: string } | null;
  choose: (id: number, time: string) => void;
  changeDuration: (value: number) => void;
};
const euro = new Intl.NumberFormat("de-DE", {
  style: "currency",
  currency: "EUR",
});
const periods = [
  ["all", "Ganztags"],
  ["morning", "Vor 12 Uhr"],
  ["afternoon", "12–17 Uhr"],
  ["evening", "Ab 17 Uhr"],
];
export function FreeTimes({
  day,
  duration,
  member,
  favorites,
  selected,
  choose,
  changeDuration,
}: Props) {
  const [period, filter] = useState("all"),
    [court, select] = useState("all"),
    [open, toggle] = useState(false);
  const { settings } = day;
  const courts = day.courts
    .filter((c) => c.isActive)
    .sort(
      (a, b) =>
        Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)),
    );
  const times = open
    ? freeStarts<Court>(day, duration, berlinNow(), period)
    : [];
  const visible = courts.filter(
    (c) => court === "all" || String(c.id) === court,
  );
  const options = Array.from(
    {
      length: Math.floor(
        settings.maxBookingDurationMinutes / settings.slotDurationMinutes,
      ),
    },
    (_, i) => (i + 1) * settings.slotDurationMinutes,
  );
  return (
    <details
      className="free-times"
      open={open}
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary>
        Freie Zeiten finden{" "}
        <span>
          {day.date.slice(8)}.{day.date.slice(5, 7)}. · {duration || "–"} Min.
        </span>
      </summary>
      {open && (
        <>
          <div className="time-search">
            <label>
              Platz
              <select value={court} onChange={(e) => select(e.target.value)}>
                <option value="all">Alle Plätze</option>
                {courts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {favorites.includes(c.id) ? "★ " : ""}
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Spieldauer
              <select
                value={duration}
                onChange={(e) => changeDuration(Number(e.target.value))}
              >
                {!options.includes(duration) && (
                  <option value={duration} disabled>
                    Bitte wählen
                  </option>
                )}
                {options.map((n) => (
                  <option key={n} value={n}>
                    {n} Min.
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="time-period">
            {periods.map(([v, label]) => (
              <button
                type="button"
                key={v}
                onClick={() => filter(v)}
                aria-pressed={period === v}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="time-results">
            {visible.map((c) => {
              const slots = times.filter((t) => t.court.id === c.id);
              if (!slots.length) return null;
              return (
                <section key={c.id}>
                  <h3>
                    {favorites.includes(c.id) && (
                      <span aria-label="Lieblingsplatz">★ </span>
                    )}
                    {c.name}
                  </h3>
                  <div>
                    {slots.map(({ time }) => {
                      const start =
                        Number(time.slice(0, 2)) * 60 +
                        Number(time.slice(3)) -
                        settings.openingHour * 60;
                      const price = courtQuote(
                        c,
                        settings.externalHourlyRateCents,
                        duration,
                        start,
                        member,
                        0,
                        false,
                        settings.openingHour,
                      );
                      if (price == null) return null;
                      return (
                        <button
                          type="button"
                          key={time}
                          aria-label={
                            c.name +
                            " um " +
                            time +
                            " Uhr, " +
                            (member ? "kostenfrei" : euro.format(price / 100))
                          }
                          aria-pressed={
                            selected?.date === day.date &&
                            selected.courtId === c.id &&
                            selected.time === time
                          }
                          onClick={() => choose(c.id, time)}
                        >
                          {time}
                          {!member && <small>{euro.format(price / 100)}</small>}
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
            {!times.some((t) => visible.includes(t.court)) && (
              <p role="status">
                Keine passende Zeit. Versuche eine andere Dauer oder einen
                anderen Tag.
              </p>
            )}
          </div>
          <footer>
            {member
              ? "Für Mitglieder kostenfrei"
              : "Platzpreis für die gesamte Spielzeit ohne Extras"}{" "}
            · Auswahl vor der Buchung bestätigen
          </footer>
          {member && (
            <a href="/verein?bereich=Spielen">
              Spielpartner finden oder Warteliste öffnen →
            </a>
          )}
        </>
      )}
    </details>
  );
}
