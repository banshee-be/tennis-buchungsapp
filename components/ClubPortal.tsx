"use client";
import {GameHub} from "./GameHub";
import {Life} from "./Life";
import {AccountTools} from "./AccountTools";
import {Operations} from "./Operations";
import {LeagueResults} from "@/components/LeagueResults";
import {
  useEffect,
  useState,
  useCallback,
  type FormEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import Image from "next/image";
import { verifyCredential } from "@/lib/passkey-client";
import { SepaExport } from "./SepaExport";

type Person = { id: string; name: string };
type Entry = {
  id: string;
  title: string;
  kind: string;
  note: string;
  user: Person;
  starts: string | null;
  minutes: number;
  ref: string;
  state: string;
};
type Place = {
  id: number;
  name: string;
  sport: string;
  blocks: { title: string; endTime: string }[];
  bookings: { endTime: string }[];
  isActive: boolean;
  hourlyRateCents: number | null;
  lightCents: number;
  rentalCents: number;
  slotMinutes: number | null;
};
type Booking = {
  id: string;
  startTime: string;
  endTime: string;
  court: { name: string };
  checkedInAt: string | null;
  user?: Person;
  noShow: boolean;
  players: string[];
};
type Data = {
  s: Person & { permissions: string[]; memberNumber: string | null };
  member: boolean;
  card: string;invitations:number;
  places: Place[];
  matches: {
    id: string;
    startTime: string;
    homeTeam: string;
    awayTeam: string;
  }[];
  entries: Entry[];
  people: Person[];
  attendance: Booking[];
  bookings: Booking[];
  profile: {
    phoneNumber: string;
    street: string;
    city: string;
    postalCode: string;
    workHoursDone: number;
    workHoursRequired: number;
    passkeys: unknown[];
    contributions: {
      year: number;
      amountDueCents: number;
      amountPaidCents: number;
      isExempt: boolean;
    }[];
    keyAssignments: {
      keyType: string;
      issuedAt: string;
      returnedAt: string | null;
    }[];
  };
};
const when = (iso: string) =>
  new Date(iso).toLocaleString("de-DE", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
const labels: Record<string, string> = {
  YES: "Zugesagt",
  NO: "Abgesagt",
  CREDITED: "Gutgeschrieben",
  OPEN: "Offen",
  DONE: "Bearbeitet",
  SENT: "Benachrichtigt",
};
const removable = [
  "Warteliste",
  "Favorit",
  "Lieblingsplatz",
  "Spielersuche",
  "Anmeldung",
  "Forderung",
  "Familie",
];
function field(
  name: string,
  label: string,
  type = "text",
  value?: string | number,
  required = true,
) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        required={required}
        defaultValue={value}
        maxLength={120}
        min={type === "number" ? 0 : undefined}
      />
    </label>
  );
}
export function ClubPortal() {
  const [level,filterLevel]=useState("");
  const [data, set] = useState<Data>(),
    [message, show] = useState(""),
    [busy, lock] = useState(false),
    [tab, select] = useState("Start"),
    [check, scan] = useState(""),
    [loaded, ready] = useState(false);
  const reload = useCallback(async () => {
    const r = await fetch("/api/club", { cache: "no-store" });
    if (!r.ok) {
      set(undefined);
      if (r.status !== 401) show("Vereinsdaten konnten nicht geladen werden.");
      return;
    }
    const next=await r.json();set(next);
    if(!next.s.permissions.includes("admin.access"))select(t=>t==="Verwaltung"?"Start":t);
  }, []);
  useEffect(() => {
    const refresh = () => {
      set(undefined);
      reload()
        .catch(() => show("Verbindung unterbrochen."))
        .finally(() => ready(true));
    };
    refresh();
    window.addEventListener("session-changed", refresh);
    const area=new URLSearchParams(location.search).get("bereich");
    if(area==="Spielen"||area==="Vereinsleben"||area==="Profil"||area==="Zentrale"||area==="Termine"||area==="Verwaltung") select(area);
    const token = new URLSearchParams(location.search).get("check");
    if (token) {
      scan(token);
      select("Verwaltung");
      history.replaceState(null, "", "/verein");
    }
    return () => window.removeEventListener("session-changed", refresh);
  }, [reload]);
  async function run(task: () => Promise<string>) {
    if (busy) return;
    lock(true);
    show("");
    try {
      show(await task());
      await reload();
    } catch (error) {
      show(error instanceof Error ? error.message : "Aktion fehlgeschlagen.");
    } finally {
      lock(false);
    }
  }
  async function send(payload: Record<string, unknown>, url = "/api/club") {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await r.json();
    if (!r.ok) throw Error(result.error || "Aktion fehlgeschlagen.");
    return result;
  }
  async function submit(event: FormEvent<HTMLFormElement>, action: string) {
    event.preventDefault();
    const form = event.currentTarget;
    await run(async () => {
      const body: Record<string, unknown> = Object.fromEntries(
        new FormData(form),
      );
      if (body.file instanceof File) {
        if (body.file.size > 2000000) throw Error("Maximal 2 MB pro Datei.");
        const file = body.file;
        body.file = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.onerror = () => reject(Error("Datei nicht lesbar."));
          reader.readAsDataURL(file);
        });
      }
      if (action === "Passkey") {
        const result = await send(
          { action: "register", password: body.password },
          "/api/auth/passkey",
        );
        form.reset();
        return (await verifyCredential(result, true)).message;
      }
      if (
        action === "Regensperre" &&
        !confirm(
          "Alle aktiven Plätze sperren und betroffene Spieler benachrichtigen?",
        )
      )
        return "Abgebrochen.";
      const result = await send({ ...body, action });
      if (action !== "Profil") form.reset();
      return result.message;
    });
  }
  const button = (
    label: string,
    action: string,
    ref: string,
    state = "",
    note = "",
  ) => (
    <button
      type="button"
      disabled={busy}
      onClick={() =>
        run(async () => (await send({ action, ref, state, note })).message)
      }
    >
      {label}
    </button>
  );
  const form = (action: string, label: string, children: ReactNode) => (
    <form onSubmit={(event) => submit(event, action)}>
      {children}
      <button disabled={busy}>{label}</button>
    </form>
  );
  const section = (title: string, content: ReactNode) => (
    <section className="club-panel">
      <h2>{title}</h2>
      {content}
    </section>
  );
  if (!data)
    return (
      <div className="club-shell">
        <h1>Mein Verein</h1>
        <p>
          {message ||
            (loaded
              ? "Bitte oben anmelden, um deinen Vereinsbereich zu öffnen."
              : "Vereinsdaten werden geladen …")}
        </p>
      </div>
    );
  const {
    s,
    profile,
    entries,
    bookings,
    people,
    member,
    places,
    matches,
    attendance,
  } = data;
  const can = (p: string) => s.permissions.includes(p),
    manage = can("members.write"),
    sports = can("members.sports"),
    courts = can("courts.manage");
  const mine = entries.filter((e) => e.user.id === s.id);
  const person = (all = false) => (
    <label>
      Mitglied
      <select name="ref" required defaultValue="">
        <option disabled value="">
          Auswählen
        </option>
        {people
          .filter((p) => all || p.id !== s.id)
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
      </select>
    </label>
  );
  const place = (
    <label>
      Platz
      <select required name="ref">
        {places.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
  const date = field("date", "Beginn", "datetime-local"),
    duration = field("minutes", "Dauer in Minuten", "number", 60),
    title = field("title", "Titel"),
    note = (
      <label>
        Details
        <textarea name="note" maxLength={1200} />
      </label>
    );
  function list(kinds: string[], items = entries) {
    const rows = items.filter((e) => kinds.includes(e.kind));
    if (!rows.length) return <p>Noch keine Einträge.</p>;
    return rows.map((e) => (
      <article key={e.id}>
        <strong>{e.title}</strong>
        <small>
          {e.kind} · {e.user.name} · {labels[e.state]}{" "}
          {e.starts && " · " + when(e.starts)}{" "}
          {e.minutes > 0 &&
            e.kind !== "Rangliste" &&
            " · " + e.minutes + " Min."}
        </small>
        <p>{e.note}</p>
        <div className="club-row">
          {["Dokument", "Schaden"].includes(e.kind) && (
            <a href={"/api/club?file=" + e.id}>Datei laden</a>
          )}
          {member &&
            ["Arbeitseinsatz", "Termin", "Meisterschaft", "Turnier"].includes(
              e.kind,
            ) && (
              <>
                {button("Anmelden", "Anmeldung", e.id, "YES")}
                {button("Absagen", "Anmeldung", e.id, "NO")}
              </>
            )}
          {["Familie", "Forderung"].includes(e.kind) && e.ref === s.id && (
            <>
              {button("Annehmen", "Status", e.id, "YES")}
              {button("Ablehnen", "Status", e.id, "NO")}
            </>
          )}
          {((e.kind === "Schaden" && courts) ||
            (["Antrag", "Kündigung"].includes(e.kind) && manage)) &&
            e.state === "OPEN" &&
            button("Als bearbeitet markieren", "Status", e.id, "DONE")}
          {e.kind === "Anmeldung" &&
            e.state === "YES" &&
            (manage || courts) &&
            entries.some(
              (w) => w.id === e.ref && w.kind === "Arbeitseinsatz",
            ) &&
            button(
              "Teilnahme bestätigen und Zeit gutschreiben",
              "Gutschrift",
              e.id,
            )}
          {e.user.id === s.id &&
            removable.includes(e.kind) &&
            e.state !== "CREDITED" &&
            button("Entfernen", "Löschen", e.id)}
        </div>
      </article>
    ));
  }
  const placeFields = (p?: Place) => (
    <>
      {p && <input type="hidden" name="ref" value={p.id} />}
      {field("title", "Platzname", "text", p?.name)}
      <label>
        Sportart
        <select name="sport" defaultValue={p?.sport}>
          <option value="TENNIS">Tennis</option>
          <option value="PADEL">Padel</option>
        </select>
      </label>
      {field(
        "hourlyRateCents",
        "Gasttarif in Cent pro Stunde",
        "number",
        p?.hourlyRateCents ?? 1800,
      )}
      {field(
        "slotMinutes",
        "Buchungsschritt in Minuten",
        "number",
        p?.slotMinutes ?? 30,
      )}
      {field(
        "lightCents",
        "Flutlicht in Cent pro Buchung",
        "number",
        p?.lightCents ?? 0,
      )}
      {field(
        "rentalCents",
        "Leihgebühr je Schläger in Cent",
        "number",
        p?.rentalCents ?? 0,
      )}
    </>
  );
  return (
    <div className="club-shell">
      <h1>Mein Verein</h1>
      <nav className="club-row">
        {[
          "Start",
          "Spielen",
          "Termine",
          "Profil",
          ...(member||can("members.write")||sports||courts?["Vereinsleben"]:[]),
          ...(member||can("admin.access")?["Zentrale"]:[]),
          ...(can("admin.access") ? ["Verwaltung"] : []),
        ].map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              select(t);
              show("");
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      {message && (
        <p role="status" className="club-status">
          {message}
        </p>
      )}
      <div className="club-grid">
        {tab==="Vereinsleben"&&(member||can("members.write")||sports||courts)&&<Life key={s.id} id={s.id} member={member} permissions={s.permissions}/>}
        {tab==="Zentrale"&&(member||can("admin.access"))&&<Operations key={s.id} member={member} permissions={s.permissions} matches={matches} entries={entries}/>}
        {tab === "Start" && (
          <>
            {section(
              "Hallo, " + s.name,
              <>
                <Link href="/buchen">Platz buchen →</Link>
                {member&&<p><button onClick={()=>select("Spielen")}>{data.invitations?data.invitations+" neue Spieleinladung"+(data.invitations===1?"":"en"):"Offene Spiele und Einladungen"} →</button></p>}
                {bookings.length === 0 && <p>Du hast aktuell keine Buchung.</p>}
                {bookings.map((b) => (
                  <article key={b.id}>
                    <strong>
                      {b.court.name} · {when(b.startTime)}
                    </strong>
                    {b.user && b.user.id !== s.id && (
                      <p>Mitspieler bei {b.user.name}</p>
                    )}
                    {b.checkedInAt && <p>Eingecheckt</p>}
                    <a href={"/api/club?calendar=" + b.id}>
                      Kalenderdatei für Apple oder Google
                    </a>
                    <p>
                      {b.players
                        .map((pid) => people.find((p) => p.id === pid)?.name)
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  </article>
                ))}
                <Link href="/meine-buchungen">Buchungen verwalten</Link>
              </>,
            )}
            {member &&
              section(
                "Mitgliedsausweis",
                <>
                  <strong>
                    {s.name} · {s.memberNumber}
                  </strong>
                  <Image
                    unoptimized
                    width={200}
                    height={200}
                    src={data.card}
                    alt="Tagescode für den Check-in"
                  />
                  <small>Zum Check-in dem Platzwart zeigen.</small>
                </>,
              )}
            {section(
              "Auf der Anlage",
              <>
                {places.map((p) => (
                  <p key={p.id}>
                    {!p.isActive
                      ? "🔴 Gesperrt"
                      : p.blocks.length
                        ? "🔴 " +
                          p.blocks[0].title +
                          " bis " +
                          when(p.blocks[0].endTime)
                        : p.bookings.length
                          ? "🟡 Belegt bis " + when(p.bookings[0].endTime)
                          : "🟢 Frei"}{" "}
                    · {p.name} · {p.sport}
                  </p>
                ))}
                {list(["Platzhinweis", "Wartung"])}
              </>,
            )}
            {section(
              "App und Benachrichtigungen",
              <>
                <button
                  onClick={() => {
                    const dark =
                      document.documentElement.classList.toggle("club-dark");
                    localStorage.setItem("club-theme", dark ? "dark" : "light");
                  }}
                >
                  Hell / Dunkel
                </button>
                <p>Über das Browsermenü zum Home-Bildschirm hinzufügen.</p>
                <button
                  onClick={() =>
                    run(async () => {
                      const key = process.env.NEXT_PUBLIC_VAPID_KEY;
                      if (
                        !key ||
                        !("serviceWorker" in navigator) ||
                        !("PushManager" in window)
                      )
                        throw Error(
                          "Push ist auf diesem Gerät oder Server noch nicht eingerichtet.",
                        );
                      if (
                        (await Notification.requestPermission()) !== "granted"
                      )
                        throw Error("Benachrichtigungen sind gesperrt.");
                      await navigator.serviceWorker.register("/club-sw.js");
                      const reg = await navigator.serviceWorker.ready;
                      const sub = await reg.pushManager.subscribe({
                        userVisibleOnly: true,
                        applicationServerKey: key,
                      });
                      await send({ action: "push", ...sub.toJSON() });
                      return "Benachrichtigungen aktiviert.";
                    })
                  }
                >
                  Push aktivieren
                </button>
                <button
                  onClick={() =>
                    run(async () => {
                      const reg =
                        await navigator.serviceWorker.getRegistration();
                      const sub = await reg?.pushManager.getSubscription();
                      if (sub) {
                        await send({
                          action: "unsubscribe",
                          endpoint: sub.endpoint,
                        });
                        await sub.unsubscribe();
                      }
                      return "Push deaktiviert.";
                    })
                  }
                >
                  Push deaktivieren
                </button>
              </>,
            )}
          </>
        )}
        {tab === "Profil" && (
          <>
            {section(
              "Kontaktdaten",
              form(
                "Profil",
                "Speichern",
                <>
                  {field(
                    "phoneNumber",
                    "Telefon",
                    "tel",
                    profile.phoneNumber ?? "",
                    false,
                  )}
                  {field(
                    "street",
                    "Straße",
                    "text",
                    profile.street ?? "",
                    false,
                  )}
                  {field(
                    "postalCode",
                    "PLZ",
                    "text",
                    profile.postalCode ?? "",
                    false,
                  )}
                  {field("city", "Ort", "text", profile.city ?? "", false)}
                </>,
              ),
            )}
            {section(
              "Sicherheit",
              <>
                <p>
                  {profile.passkeys.length} Passkeys gespeichert.{" "}
                  {can("admin.access")
                    ? "Nach Einrichtung ist zusätzlich zum Passwort ein Passkey erforderlich. Richte auch einen Ersatz ein."
                    : "Mit einem Passkey kannst du dich direkt anmelden."}
                </p>
                <AccountTools key={s.id} member={member} admin={can("admin.access")}/>
                {form(
                  "Passkey",
                  "Passkey einrichten",
                  field("password", "Aktuelles Passwort", "password"),
                )}
              </>,
            )}
            {section(
              "Mitgliedschaft",
              <>
                {member
                  ? form(
                      "Kündigung",
                      "Kündigungswunsch einreichen",
                      <>
                        {field("date", "Gewünschtes Vertragsende", "date")}
                        {note}
                      </>,
                    )
                  : form("Antrag", "Mitgliedschaft beantragen", note)}
                <p>
                  Die Mitgliederverwaltung prüft den Antrag und bestätigt den
                  Termin separat.
                </p>
                {list(["Antrag", "Kündigung"], mine)}
              </>,
            )}
            {member &&
              section(
                "Familie",
                <>
                  {form("Familie", "Verknüpfung anfragen", person())}
                  {list(
                    ["Familie"],
                    entries.filter((e) => e.ref === s.id || e.user.id === s.id),
                  )}
                </>,
              )}
            {section(
              "Beiträge und Arbeitsstunden",
              <>
                <p>
                  Arbeitsstunden · {profile.workHoursDone} von{" "}
                  {profile.workHoursRequired ?? "–"}
                </p>
                {profile.contributions.map((f) => (
                  <p key={f.year}>
                    {f.year} ·{" "}
                    {f.isExempt
                      ? "Befreit"
                      : (
                          Math.max(0, f.amountDueCents - f.amountPaidCents) /
                          100
                        ).toFixed(2) + " € offen"}
                  </p>
                ))}
              </>,
            )}
            {section(
              "Dokumente und Schlüssel",
              <>
                {profile.keyAssignments.map((k, i) => (
                  <p key={i}>
                    {k.keyType} ·{" "}
                    {k.returnedAt ? "Zurückgegeben" : "Ausgegeben"} ·{" "}
                    {when(k.returnedAt || k.issuedAt)}
                  </p>
                ))}
                {list(["Dokument", "Übergabe"], mine)}
              </>,
            )}
          </>
        )}
        {tab === "Spielen" && member && (
          <>
            <GameHub id={s.id} people={people} reload={reload} key={s.id}/>
            {section(
              "Favoriten",
              <>
                {form("Favorit", "Mitspieler merken", person())}
                {form("Lieblingsplatz", "Platz merken", place)}
                {list(["Favorit", "Lieblingsplatz"], mine)}
              </>,
            )}
            {section(
              "Warteliste",
              <>
                {form(
                  "Warteliste",
                  "Freien Termin melden",
                  <>
                    {place}
                    {date}
                    {duration}
                  </>,
                )}
                {list(["Warteliste"], mine)}
              </>,
            )}
            {section(
              "Spielpartner finden",
              <>
                {form(
                  "Spielersuche",
                  "Suche veröffentlichen",
                  <>
                    {field("title", "Spielstärke und Wunschzeit")}
                    {note}
                  </>,
                )}
                <label>Nach Spielstärke oder Wunschzeit filtern<input value={level} onChange={e=>filterLevel(e.target.value)}/></label>{list(["Spielersuche"],entries.filter(e=>(e.title+" "+e.note).toLowerCase().includes(level.toLowerCase())))}
              </>,
            )}
            {section(
              "Rangliste und Forderungen",
              <>
                {entries
                  .filter((e) => e.kind === "Rangliste")
                  .sort((a, b) => a.minutes - b.minutes)
                  .map((e) => (
                    <p key={e.id}>
                      {e.minutes}. {e.title}
                    </p>
                  ))}
                {form(
                  "Forderung",
                  "Zum Spiel herausfordern",
                  <>
                    {person()}
                    {note}
                  </>,
                )}
                {list(["Forderung"])}
              </>,
            )}
            {section(
              "Schaden melden",
              form(
                "Schaden",
                "Meldung senden",
                <>
                  {title}
                  {note}
                  <label>
                    Foto · JPEG bis 2 MB
                    <input
                      required
                      name="file"
                      type="file"
                      accept="image/jpeg"
                    />
                  </label>
                </>,
              ),
            )}
          </>
        )}
        {tab === "Spielen" && !member && (
          <p>
            Nach der Mitgliedsfreigabe kannst du Mitspieler und Termine
            auswählen.
          </p>
        )}
        {tab === "Termine" && (
          <>
            {section("Mannschaftsergebnisse",<LeagueResults/>)}
            {section(
              "Vereinskalender",
              list(
                ["Termin", "Arbeitseinsatz", "Turnier", "Meisterschaft"],
                [...entries].sort((a, b) =>
                  (a.starts ?? "").localeCompare(b.starts ?? ""),
                ),
              ),
            )}
            {section(
              "Mannschaftsspiele",
              <>
                {matches.length === 0 && <p>Keine kommenden Spieltage.</p>}
                {matches.map((m) => (
                  <article key={m.id}>
                    <strong>
                      {m.homeTeam} – {m.awayTeam}
                    </strong>
                    <p>{when(m.startTime)}</p>
                    {button("Zusagen", "Spieltag", m.id, "YES")}
                    {button("Absagen", "Spieltag", m.id, "NO")}
                  </article>
                ))}
              </>,
            )}
            {section(
              "Meine Rückmeldungen",
              list(["Anmeldung", "Spieltag"], mine),
            )}
          </>
        )}
        {tab === "Verwaltung" && can("admin.access") && (
          <>
            {can("members.finance") && <SepaExport />}
            {can("bookings.manage") &&
              section(
                "Anwesenheit",
                <>
                  <p>
                    QR-Code mit der Handykamera öffnen oder Tagescode eingeben.
                  </p>
                  <input
                    aria-label="Tagescode"
                    value={check}
                    onChange={(e) => scan(e.target.value)}
                  />
                  {attendance
                    .filter(
                      (b) =>
                        !check.includes(".") ||
                        b.user?.id === check.split(".")[0],
                    )
                    .map((b) => (
                      <article key={b.id}>
                        <strong>
                          {b.user?.name} · {b.court.name}
                        </strong>
                        <small>{when(b.startTime)}</small>
                        {b.checkedInAt ? (
                          "Anwesend"
                        ) : (
                          <>
                            {button(
                              "Einchecken",
                              "Check-in",
                              b.id,
                              "",
                              check.split(".").pop(),
                            )}
                            {button(
                              b.noShow
                                ? "Fehltermin aufheben"
                                : "Nicht erschienen",
                              "Fehltermin",
                              b.id,
                              b.noShow ? "NO" : "YES",
                            )}
                          </>
                        )}
                      </article>
                    ))}
                </>,
              )}
            {can("bookings.manage") &&
              section(
                "Trainingsserie",
                form(
                  "Serie",
                  "Wöchentlich sperren",
                  <>
                    {title}
                    {place}
                    {date}
                    {duration}
                    {field("count", "Wochen (2–26)", "number", 4)}
                  </>,
                ),
              )}
            {courts && (
              <>
                {section(
                  "Anlagenbetrieb",
                  <>
                    {form("Platzpflege","Pflege oder Bewässerung sperren",<>{title}{place}{date}{duration}{field("count","Wochen (1–26)","number",1)}</>)}
                    {form("Regensperre", "Regensperre auslösen", duration)}
                    {["Wartung", "Platzhinweis", "Arbeitseinsatz"].map((k) => (
                      <details key={k}>
                        <summary>{k}</summary>
                        {form(
                          k,
                          "Eintragen",
                          <>
                            {title}
                            {date}
                            {duration}
                            {note}
                          </>,
                        )}
                      </details>
                    ))}
                    {list(["Schaden"])}
                  </>,
                )}
                {section(
                  "Tennis und Padel",
                  <>
                    {places.map((p) => (
                      <details key={p.id}>
                        <summary>{p.name}</summary>
                        {form("Platz", "Ändern", placeFields(p))}
                      </details>
                    ))}
                    <details>
                      <summary>Neuer Platz</summary>
                      {form("Platz", "Inaktiv anlegen", placeFields())}
                    </details>
                  </>,
                )}
              </>
            )}
            {sports &&
              section(
                "Sport und Veranstaltungen",
                <>
                  <p>Meldungen und Ergebnisse erscheinen öffentlich auf der Startseite. Bitte keine persönlichen Daten eintragen.</p>
                  {["Meldung","Ergebnis"].map(k=><details key={k}><summary>{k==="Ergebnis"?"Mannschaftsergebnis":"Neuigkeit"}</summary>
                  {form(k,"Öffentlich veröffentlichen",<>{k==="Ergebnis"?field("title","Mannschaften und Endstand"):title}{note}</>)}
                  {entries.filter(e=>e.kind===k&&e.state==="OPEN").map(e=><article key={e.id}><strong>{e.title}</strong><p>{e.note}</p>{button("Zurückziehen","Zurückziehen",e.id)}</article>)}
                  </details>)}
                  {["Termin", "Turnier", "Meisterschaft"].map((k) => (
                    <details key={k}>
                      <summary>{k}</summary>
                      {form(
                        k,
                        "Veröffentlichen",
                        <>
                          {title}
                          {date}
                          {note}
                        </>,
                      )}
                    </details>
                  ))}
                  {form(
                    "Rangliste",
                    "Rang speichern",
                    <>
                      {person(true)}
                      {field("minutes", "Rang", "number")}
                    </>,
                  )}
                  {list(["Spieltag", "Forderung"])}
                </>,
              )}
            {(sports || manage || courts) &&
              section("Teilnehmer", list(["Anmeldung"]))}
            {manage &&
              section(
                "Mitgliederakte",
                <>
                  {form(
                    "Dokument",
                    "PDF hinterlegen",
                    <>
                      {person(true)}
                      {title}
                      <label>
                        PDF bis 2 MB
                        <input
                          name="file"
                          required
                          type="file"
                          accept="application/pdf"
                        />
                      </label>
                    </>,
                  )}
                  {form(
                    "Übergabe",
                    "Schlüsselübergabe protokollieren",
                    <>
                      {person(true)}
                      {field("title", "Schlüsselnummer")}
                      {date}
                      {note}
                    </>,
                  )}
                  {list(["Antrag", "Kündigung", "Familie", "Dokument"])}
                </>,
              )}
          </>
        )}
      </div>
    </div>
  );
}
