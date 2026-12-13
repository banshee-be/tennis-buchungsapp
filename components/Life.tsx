"use client";
import Image from "next/image";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
type Person = {
  id: string;
  name: string;
  number: string | null;
  login: boolean;
  child: boolean;
  year: number | null;
};
type Row = {
  id: string;
  kind: string;
  title: string;
  starts: string | null;
  minutes: number;
  ref: string;
  note: string;
  userId: string;
};
type Data = {
  rows: Row[];
  people: Person[];
  staff: boolean;
  children: {
    id: string;
    name: string;
    phoneNumber: string | null;
    street: string | null;
    city: string | null;
    postalCode: string | null;
  }[];
};
function when(r: Row) {
  return r.starts
    ? new Date(r.starts).toLocaleString("de-DE", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "UTC",
      })
    : "";
}
function norm(s: string) {
  return s
    .toLowerCase()
    .replaceAll("ä", "ae")
    .replaceAll("ö", "oe")
    .replaceAll("ü", "ue")
    .replaceAll("ß", "ss")
    .replace(/[^a-z0-9]/g, "");
}
export function Life({
  id,
  member,
  permissions,
}: {
  id: string;
  member: boolean;
  permissions: string[];
}) {
  const [data, set] = useState<Data>(),
    [msg, say] = useState(""),
    [busy, lock] = useState(false),
    [query, search] = useState(""),
    [undo, save] = useState("");
  const manage = permissions.includes("members.write"),
    sports = permissions.includes("members.sports");
  async function load() {
    const res = await fetch("/api/life", { cache: "no-store" });
    if (!res.ok) throw Error();
    set(await res.json());
  }
  useEffect(() => {
    load().catch(() => say("Vereinsdaten nicht verfügbar."));
  }, []);
  async function run(action: string, ref: string, form?: HTMLFormElement) {
    if (busy) return;
    if (
      ["Storno", "Arbeitsstunden", "Rückgängig", "Teilnahme"].includes(
        action,
      ) &&
      !confirm(
        action === "Storno"
          ? "Eintrag inklusive zugehöriger Listen entfernen?"
          : "Änderung für die Auswahl speichern?",
      )
    )
      return;
    lock(true);
    say("");
    try {
      const fd = new FormData(form),
        file = fd.get("file");
      if (file instanceof File) {
        if (file.size > 2000000)
          throw Error("Bitte ein JPEG bis 2 MB auswählen.");
        const value = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.onerror = () => reject(Error());
          reader.readAsDataURL(file);
        });
        fd.set("file", value);
      }
      const res = await fetch("/api/life", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          ref,
          ...Object.fromEntries(fd),
          ids: fd.getAll("ids"),
        }),
      });
      const out = await res.json();
      if (!res.ok) {
        say(out.error);
        return;
      }
      if (out.undo || action === "Rückgängig") save(out.undo || "");
      form?.reset();
      say("Gespeichert.");
      await load();
    } catch (e) {
      say(
        e instanceof Error && e.message.startsWith("Bitte")
          ? e.message
          : "Bitte Verbindung und aktuellen Stand prüfen.",
      );
    } finally {
      lock(false);
    }
  }
  if (!data) return <p>{msg || "Vereinsleben wird geladen …"}</p>;
  const { people, staff } = data;
  const rows = (kind: string) => data.rows.filter((r) => r.kind === kind);
  const name = (pid: string) =>
    people.find((p) => p.id === pid)?.name || "Mitglied";
  const options = (ps: Person[]) =>
    ps.map((p) => (
      <option key={p.id} value={p.id}>
        {p.name} · {p.number}
      </option>
    ));
  const form = (
    action: string,
    label: string,
    content: ReactNode,
    ref = "",
  ) => (
    <form
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        void run(action, ref, e.currentTarget);
      }}
    >
      {content}
      <button disabled={busy}>{label}</button>
    </form>
  );
  const title = (
      <label>
        Bezeichnung
        <input name="title" required maxLength={100} />
      </label>
    ),
    date = (
      <label>
        Datum und Uhrzeit
        <input type="datetime-local" name="date" required />
      </label>
    );
  const remove = (r: Row) => (
    <button disabled={busy} onClick={() => run("Storno", r.id)}>
      Entfernen
    </button>
  );
  const filtered = people.filter((p) =>
    norm(p.name + " " + p.number).includes(norm(query)),
  );
  const checks = (ps: Person[]) => (
    <div className="life-list">
      {ps.map((p) => (
        <label key={p.id}>
          <input type="checkbox" name="ids" value={p.id} />
          {p.name} · {p.number}
        </label>
      ))}
    </div>
  );
  return (
    <>
      {msg && (
        <p role="status" className="club-status life-feedback">
          {msg}
        </p>
      )}
      {manage && (
        <section className="club-panel">
          <h2>Mitglieder und Arbeitsstunden</h2>
          <label>
            Suche nach Name oder Nummer
            <input
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <details open={!!query}>
            <summary>{filtered.length} aktive Mitglieder</summary>
            {form(
              "Arbeitsstunden",
              "Sollstunden für Auswahl setzen",
              <>
                {checks(filtered)}
                <label>
                  Neues Stundensoll
                  <input
                    name="minutes"
                    type="number"
                    min="0"
                    max="100"
                    required
                  />
                </label>
              </>,
            )}
          </details>
          {undo && (
            <button onClick={() => run("Rückgängig", undo)}>
              Letzte Sammeländerung rückgängig (15 Min.)
            </button>
          )}
          <details>
            <summary>Mögliche Dubletten prüfen</summary>
            {people.flatMap((p, i) =>
              people
                .slice(i + 1)
                .filter(
                  (q) =>
                    norm(p.name) === norm(q.name) ||
                    (p.year &&
                      p.year === q.year &&
                      norm(p.name).slice(-5) === norm(q.name).slice(-5) &&
                      norm(p.name)[0] === norm(q.name)[0]),
                )
                .map((q) => (
                  <p key={p.id + q.id}>
                    {p.name} · {p.number} / {q.name} · {q.number}
                  </p>
                )),
            )}
            <small>
              Vergleich nach Namen und Jahrgang. Keine automatische
              Zusammenführung.
            </small>
          </details>
          <details>
            <summary>Kontaktpflege für Kinder freigeben</summary>
            {form(
              "Sorgeberechtigung",
              "Freigeben",
              <>
                <label>
                  Erwachsenes Mitglied
                  <select name="ids" required>
                    <option value="">Auswählen</option>
                    {options(people.filter((p) => p.login))}
                  </select>
                </label>
                <label>
                  Jugendmitglied ohne Login
                  <select name="ref" required>
                    <option value="">Auswählen</option>
                    {options(people.filter((p) => p.child))}
                  </select>
                </label>
                <label>
                  <input type="checkbox" required name="consent" />{" "}
                  Sorgeberechtigung geprüft
                </label>
              </>,
            )}
            {rows("Sorgeberechtigung").map((r) => (
              <p key={r.id}>
                {name(r.userId)} → {name(r.ref)} {remove(r)}
              </p>
            ))}
          </details>
        </section>
      )}
      {member &&
        data.children.map((p) => (
          <section className="club-panel" key={p.id}>
            <h2>Kontakt · {p.name}</h2>
            {form(
              "Kontakt",
              "Speichern",
              <>
                {(["phoneNumber", "street", "postalCode", "city"] as const).map(
                  (k, i) => (
                    <label key={k}>
                      {["Telefon", "Straße", "PLZ", "Ort"][i]}
                      <input name={k} defaultValue={p[k] || ""} />
                    </label>
                  ),
                )}
              </>,
              p.id,
            )}
          </section>
        ))}
      <section className="club-panel">
        <h2>Clubhaus</h2>
        <p>
          Belegung für Vereinsmitglieder sichtbar. Bitte keine privaten Details
          eintragen.
        </p>
        {form(
          "Clubhaus",
          "Clubhaus reservieren",
          <>
            {title}
            {date}
            <label>
              Dauer in Minuten
              <input
                type="number"
                name="minutes"
                defaultValue="120"
                min="15"
                max="720"
                required
              />
            </label>
          </>,
        )}
        {rows("Clubhaus")
          .sort((a, b) => a.starts!.localeCompare(b.starts!))
          .map((r) => (
            <article key={r.id}>
              <strong>{r.title}</strong>
              <p>
                {when(r)} · {r.minutes} Min.
              </p>
              {(staff || r.userId === id) && remove(r)}
            </article>
          ))}
      </section>
      <section className="club-panel">
        <h2>Helferliste</h2>
        {staff && (
          <details>
            <summary>Dienst anlegen</summary>
            {form(
              "Helferdienst",
              "Veröffentlichen",
              <>
                {title}
                {date}
              </>,
            )}
          </details>
        )}
        {rows("Helferdienst").map((r) => {
          const helpers = rows("Hilfe").filter(
              (h) => h.ref === r.id + "/shift",
            ),
            mine = helpers.find((h) => h.userId === id);
          return (
            <article key={r.id}>
              <strong>{r.title}</strong>
              <p>{when(r)}</p>
              {staff && (
                <p>
                  {helpers.map((h) => name(h.userId)).join(", ") ||
                    "Noch keine Zusagen"}
                </p>
              )}
              <div className="club-row">
                {member && (
                  <button
                    onClick={() =>
                      run(mine ? "Storno" : "Hilfe", mine?.id || r.id)
                    }
                  >
                    {mine ? "Zusage zurückziehen" : "Mithelfen"}
                  </button>
                )}
                {staff && remove(r)}
              </div>
            </article>
          );
        })}
      </section>
      {sports && (
        <section className="club-panel">
          <h2>Training</h2>
          <details>
            <summary>Gruppe erstellen</summary>
            {form(
              "Gruppe",
              "Gruppe anlegen",
              <>
                {title}
                {checks(people)}
              </>,
            )}
          </details>
          {rows("Gruppe").map((g) => (
            <details key={g.id}>
              <summary>{g.title}</summary>
              {form(
                "Teilnahme",
                "Anwesenheit speichern",
                <>
                  {date}
                  <small>
                    Für dieselbe Uhrzeit wird die bisherige Liste ersetzt.
                  </small>
                  {checks(
                    people.filter((p) => g.note.split(",").includes(p.id)),
                  )}
                </>,
                g.id,
              )}
              {rows("Teilnahme")
                .filter((t) => t.ref.startsWith(g.id + "/"))
                .map((t) => (
                  <p key={t.id}>
                    {when(t)} ·{" "}
                    {t.note
                      ? t.note.split(",").map(name).join(", ")
                      : "Keine Teilnahme"}
                  </p>
                ))}
              {remove(g)}
            </details>
          ))}
        </section>
      )}
      {(member || manage) && (
        <section className="club-panel">
          <h2>Vereinsgalerie</h2>
          {manage && (
            <details>
              <summary>Foto hinzufügen</summary>
              {form(
                "Foto",
                "Für Mitglieder veröffentlichen",
                <>
                  {title}
                  <label>
                    JPEG bis 2 MB
                    <input
                      type="file"
                      accept="image/jpeg"
                      name="file"
                      required
                    />
                  </label>
                  <label>
                    <input type="checkbox" name="consent" required /> Bildrechte
                    und Einwilligungen geprüft
                  </label>
                </>,
              )}
            </details>
          )}
          {rows("Foto").map((r) => (
            <article key={r.id}>
              <Image
                alt={r.title}
                unoptimized
                src={"/api/life?image=" + r.id}
                width={600}
                height={400}
                style={{ width: "100%", height: "auto", borderRadius: 12 }}
              />
              {r.title} {manage && remove(r)}
            </article>
          ))}
        </section>
      )}
      <section className="club-panel">
        <h2>Unsere Sponsoren</h2>
        {manage && (
          <details>
            <summary>Partner ergänzen</summary>
            {form(
              "Sponsor",
              "Speichern",
              <>
                {title}
                <label>
                  Webseite
                  <input
                    name="note"
                    type="url"
                    required
                    placeholder="https://…"
                  />
                </label>
              </>,
            )}
          </details>
        )}
        {rows("Sponsor").map((r) => (
          <article key={r.id}>
            <a
              href={r.note}
              target="_blank"
              rel="noopener noreferrer sponsored"
            >
              {r.title} ↗
            </a>{" "}
            {manage && remove(r)}
          </article>
        ))}
      </section>
    </>
  );
}
