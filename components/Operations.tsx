"use client";
import { useEffect, useState, type ReactNode } from "react";
import { berlinNow } from "@/lib/day-view";
type Item = {
  id: string;
  kind: string;
  key: string;
  yes: number;
  no: number;
  mine?: string;
  value: {
    title: string;
    note?: string;
    date?: string;
    cents?: number;
    closed?: boolean;
    rounds?: string[][][];
    scores?: Record<string, string>;
    winner?: string;
  };
};
type Data = {
  registry: { name: string; missing: string }[];
  open: number;
  people: {
    name: string;
    number: string;
    hours: number;
    extra: number;
    base: number | null;
    due: number | null;
    paid: number;
  }[];
  rates: Record<string, number>;
  feed: Item[];
  stats: {
    count: number;
    minutes: number;
    missed: number;
    lk?: string;
    remaining: number;
  };
  audit: { unprotected: number; retention: number } | null;
  reports: {
    month: string;
    confirmed: number;
    cancelled: number;
    hours: number;
    missed: number;
    peak: string;
  }[];
  tasks: { kind: string; _count: number }[];
  notice: { days: number; note: string } | null;
  teams: { id: string; name: string; season: string }[];
  tournaments: { id: string; title: string }[];
  padel: {
    id: number;
    name: string;
    peakFrom: number;
    peakTo: number;
    peakRate: number;
    racketStock: number;
  }[];
};
const tariffs = {
  FULL_MEMBER: "Vollmitglied",
  FAMILY_MEMBER: "Familienmitglied",
  PASSIVE_MEMBER: "Passiv",
  YOUTH_MEMBER: "Jugend",
  SEASON_CARD: "Saisonkarte",
  work: "Ersatz je fehlender Stunde",
};
const euro = (c: number) =>
  (c / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const cents = (v: FormDataEntryValue | null) => Math.round(Number(v) * 100);
export function Operations({
  permissions,
  member,
  entries,
  matches,
}: {
  permissions: string[];
  member: boolean;
  entries: {
    kind: string;
    user: { name: string; id: string };
    ref: string;
    state: string;
  }[];
  matches: { id: string; homeTeam: string; awayTeam: string }[];
}) {
  const [month, select] = useState(berlinNow().slice(0, 7)),
    [data, set] = useState<Data>(),
    [version, reload] = useState(0),
    [message, show] = useState(""),
    [busy, lock] = useState(false);
  const year = Number(month.slice(0, 4));
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/operations?year=" + year + "&month=" + month, {
      cache: "no-store",
      signal: ctrl.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const v = await r.json();
        if (!ctrl.signal.aborted) set(v);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) show("Daten konnten nicht geladen werden.");
      });
    return () => ctrl.abort();
  }, [year, month, version]);
  const live = data?.feed.some((x) => x.kind === "bracket" && !x.value.winner);
  useEffect(() => {
    if (!live) return;
    const ctrl = new AbortController();
    const timer = setInterval(async () => {
      if (document.hidden || busy) return;
      try {
        const r = await fetch("/api/operations?scores=1", {
          signal: ctrl.signal,
          cache: "no-store",
        });
        if (!r.ok) throw Error();
        const scores: Item[] = await r.json();
        set((old) =>
          old
            ? {
                ...old,
                feed: old.feed.map((x) => ({
                  ...x,
                  value: scores.find((v) => v.id === x.id)?.value ?? x.value,
                })),
              }
            : old,
        );
      } catch {
        if (!ctrl.signal.aborted)
          show("Spielstände konnten nicht aktualisiert werden.");
      }
    }, 30000);
    return () => {
      clearInterval(timer);
      ctrl.abort();
    };
  }, [live, busy]);
  if (!data) return <p role="status">{message || "Lade Vereinsdaten …"}</p>;
  const d = data,
    can = (p: string) => permissions.includes(p),
    manage = can("members.write"),
    finance = can("members.finance"),
    sports = can("members.sports"),
    courts = can("courts.manage");
  async function send(
    action: string,
    body: Record<string, unknown>,
    question?: string,
  ) {
    if (busy || (question && !confirm(question))) return;
    lock(true);
    show("");
    try {
      const r = await fetch("/api/operations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...body, year, confirmed: !!question }),
      });
      const result = await r.json();
      show(result.error || result.message);
      if (r.ok) {
        reload((v) => v + 1);
        return true;
      }
    } catch {
      show(
        "Verbindung unterbrochen. Bitte vor erneutem Speichern den Stand prüfen.",
      );
    } finally {
      lock(false);
    }
  }
  const input = (
    name: string,
    label: string,
    type = "text",
    value?: string | number,
    min = 0,
    max = 1000000,
    required = true,
  ) => (
    <label>
      {label}
      <input
        required={required}
        type={type}
        name={name}
        defaultValue={value}
        min={type === "number" ? min : undefined}
        max={type === "number" ? max : undefined}
        step={
          type === "number"
            ? name === "amount" || name.startsWith("rate")
              ? "0.01"
              : 1
            : undefined
        }
        maxLength={150}
      />
    </label>
  );
  const note = (
    <label>
      Details
      <textarea name="note" maxLength={2500} />
    </label>
  );
  function form(
    action: string,
    label: string,
    children: ReactNode,
    values: (fd: FormData) => Record<string, unknown> = (fd) =>
      Object.fromEntries(fd),
    question?: string,
  ) {
    return (
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const el = e.currentTarget,
            fd = new FormData(el);
          const token = el.dataset.token ?? crypto.randomUUID();
          el.dataset.token = token;
          if (await send(action, { ...values(fd), token }, question)) {
            delete el.dataset.token;
            el.reset();
          }
        }}
      >
        {children}
        <button disabled={busy}>{label}</button>
      </form>
    );
  }
  const list = (kind: string) => d.feed.filter((x) => x.kind === kind);
  const card = (title: string, body: ReactNode) => (
    <section className="club-panel">
      <h2>{title}</h2>
      {body}
    </section>
  );
  const missing = d.registry.filter((u) => u.missing);
  const cash = list("cash"),
    income = cash.reduce((n, x) => n + Math.max(0, x.value.cents ?? 0), 0),
    cost = cash.reduce((n, x) => n - Math.min(0, x.value.cents ?? 0), 0);
  const paid = d.people.reduce((a, b) => a + b.paid, 0),
    open = d.people.reduce((a, b) => a + Math.max(0, (b.due ?? 0) - b.paid), 0);
  const due = d.people.filter((p) => p.due === null && p.base);
  const messages = d.feed.filter(
    (i) =>
      ["poll", "post", "task", "lineup"].includes(i.kind) && !i.value.closed,
  );
  return (
    <>
      <section className="club-panel ops-top">
        <div>
          <h2>Vereinszentrale</h2>
          <p>
            {d.stats.count} bestätigte Buchungen · {d.stats.minutes / 60} Std. ·{" "}
            {d.stats.missed} Fehltermine {d.stats.lk && " · LK " + d.stats.lk}
          </p>
          {member && (
            <p>Noch {d.stats.remaining} Arbeitsstunden im aktuellen Konto</p>
          )}
          {d.notice && (
            <p>
              Kündigungsfrist laut Verein · {d.notice.days} Tage.{" "}
              {d.notice.note}
            </p>
          )}
        </div>
        <label>
          Berichtsmonat
          <input
            type="month"
            min="2000-01"
            max={Number(berlinNow().slice(0, 4)) + 1 + "-12"}
            value={month}
            onChange={(e) => {
              if (/^20\d\d-\d\d$/.test(e.target.value)) {
                select(e.target.value);
                set(undefined);
                show("");
              }
            }}
          />
        </label>
      </section>
      {message && (
        <p className="club-status ops-message" role="status">
          {message}
        </p>
      )}
      {manage &&
        card(
          "Mitglieder & HTV",
          <>
            <p>
              {d.registry.length} aktive bestätigte Mitglieder ·{" "}
              {missing.length} unvollständig · {d.open} offene Zuordnungen
            </p>
            <a href="/api/operations?htv=1">
              HTV-Prüfliste als CSV herunterladen ↓
            </a>
            <small>
              Aktueller Bestand zur Prüfung. Offene Zuordnungen und ausstehende
              Freigaben sind separat zu prüfen.
            </small>
            <details>
              <summary>Fehlende Angaben</summary>
              {missing.map((u, i) => (
                <p key={i}>
                  {u.name} · {u.missing}
                </p>
              ))}
              <a href="/admin">Stammdaten bearbeiten →</a>
            </details>
            <details>
              <summary>Kündigungsfrist hinterlegen</summary>
              {form(
                "notice",
                "Frist speichern",
                <>
                  {input("amount", "Tage", "number", d.notice?.days, 0, 730)}
                  <label>
                    Stichtag und Vereinshinweise
                    <textarea name="note" defaultValue={d.notice?.note} />
                  </label>
                </>,
                (fd) => Object.fromEntries(fd),
              )}
            </details>
          </>,
        )}
      {finance &&
        card(
          "Beiträge " + year,
          <>
            <p>
              {euro(paid)} erfasst · {euro(open)} offen
            </p>
            <details>
              <summary>Beitragsordnung in Euro</summary>
              <p>
                Individuelle Jahresbeiträge haben Vorrang. Leere Tarife werden
                übersprungen.
              </p>
              {form(
                "rates",
                "Tarife speichern",
                Object.entries(tariffs).map(([k, label]) => (
                  <div key={k}>
                    {input(
                      "rate" + k,
                      label,
                      "number",
                      d.rates[k] === undefined ? "" : d.rates[k] / 100,
                      0,
                      100000,
                      false,
                    )}
                  </div>
                )),
                (fd) => ({
                  rates: Object.fromEntries(
                    Object.keys(tariffs)
                      .filter((k) => fd.get("rate" + k) !== "")
                      .map((k) => [k, cents(fd.get("rate" + k))]),
                  ),
                }),
              )}
            </details>
            <details>
              <summary>
                Beitragskonten vorbereiten · {due.length} Vorschläge
              </summary>
              {due.map((p) => (
                <p key={p.number || p.name}>
                  {p.name} · {euro(p.base!)}
                </p>
              ))}
              <p>
                Ohne Tarif oder Einzelbetrag ·{" "}
                {d.people.filter((p) => p.base === null).length}. Laufzeiten
                werden beim Anlegen geprüft. Keine Ersatzgebühr oder Abbuchung.
              </p>
              {form(
                "annual",
                "Fehlende Konten anlegen",
                input("date", "Fälligkeit im Beitragsjahr", "date"),
                (fd) => ({ date: fd.get("date"), rates: d.rates }),
                "Fehlende Jahresbeiträge für " +
                  year +
                  " anlegen? Bestehende Konten bleiben unverändert.",
              )}
            </details>
            <details>
              <summary>Offene Beiträge</summary>
              {d.people
                .filter((p) => (p.due ?? 0) > p.paid)
                .map((p) => (
                  <p key={p.number || p.name}>
                    {p.name} · {euro(p.due! - p.paid)}
                  </p>
                ))}
              <a href="/admin">Zahlungseingänge erfassen →</a>
            </details>
          </>,
        )}
      {finance &&
        card(
          "Kassenübersicht " + year,
          <>
            <p>
              Weitere Einnahmen {euro(income)} · Ausgaben {euro(cost)} · Saldo
              inkl. erfasster Beiträge {euro(paid + income - cost)}
            </p>
            <small>
              Interne Übersicht nach Beitragsjahr. Beiträge nicht doppelt
              erfassen. Gastzahlungen sind separat in der Statistik.
            </small>
            <details>
              <summary>Eintrag ergänzen</summary>
              {form(
                "cash",
                "Eintragen",
                <label>
                  Art
                  <select name="choice">
                    <option value="YES">Einnahme</option>
                    <option value="NO">Ausgabe</option>
                  </select>
                  {input("title", "Verwendungszweck")}
                  {input("date", "Datum", "date")}
                  {input("amount", "Euro", "number", undefined, 0.01)}
                </label>,
                (fd) => ({
                  ...Object.fromEntries(fd),
                  amount: cents(fd.get("amount")),
                }),
                "Kasseneintrag speichern?",
              )}
            </details>
            {cash.map((x) => (
              <p key={x.id}>
                {x.value.date} · {x.value.title} · {euro(x.value.cents!)}
              </p>
            ))}
            <button onClick={() => window.print()}>Übersicht drucken</button>
          </>,
        )}
      {d.audit &&
        card(
          "Kontoschutz & Datenschutz",
          <>
            <p>
              {d.audit.unprotected} aktive Verwaltungskonten ohne Passkey. Beim
              nächsten Login ist die Einrichtung erforderlich.
            </p>
            <p>
              Gastdaten werden nach {d.audit.retention} Tagen anonymisiert.
              IP-Adressen im Änderungsprotokoll werden nach 90 Tagen entfernt.
            </p>
            <a href="/admin">Einstellungen und Protokoll →</a>
          </>,
        )}
      {card(
        "Pinnwand & Abstimmungen",
        <>
          {manage && (
            <>
              <details>
                <summary>Mitteilung</summary>
                {form(
                  "post",
                  "Intern veröffentlichen",
                  <>
                    {input("title", "Betreff")}
                    {note}
                  </>,
                )}
              </details>
              <details>
                <summary>Umfrage</summary>
                {form(
                  "poll",
                  "Abstimmung starten",
                  <>
                    {input("title", "Ja/Nein-Frage")}
                    {note}
                  </>,
                )}
              </details>
              <details>
                <summary>Newsletter per E-Mail</summary>
                {form(
                  "mail",
                  "Versand prüfen",
                  <>
                    <label>
                      Empfänger
                      <select name="ref">
                        <option value="">
                          Aktive Mitglieder mit E-Mail-Adresse
                        </option>
                        {d.teams.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} · {t.season}
                          </option>
                        ))}
                      </select>
                    </label>
                    {input("title", "Betreff")}
                    {note}
                  </>,
                  (fd) => Object.fromEntries(fd),
                  "Diese Nachricht einzeln an die gewählte Gruppe senden?",
                )}
              </details>
            </>
          )}
          {!messages.length && <p>Keine offenen Mitteilungen.</p>}
          {messages.map((x) => (
            <article key={x.id}>
              <strong>
                {x.kind === "task"
                  ? "Platzpflege · "
                  : x.kind === "lineup"
                    ? "Aufstellung · "
                    : ""}
                {x.value.title}
              </strong>
              <p>{x.value.note}</p>
              {x.kind === "poll" && (
                <small>
                  Ja {x.yes} · Nein {x.no} · Stimmabgabe wird dem Profil
                  zugeordnet.
                </small>
              )}
              {x.kind === "post" && <small>{x.yes} Lesebestätigungen</small>}
              <div className="club-row">
                {member &&
                  ["poll", "post"].includes(x.kind) &&
                  (x.kind === "poll" ? ["YES", "NO"] : ["YES"]).map((c) => (
                    <button
                      disabled={busy}
                      type="button"
                      key={c}
                      aria-pressed={x.mine === c}
                      onClick={() => send("vote", { ref: x.id, choice: c })}
                    >
                      {x.kind === "post"
                        ? "Gelesen"
                        : c === "YES"
                          ? "Ja"
                          : "Nein"}
                    </button>
                  ))}
                {(x.kind === "task"
                  ? courts
                  : manage && x.kind !== "lineup") && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      send("close", { ref: x.id }, "Eintrag schließen?")
                    }
                  >
                    Abschließen
                  </button>
                )}
              </div>
            </article>
          ))}
        </>,
      )}
      {(manage || finance || courts) &&
        card(
          "Platzpflege & Arbeitsstunden",
          <>
            {courts &&
              form(
                "task",
                "Aufgabe anlegen",
                <>
                  {input("title", "Aufgabe für den Platzwart")}
                  {note}
                </>,
              )}
            {(manage || finance) && (
              <details>
                <summary>Reststunden und mögliche Ersatzgebühren</summary>
                <p>
                  Rechenvorschlag auf Basis der gepflegten Stundenkonten. Keine
                  automatische Belastung.
                </p>
                {d.people
                  .filter((u) => u.hours)
                  .map((u, i) => (
                    <p key={i}>
                      {u.name} · {u.hours} Std. · {euro(u.extra)}
                    </p>
                  ))}
              </details>
            )}
          </>,
        )}
      {card(
        "Turniere & Mannschaften",
        <>
          {sports && (
            <>
              <details>
                <summary>Auslosen</summary>
                {form(
                  "draw",
                  "Zufällig auslosen",
                  <label>
                    Wettbewerb
                    <select required name="ref" defaultValue="">
                      <option value="" disabled>
                        Turnier wählen
                      </option>
                      {d.tournaments.map((t) => (
                        <option value={t.id} key={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </select>
                  </label>,
                  (fd) => Object.fromEntries(fd),
                  "Alle bisherigen Zusagen für das K.-o.-Feld übernehmen?",
                )}
              </details>
              {matches.map((m) => (
                <details key={m.id}>
                  <summary>
                    {m.homeTeam} – {m.awayTeam}
                  </summary>
                  {form(
                    "lineup",
                    "Aufstellung veröffentlichen",
                    entries
                      .filter(
                        (e) =>
                          e.kind === "Spieltag" &&
                          e.state === "YES" &&
                          e.ref === m.id,
                      )
                      .map((e) => (
                        <label key={e.user.id}>
                          <input type="checkbox" name="ids" value={e.user.id} />
                          {e.user.name}
                        </label>
                      )),
                    (fd) => ({ ref: m.id, ids: fd.getAll("ids") }),
                  )}
                </details>
              ))}
            </>
          )}
          {live && (
            <small>
              Spielstände der Turnierleitung · Aktualisierung alle 30 Sekunden
            </small>
          )}
          {!list("bracket").length && <p>Noch keine Auslosung.</p>}
          {list("bracket").map((x) => (
            <article key={x.id}>
              <strong>{x.value.title}</strong>
              {x.value.rounds?.map((round, i) => (
                <details key={i} open={i === x.value.rounds!.length - 1}>
                  <summary>Runde {i + 1}</summary>
                  {round.map((g, j) => (
                    <div key={j}>
                      <p>
                        {g.join(" – ")} {g.length === 1 ? " · Freilos" : ""}{" "}
                        <strong>{x.value.scores?.[i + 1 + "/" + j]}</strong>
                      </p>
                      {sports &&
                        g.length === 2 &&
                        !x.value.winner &&
                        i === x.value.rounds!.length - 1 &&
                        form(
                          "score",
                          "Aktualisieren",
                          <label>
                            Spielstand
                            <input
                              name="note"
                              required
                              placeholder="6:3 2:1"
                              maxLength={29}
                            />
                          </label>,
                          (fd) => ({
                            ref: x.id,
                            amount: i + 1,
                            title: String(j),
                            note: fd.get("note"),
                          }),
                        )}
                    </div>
                  ))}
                </details>
              ))}
              {x.value.winner ? (
                <p>Gewonnen · {x.value.winner}</p>
              ) : (
                sports &&
                form(
                  "advance",
                  "Runde abschließen",
                  x.value.rounds!.at(-1)!.map((g, j) => (
                    <label key={j}>
                      Sieger Partie {j + 1}
                      <select
                        name="ids"
                        required
                        defaultValue={g.length === 1 ? g[0] : ""}
                      >
                        <option value="" disabled>
                          Auswählen
                        </option>
                        {g.map((u) => (
                          <option key={u}>{u}</option>
                        ))}
                      </select>
                    </label>
                  )),
                  (fd) => ({
                    ref: x.id,
                    amount: x.value.rounds!.length,
                    ids: fd.getAll("ids"),
                  }),
                  "Sieger für die nächste Runde übernehmen?",
                )
              )}
            </article>
          ))}
        </>,
      )}
      {d.reports.length > 0 &&
        card(
          "Monatsbericht & Vorstand",
          <>
            {d.tasks.map((t) => (
              <p key={t.kind}>
                {t.kind} · {t._count} offen
              </p>
            ))}
            {d.reports.map((r) => (
              <article key={r.month}>
                <strong>{r.month}</strong>
                <p>
                  {r.confirmed} bestätigt · {r.hours} Std. · {r.cancelled}{" "}
                  storniert · {r.missed} Fehltermine
                </p>
                <small>Häufigste Startzeiten · {r.peak || "–"}</small>
              </article>
            ))}
          </>,
        )}
      {courts &&
        card(
          "Padel",
          <>
            {!d.padel.length && (
              <p>Lege unter Verwaltung zuerst einen Padelplatz an.</p>
            )}
            {d.padel.map((p) => (
              <details key={p.id}>
                <summary>{p.name}</summary>
                {form(
                  "padel",
                  "Tarif speichern",
                  <>
                    {input(
                      "from",
                      "Hauptzeit ab Stunde",
                      "number",
                      p.peakFrom ?? 17,
                      0,
                      23,
                    )}
                    {input("to", "Bis Stunde", "number", p.peakTo ?? 21, 1, 24)}
                    {input(
                      "amount",
                      "Euro pro Stunde für Gäste (0 für Standardtarif)",
                      "number",
                      (p.peakRate ?? 0) / 100,
                    )}
                    {input(
                      "stock",
                      "Leihschläger auf diesem Platz",
                      "number",
                      p.racketStock ?? 0,
                      0,
                      200,
                    )}
                  </>,
                  (fd) => ({
                    ...Object.fromEntries(fd),
                    ref: String(p.id),
                    amount: cents(fd.get("amount")),
                  }),
                )}
              </details>
            ))}
          </>,
        )}
    </>
  );
}
