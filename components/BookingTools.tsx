"use client";
import { useEffect, useState } from "react";
import { CourtWeather } from "./CourtWeather";
import { berlinNow, type Day } from "@/lib/day-view";
type Row = {
  id: string;
  startTime: string;
  updatedAt: string;
  durationMinutes: number;
  court?: { name: string; sport?: string };
  canMove?: boolean;
  canManageGame?: boolean;
};
export function BookingTools({
  b,
  reload,
}: {
  b: Row;
  reload: () => Promise<void>;
}) {
  const [date, setDate] = useState(""),
    [day, set] = useState<Day>(),
    [msg, say] = useState(""),
    [busy, lock] = useState(false);
  useEffect(() => {
    if (!date) return;
    const c = new AbortController();
    fetch("/api/availability?date=" + date, { signal: c.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(set)
      .catch(() => {
        if (!c.signal.aborted) say("Kalender nicht verfügbar.");
      });
    return () => c.abort();
  }, [date]);
  if (b.startTime <= berlinNow()) return null;
  const text =
    "Spielst du mit? TV Europabad Marbach · " +
    b.court?.name +
    " · " +
    b.startTime.slice(0, 10).split("-").reverse().join(".") +
    " um " +
    b.startTime.slice(11, 16) +
    " Uhr · " +
    b.durationMinutes +
    " Minuten";
  async function move(courtId: number, name: string, startTime: string) {
    if (
      busy ||
      !confirm(
        "Auf " +
          name +
          " am " +
          date.split("-").reverse().join(".") +
          " um " +
          startTime +
          " Uhr umbuchen? Das offene Spiel, seine Einladungen und Zusagen entfallen. Bitte informiere deine Mitspieler.",
      )
    )
      return;
    lock(true);
    try {
      const r = await fetch("/api/bookings/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: b.id,
          version: b.updatedAt,
          date,
          courtId,
          startTime,
        }),
      });
      if (!r.ok) {
        say((await r.json()).error);
        return;
      }
      await reload();
    } catch {
      say("Stand unklar. Bitte Buchungen neu laden.");
    } finally {
      lock(false);
    }
  }
  return (
    <div className="game-tools">
      <CourtWeather
        date={b.startTime.slice(0, 10)}
        time={b.startTime.slice(11, 16)}
      />
      <div className="club-row">
        <a href={"/api/club?calendar=" + b.id}>Kalender</a>
        <button
          type="button"
          onClick={async () => {
            try {
              if (navigator.share) await navigator.share({ text });
              else {
                await navigator.clipboard.writeText(text);
                say("Einladung kopiert.");
              }
            } catch {
              say(text);
            }
          }}
        >
          Einladung teilen
        </button>
        {b.canManageGame && (
          <a href={"/verein?bereich=Spielen&spiel=" + encodeURIComponent(b.id)}>
            Spiel öffnen oder einladen →
          </a>
        )}
        {b.canMove && (
          <button
            aria-expanded={!!date}
            onClick={() => setDate(date ? "" : b.startTime.slice(0, 10))}
          >
            Umbuchen
          </button>
        )}
      </div>
      {date && (
        <div className="club-panel">
          <strong
            draggable
            onDragStart={(e) => e.dataTransfer.setData("text/plain", b.id)}
          >
            ↕ {b.court?.name} · {b.startTime.slice(11, 16)} Uhr
          </strong>
          <label>
            Neuer Spieltag
            <input
              type="date"
              min={berlinNow().slice(0, 10)}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <small>
            Termin auf eine freie Uhrzeit ziehen oder Uhrzeit antippen.
          </small>
          {day?.date === date &&
            day.courts
              .filter((c) => (c as { sport?: string }).sport === b.court?.sport)
              .map((c) => {
                const step = day.settings.slotDurationMinutes,
                  n = b.durationMinutes / step,
                  unit = c.slotMinutes || step;
                const slots = c.slots.filter(
                  ({ time }, i) =>
                    date + "T" + time + ":00" > berlinNow() &&
                    !((i * step) % unit) &&
                    !(b.durationMinutes % unit) &&
                    Number.isInteger(n) &&
                    i + n <= c.slots.length &&
                    c.slots.slice(i, i + n).every((x) => x.status === "free"),
                );
                return (
                  <article key={c.id}>
                    {c.name}
                    <div className="club-row">
                      {!slots.length && "Keine freie Zeit"}
                      {slots.map(({ time }) => (
                        <button
                          key={time}
                          disabled={busy}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (e.dataTransfer.getData("text/plain") === b.id)
                              void move(c.id, c.name, time);
                          }}
                          onClick={() => move(c.id, c.name, time)}
                        >
                          {time}
                        </button>
                      ))}
                    </div>
                  </article>
                );
              })}
        </div>
      )}
      {msg && <small role="status">{msg}</small>}
    </div>
  );
}
