"use client";
import { useEffect, useState, useCallback } from "react";
import { levels, windows, type Profile, type GameAction } from "@/lib/games";
type Person = { id: string; name: string };
type Match = {
  id: string;
  stamp: string;
  start: string;
  end: string;
  court: string;
  host: string;
  level: number | null;
  free: number;
  size: number;
  open: boolean;
  own: boolean;
  joined: boolean;
  invited: boolean;
  players: string[];
  pending: string[];
  declined: string[];
};
type Data = {
  matches: Match[];
  year: number;
  profile: Profile | null;
  stats: { games: number; minutes: number; points: number; badges: string[] };
  partners: (Person & { level: number; common: number[] })[];
  ranking: { name: string; points: number }[];
};
function label(m: Match) {
  return (
    m.start.slice(0, 10).split("-").reverse().join(".") +
    " · " +
    m.start.slice(11, 16) +
    "–" +
    m.end.slice(11, 16) +
    " · " +
    m.court
  );
}
export function GameHub({
  people,
  id,
  reload,
}: {
  people: Person[];
  id: string;
  reload: () => Promise<void>;
}) {
  const [data, set] = useState<Data>(),
    [message, say] = useState(""),
    [busy, lock] = useState(false),
    [focus, select] = useState("");
  const load = useCallback(async (signal?: AbortSignal) => {
    const r = await fetch("/api/club/games", { signal, cache: "no-store" });
    if (!r.ok) throw Error();
    const d = await r.json();
    if (!signal?.aborted) set(d);
  }, []);
  useEffect(() => {
    const c = new AbortController();
    select(new URLSearchParams(location.search).get("spiel") || "");
    load(c.signal).catch(() => {
      if (!c.signal.aborted) say("Spiele konnten nicht geladen werden.");
    });
    return () => c.abort();
  }, [load]);
  async function run(body: object) {
    if (busy) return;
    lock(true);
    try {
      const r = await fetch("/api/club/games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const out = await r.json();
      say(r.ok ? "Gespeichert." : out.error);
      await Promise.all([load(), reload()]);
    } catch {
      say("Stand unklar. Bitte Liste aktualisieren.");
    } finally {
      lock(false);
    }
  }
  if (!data)
    return (
      <section className="club-panel">
        <p>{message || "Spiele werden geladen …"}</p>
        <button onClick={() => load().catch(() => say("Keine Verbindung."))}>
          Erneut versuchen
        </button>
      </section>
    );
  const { matches, partners, stats, year, profile: p, ranking } = data;
  const own = matches
    .filter((m) => m.own)
    .sort((a, b) => Number(b.id === focus) - Number(a.id === focus));
  const name = (pid: string) =>
    people.find((x) => x.id === pid)?.name ?? "Mitglied";
  const send = (m: Match, action: GameAction, target = "", size = m.size) =>
    run({ action, id: m.id, stamp: m.stamp, target, size });
  const button = (
    m: Match,
    action: GameAction,
    text: string,
    target = "",
    size = m.size,
  ) => (
    <button
      type="button"
      disabled={busy}
      onClick={() => send(m, action, target, size)}
    >
      {text}
    </button>
  );
  const games = matches
    .filter((m) => !m.own)
    .sort((a, b) => Number(b.invited) - Number(a.invited));
  return (
    <div className="game-hub">
      {message && (
        <div className="club-status" role="status">
          {message}
          <button onClick={() => say("")} aria-label="Meldung schließen">
            ×
          </button>
        </div>
      )}
      <section className="club-panel">
        <div className="club-row">
          <h2>Offene Spiele</h2>
          <button
            disabled={busy}
            onClick={() =>
              load()
                .then(() => say("Aktualisiert."))
                .catch(() => say("Keine Verbindung."))
            }
          >
            Aktualisieren
          </button>
        </div>
        {!games.length && (
          <p>
            Noch keine offenen Spiele oder Einladungen. Öffne eine eigene
            Buchung für Mitspieler.
          </p>
        )}
        {games.map((m) => (
          <article key={m.id}>
            <strong>
              {m.invited
                ? "Persönliche Einladung"
                : m.joined
                  ? "Du spielst mit"
                  : m.size === 2
                    ? "Einzel"
                    : "Doppel"}{" "}
              · {m.host}
            </strong>
            <p>{label(m)}</p>
            {m.level != null && <small>{levels[m.level]}</small>}
            <div className="club-row">
              {m.invited ? (
                <>
                  {button(m, "accept", "Zusagen")}
                  {button(m, "decline", "Absagen")}
                </>
              ) : m.joined ? (
                button(m, "leave", "Teilnahme absagen")
              ) : (
                <>
                  {m.free} frei {button(m, "join", "Mitspielen")}
                </>
              )}
            </div>
          </article>
        ))}
      </section>
      <section className="club-panel">
        <h2>Meine Spiele</h2>
        <a href="/buchen">Platz buchen →</a>
        <p>
          Öffnen zeigt deinen Namen und den Termin im Mitgliederbereich.
          Einladungen erscheinen dort direkt und reservieren einen Platz.
        </p>
        {own.map((m) => (
          <details key={m.id} open={m.id === focus || own.length === 1}>
            <summary>
              {label(m)} · {m.open ? "Offen" : "Privat"}
            </summary>
            <p>
              {m.size === 2 ? "Einzel" : "Doppel"} · {m.free} frei
            </p>
            <div className="club-row">
              {m.open ? (
                button(m, "close", "Spiel schließen")
              ) : (
                <>
                  {m.players.length + m.pending.length < 2 &&
                    button(m, "open", "Einzel öffnen", "", 2)}
                  {button(m, "open", "Doppel öffnen", "", 4)}
                </>
              )}
            </div>
            {m.players.length > 0 && (
              <p>Dabei · {m.players.map(name).join(", ")}</p>
            )}
            {m.pending.map((pid) => (
              <p key={pid}>
                Eingeladen · {name(pid)}{" "}
                {button(m, "retract", "Zurückziehen", pid)}
              </p>
            ))}
            {m.declined.length > 0 && (
              <p>Abgesagt · {m.declined.map(name).join(", ")}</p>
            )}
            {m.free > 0 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(
                    m,
                    "invite",
                    String(new FormData(e.currentTarget).get("target")),
                  );
                }}
              >
                <label>
                  Mitglied auswählen
                  <select required name="target" defaultValue="">
                    <option value="">Bitte wählen</option>
                    {people
                      .filter(
                        (x) =>
                          x.id !== id &&
                          ![...m.players, ...m.pending, ...m.declined].includes(
                            x.id,
                          ),
                      )
                      .sort(
                        (a, b) =>
                          Number(partners.some((x) => x.id === b.id)) -
                          Number(partners.some((x) => x.id === a.id)),
                      )
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {partners.some((y) => y.id === x.id) ? "★ " : ""}
                          {x.name}
                        </option>
                      ))}
                  </select>
                </label>
                <button disabled={busy}>In der App einladen</button>
              </form>
            )}
          </details>
        ))}
      </section>
      <section className="club-panel">
        <h2>Mein Spielprofil</h2>
        <form
          key={JSON.stringify(p)}
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            void run({
              action: "profile",
              level: Number(fd.get("level")),
              times: fd.getAll("times").map(Number),
              visible: fd.has("visible"),
              ranked: fd.has("ranked"),
              goal: Number(fd.get("goal")),
            });
          }}
        >
          <label>
            Spielstärke
            <select name="level" defaultValue={p?.level ?? 1}>
              {levels.map((x, i) => (
                <option value={i} key={x}>
                  {x}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend>Bevorzugte Zeiten · mindestens eine</legend>
            {windows.map((w, i) => (
              <label key={w}>
                <input
                  type="checkbox"
                  name="times"
                  value={i}
                  defaultChecked={p?.times.includes(i)}
                />
                {w}
              </label>
            ))}
          </fieldset>
          <label>
            Saisonziel {year} in Terminen
            <input
              name="goal"
              type="number"
              min={0}
              max={1000}
              defaultValue={p?.goal || ""}
              placeholder="z. B. 25"
            />
          </label>
          <label>
            <input name="visible" type="checkbox" defaultChecked={p?.visible} />
            Anderen Mitgliedern meine Spielstärke und gemeinsame Wunschzeiten
            anzeigen
          </label>
          <label>
            <input name="ranked" type="checkbox" defaultChecked={p?.ranked} />
            Mit Namen und Punkten an der Aktivitätsrangliste teilnehmen
          </label>
          <button disabled={busy}>Profil speichern</button>
        </form>
        {p && (
          <button
            disabled={busy}
            onClick={() =>
              confirm("Spielprofil und Saisonziel löschen?") &&
              run({ action: "delete" })
            }
          >
            Spielprofil löschen
          </button>
        )}
      </section>
      <section className="club-panel">
        <h2>Passende Spielpartner</h2>
        <p>
          {!p
            ? "Speichere dein Spielprofil für persönliche Vorschläge."
            : !partners.length
              ? "Noch keine passenden freigegebenen Profile."
              : "Ähnliche Spielstärke und gemeinsame Wunschzeiten. Empfehlungen stehen bei Einladungen oben."}
        </p>
        {partners.map((x) => (
          <article key={x.id}>
            <strong>
              {x.name} · {levels[x.level]}
            </strong>
            <p>{x.common.map((i) => windows[i]).join(", ")}</p>
          </article>
        ))}
      </section>
      <section className="club-panel">
        <h2>Meine Saison {year}</h2>
        <strong>
          {stats.games} Termine ·{" "}
          {(stats.minutes / 60).toLocaleString("de-DE", {
            maximumFractionDigits: 1,
          })}{" "}
          Std.
        </strong>
        <p>
          Abgelaufene, bestätigte Mitgliederbuchungen inklusive Mitspielen, ohne
          gemeldete Fehltermine.
        </p>
        {!!p?.goal && (
          <>
            <progress value={Math.min(stats.games, p.goal)} max={p.goal} />
            <p>
              {stats.games >= p.goal
                ? "Ziel erreicht!"
                : stats.games + " von " + p.goal + " Terminen"}
            </p>
          </>
        )}
        <strong>{stats.points} Aktivitätspunkte</strong>
        <div className="club-row">
          {stats.badges.map((b) => (
            <span className="game-award" key={b}>
              ★ {b}
            </span>
          ))}
        </div>
        <small>
          10 Punkte pro Tag mit eigenem bestätigtem Check-in nach Spielende.
          Abzeichen nach 1, 5, 15 und 30 Tagen.
        </small>
      </section>
      <section className="club-panel">
        <h2>Aktivitätsrangliste {year}</h2>
        {!ranking.length && <p>Noch keine freigegebenen Punkte.</p>}
        {ranking.map((x, i) => (
          <article key={i}>
            {ranking.findIndex((y) => y.points === x.points) + 1}. {x.name} ·{" "}
            {x.points} Punkte
          </article>
        ))}
      </section>
    </div>
  );
}
