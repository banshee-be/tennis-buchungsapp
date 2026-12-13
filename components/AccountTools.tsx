"use client";
import { useEffect, useState } from "react";
export function AccountTools({
  admin,
  member,
}: {
  admin: boolean;
  member: boolean;
}) {
  const [info, set] = useState<{
      devices: { id: string; expiresAt: string; challenge: string }[];
      current: string;
      birthday: boolean;
    }>(),
    [msg, say] = useState("");
  async function run(body?: object) {
    try {
      if (body) {
        const r = await fetch("/api/account", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
          d = await r.json();
        if (!r.ok) {
          say(d.error);
          return;
        }
        say(
          d.code
            ? "Einmalig sichtbar. Sicher und getrennt ablegen: " + d.code
            : "Gespeichert.",
        );
      }
      const res = await fetch("/api/account");
      if (!res.ok) throw Error();
      set(await res.json());
    } catch {
      say("Kontodaten konnten nicht geladen werden.");
    }
  }
  useEffect(() => {
    void run();
  }, []);
  return (
    <>
      <p role="status">{msg}</p>
      {admin && (
        <details>
          <summary>Ersatzcode für verlorene Passkeys</summary>
          <p>
            Ein Jahr gültig bis zur nächsten Änderung der Zugangsdaten. Ein
            neuer Code ersetzt den alten. Einlösung beim Anmelden mit Passwort
            und neuem Passkey.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const password = new FormData(e.currentTarget).get("password");
              e.currentTarget.reset();
              void run({ action: "recovery", password });
            }}
          >
            <label>
              Aktuelles Passwort
              <input type="password" name="password" required />
            </label>
            <button>Neuen Code erstellen</button>
          </form>
        </details>
      )}
      <details>
        <summary>
          Aktive Anmeldungen seit der Umstellung ({info?.devices.length ?? 0})
        </summary>
        {info?.devices.map((d) => (
          <article key={d.id}>
            {d.challenge.split(" · ")[0]} · bis{" "}
            {new Date(d.expiresAt).toLocaleString("de-DE")}{" "}
            {d.id === info.current ? (
              "· dieses Gerät"
            ) : (
              <button onClick={() => run({ action: "revoke", id: d.id })}>
                Abmelden
              </button>
            )}
          </article>
        ))}
        <button
          onClick={async () => {
            if (
              confirm("Alle Geräte abmelden?") &&
              (await fetch("/api/auth/logout?all=1", { method: "POST" })).ok
            )
              location.reload();
          }}
        >
          Alle abmelden
        </button>
      </details>
      {member && info && (
        <label>
          <input
            type="checkbox"
            checked={info.birthday}
            onChange={(e) =>
              run({ action: "birthday", enabled: e.target.checked })
            }
          />{" "}
          Geburtstagsgruß per E-Mail erhalten (bei hinterlegtem Geburtsdatum)
        </label>
      )}
    </>
  );
}
