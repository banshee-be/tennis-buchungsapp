# Deployment der Tennisplatz-Buchungsapp

Projekt: TV Europabad Marbach / Tennisanlage Marburg-Marbach  
Bestehende Website: https://tveuropabad-marbach.de

## Anmeldung und getrennte Umgebungen

- Vor dem Deployment dieser Version `npx prisma migrate deploy` gegen die jeweilige Datenbank ausführen. Nach dem Wechsel müssen sich bisher angemeldete Benutzer erneut anmelden.
- Bereits angelegte Konten ohne Passwort im Adminbereich über **Einladen** aktivieren. Neue Selbstregistrierungen erhalten einen Link zum Bestätigen der E-Mail und Festlegen des Passworts. Prüfe für bestehende Administratorkonten vor der Freigabe den vorgesehenen Zugang und die letzten Anmeldungen im Audit-Protokoll.
- In Vercel `AUTH_SECRET` und `CRON_SECRET` jeweils separat für Preview und Produktion hinterlegen. Preview benötigt eine eigene Datenbank ohne reale Mitgliederdaten. Wenn der Gast-Checkout in Preview getestet wird, dafür ausschließlich separate PayPal-Sandbox-Werte und einen Preview-Webhook einsetzen. Der Mailversand ist in Preview deaktiviert.
- Bei gewünschter Einbettung die erlaubte HTTPS-Herkunft der Vereinsseite, etwa `https://tveuropabad-marbach.de`, als `EMBEDDED_PARENT_ORIGIN` hinterlegen. Für Drittanbieter-Cookies gelten weiterhin die Einschränkungen des jeweiligen Browsers.

## Vereinsportal

1. Vor dem Rollout `npm ci`, `npm test`, `npm run build` und `npm run test:club` ausführen. Der letzte Test startet ein privates PostgreSQL-Testsystem auf Port 55478 und die gebaute App auf 38319. Anschließend die neue Migration nach gesicherter Wiederherstellung auf der Zielumgebung mit `npx prisma migrate deploy` anwenden.
2. Preview benötigt eine eigenständige Datenbank mit synthetischen Daten. `PREVIEW_DATABASE_URL` dafür nur in Preview setzen. Für Migrationen in dieser Umgebung die gleiche Testdatenbank als Prozessvariable DATABASE_URL an Prisma übergeben. Die Produktionszugänge aus den Preview-Zielen entfernen. E-Mail-Versand ist in Preview deaktiviert.
3. `APP_URL` und `NEXT_PUBLIC_APP_URL` auf dieselbe kanonische HTTPS-Domain setzen. Admins unter „Mein Verein → Profil“ je zwei Passkeys einrichten. Ersten und zweiten Zugang einzeln testen. Nach der ersten Registrierung verlangt der Admin-Login Passwort und Passkey. Andere Mitglieder können Passkeys als Alternative verwenden.
4. Web-Push mit einem eigenen VAPID-Schlüsselpaar pro Umgebung konfigurieren. Nur den öffentlichen Schlüssel unter NEXT_PUBLIC_VAPID_KEY eintragen. VAPID_PRIVATE_KEY als Geheimnis, VAPID_CONTACT als mailto-Adresse hinterlegen. Den Empfang auf eigenen Geräten testen.
5. CLUB_AUTO_BLOCKS aktiviert die Stapelerstellung aus vorgeschlagenen Heimspielen im täglichen Lauf. CLUB_DUES_REMINDERS aktiviert monatliche Erinnerungen bei überfälligen offenen Beiträgen. Vor dem Einschalten Zuordnungen, Beitragsstatus und Absender prüfen.
6. Für unabhängige Sicherungen auf einem privaten Backup-Host PostgreSQL-18-Client und Docker bereitstellen. PGSERVICEFILE als Pfad zu einer nur für das Backup-Konto lesbaren PostgreSQL-Service-Datei (Modus 0600, Abschnitt [verein_backup] mit host, port, dbname, user, password und sslmode=verify-full für den direkten Datenbankzugang), BACKUP_DIRECTORY als verschlüsseltes externes Laufwerk konfigurieren. `bash scripts/verified-backup.sh` dort täglich per Zeitplan ausführen. Der isolierte Wiederherstellungstest veröffentlicht keinen Datenbankport. Nur erfolgreich geprüfte Dateien tragen die Endung .verified.dump. Fehler überwachen und eine Aufbewahrungsfrist für das Laufwerk festlegen.
7. SEPA-Einzellastschriften für deutsche Konten werden ausschließlich im Browser als XML erstellt. Vor Verwendung Mandat, Gläubiger-ID, Fälligkeit, Bankformat und Doppeleinreichung prüfen. Der Export bucht keine Zahlung.

## Kurzentscheidung

**Empfohlene Variante: Variante B - separate Buchungsapp auf einer Subdomain**

Empfohlen:

```text
https://buchung.tveuropabad-marbach.de
```

Der WordPress-Menüpunkt **Platz buchen** sollte direkt auf diese Subdomain verlinken.

Ein reiner FTP-Upload in WordPress oder auf klassischen PHP-Webspace reicht fuer diese App nicht aus.

## Warum kein reiner FTP-Upload?

Die App ist keine rein statische HTML-Seite. Sie nutzt:

- Next.js mit App Router
- API-Routes unter `app/api/...`
- serverseitige Buchungslogik
- Login/Session-Cookies
- Prisma-Datenbankzugriffe
- Buchungs- und Admin-APIs
- Zahlungslogik mit PayPal Orders v2 und Webhooks
- serverseitige Pruefung gegen Doppelbuchungen

Damit wird ein laufender Server benoetigt. Ein klassischer FTP-Webspace, der nur HTML/CSS/JS/PHP-Dateien ausliefert, kann die Next.js-API-Routes und Prisma-Logik nicht ausfuehren.

## Bewertung der Varianten

### Variante A: Statische Dateien per FTP in WordPress hochladen

**Nicht empfohlen / praktisch nicht geeignet.**

Next.js kann zwar statisch exportieren, aber diese App benoetigt Serverfunktionen. Besonders kritisch:

- `/api/bookings` erstellt Buchungen serverseitig
- `/api/availability` liest echte Verfuegbarkeit aus der Datenbank
- `/api/auth/*` verwaltet Login und Session
- `/api/payments/*` verarbeitet Zahlung und Webhook
- Prisma braucht Zugriff auf eine Datenbank

Ein statischer Export wuerde diese Funktionen verlieren. Es gibt daher keinen sinnvollen `out/`-Ordner, den man fuer diese App per FTP hochladen sollte.

### Variante B: Separate Subdomain

**Empfohlen.**

Die Buchungsapp laeuft eigenstaendig auf einem Node.js-faehigen Hosting:

- Vercel
- Render
- Railway
- Hetzner VPS / Cloud Server
- Docker-Host
- anderer Node.js-Host

WordPress bleibt unveraendert die Vereinswebsite. Im WordPress-Menue wird **Platz buchen** auf die Subdomain gesetzt:

```text
https://buchung.tveuropabad-marbach.de
```

Vorteile:

- volle Next.js-Funktionalitaet
- Login, Buchungen, Admin und PayPal funktionieren sauber
- kein iFrame-Problem mit Cookies, Hoehe oder PayPal
- klare Trennung zwischen Website und Buchungssystem
- einfacher spaeterer Betrieb, Monitoring und Backup

### Variante C: Separate App per iFrame in WordPress einbetten

**Moeglich, aber nur zweite Wahl.**

Die App muss trotzdem separat auf einer Subdomain laufen. WordPress bettet dann nur die laufende App ein.

Beispiel fuer einen WordPress-Custom-HTML-Block:

```html
<iframe
  src="https://buchung.tveuropabad-marbach.de/buchen"
  title="Tennisplatz buchen - TV Europabad Marbach"
  style="width: 100%; min-height: 900px; border: 0; border-radius: 12px;"
  loading="lazy"
></iframe>
```

Nachteile:

- Login-Cookies koennen je nach Browser/Datenschutzeinstellung schwieriger sein
- Mobile Hoehe ist schwer perfekt zu steuern
- PayPal Checkout sollte besser nicht in einem iFrame laufen
- Browser-Zurueck-Button und Scrollverhalten sind weniger sauber
- WordPress darf iFrames je nach Rolle/Editor-Einstellung filtern

Falls iFrame genutzt wird:

```env
APP_URL=https://buchung.tveuropabad-marbach.de
EMBEDDED_COOKIE_MODE=true
```

Ausserdem muss der Hosting-Provider iFrame-Einbettung erlauben, also keine blockierende `X-Frame-Options`- oder `Content-Security-Policy`-Konfiguration setzen.

### Variante D: WordPress-Plugin oder Shortcode

**Nicht empfohlen, ausser als iFrame-Wrapper.**

Ein echtes WordPress-Plugin wuerde bedeuten, dass Login, Buchungslogik, Datenbankmodell, Adminbereich und PayPal-Integration in PHP/WordPress neu implementiert werden. Das waere ein eigenes Projekt.

Realistisch waere nur ein kleiner WordPress-Shortcode, der ein iFrame ausgibt. Die eigentliche App muesste trotzdem separat laufen.

## Empfohlenes Deployment auf Subdomain

### 1. Hosting vorbereiten

Geeignete Optionen:

- Vercel: empfohlen fuer diese Next.js-App, zusammen mit Neon PostgreSQL
- Render/Railway: Node.js-App plus externe Datenbank
- Hetzner VPS: Node.js mit PM2 oder Docker, Datenbank mit Backup
- Docker-Server: App als Container betreiben

### 2. DNS/Subdomain einrichten

Beim Domain-/DNS-Anbieter:

```text
buchung.tveuropabad-marbach.de
```

als CNAME oder A-Record auf den gewaehlten App-Host zeigen lassen.

### 3. WordPress anbinden

Im WordPress-Adminbereich:

1. Design / Menues oeffnen
2. Menuepunkt **Platz buchen** anlegen oder ersetzen
3. Ziel-URL setzen:

```text
https://buchung.tveuropabad-marbach.de
```

Optional kann eine WordPress-Seite "Platz buchen" erstellt werden, die auf die Subdomain weiterleitet oder ein iFrame enthaelt.

## Vercel und Neon PostgreSQL

Das Projekt ist fuer PostgreSQL/Neon konfiguriert:

```prisma
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
```

Die alte SQLite-Migrationshistorie wurde durch eine saubere PostgreSQL-Initialmigration ersetzt:

```text
prisma/migrations/20260503000100_init_postgresql/migration.sql
```

### Neon DATABASE_URL in Vercel setzen

In Vercel:

1. Projekt oeffnen
2. Settings / Environment Variables oeffnen
3. `DATABASE_URL` setzen
4. Neon-Verbindungszeichenfolge eintragen, z. B.:

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST/neondb?sslmode=require
```

5. Variable nur für Production aktivieren. Für Preview die separate PREVIEW_DATABASE_URL wie oben beschrieben setzen.
6. Deployment neu starten

Wichtig: Fuer Neon sollte die URL `sslmode=require` enthalten.

### Migrationen ausfuehren

Vor oder waehrend des Deployments muessen die Prisma-Migrationen gegen Neon ausgefuehrt werden:

```bash
npx prisma migrate deploy
```

Auf Vercel kann der Build Command zum ersten Livegang so gesetzt werden:

```bash
npx prisma migrate deploy && npm run build
```

Alternativ koennen Migrationen manuell oder per CI ausgefuehrt werden. Danach reicht als Build Command:

```bash
npm run build
```

### Beispieldaten einspielen

Die vier Tennisplaetze und Beispielwerte koennen einmalig eingespielt werden:

```bash
npm run db:seed
```

Das Seed-Skript schreibt:

- Platz 1
- Platz 2
- Platz 3
- Platz 4
- Standard-Einstellungen
- Admin-Benutzer aus `ADMIN_EMAILS`

## Befehle

Lokal:

```bash
npm install
npx prisma generate
npx prisma migrate dev
npm run db:seed
npm run dev
```

Production-Build:

```bash
npm run lint
npx tsc --noEmit
npx prisma generate
npm run build
npm run start
```

Auf Vercel/Server sollte vorher oder im Build die produktive Datenbank migriert werden:

```bash
npx prisma migrate deploy
npm run build
npm run start
```

## ENV-Variablen

Pflicht fuer Produktion:

```env
APP_URL=https://buchung.tveuropabad-marbach.de
NEXT_PUBLIC_APP_URL=https://buchung.tveuropabad-marbach.de
AUTH_SECRET=ein-langer-zufaelliger-geheimer-wert
ADMIN_EMAILS=admin@beispiel.de,vorstand@beispiel.de
DATABASE_URL=...
NEXT_PUBLIC_CLUB_NAME="TV Europabad Marbach"
CRON_SECRET=ein-weiterer-langer-zufaelliger-geheimer-wert
```

Fuer Neon/Vercel:

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST/neondb?sslmode=require
```

PayPal Sandbox fuer Testzahlungen:

```env
PAYPAL_ENVIRONMENT=sandbox
PAYPAL_CLIENT_ID=...
PAYPAL_CLIENT_SECRET=...
PAYPAL_WEBHOOK_ID=...
```

Fuer den Livebetrieb werden Zugangsdaten einer separaten Live-App verwendet:

```env
PAYPAL_ENVIRONMENT=live
PAYPAL_CLIENT_ID=...
PAYPAL_CLIENT_SECRET=...
PAYPAL_WEBHOOK_ID=...
```

Bei iFrame-Einbettung:

```env
EMBEDDED_COOKIE_MODE=true
```

## WordPress-Anbindung

Empfohlen bleibt die stabile Subdomain-Variante:

```text
WordPress-Menüpunkt "Platz buchen" -> https://buchung.tveuropabad-marbach.de
```

Ein iFrame ist nur optional und weniger robust. Mögliche Probleme:

- Cookies und Session Handling im eingebetteten Kontext
- `SameSite`-Cookie-Verhalten je nach Browser
- Mobile Höhe und Scrollverhalten im WordPress-Layout
- PayPal Checkout sollte besser außerhalb eines iFrames laufen
- CORS/CSP- oder Hosting-Header können Einbettung blockieren

Die App setzt Session-Cookies standardmäßig mit `SameSite=Lax`; in Production werden Cookies sicher (`Secure`) gesetzt. Für iFrame-Tests kann `EMBEDDED_COOKIE_MODE=true` genutzt werden, stabiler ist aber der direkte Link auf die Subdomain.

## PayPal und Zahlungsstatus

Für Entwicklung und Abnahmetests wird die PayPal Sandbox genutzt:

```env
PAYPAL_ENVIRONMENT=sandbox
PAYPAL_CLIENT_ID=...
PAYPAL_CLIENT_SECRET=...
PAYPAL_WEBHOOK_ID=...
```

Für den Livebetrieb:

```env
PAYPAL_ENVIRONMENT=live
PAYPAL_CLIENT_ID=...
PAYPAL_CLIENT_SECRET=...
PAYPAL_WEBHOOK_ID=...
APP_URL=https://buchung.tveuropabad-marbach.de
```

PayPal Webhook in der jeweiligen Sandbox- bzw. Live-App konfigurieren:

```text
https://buchung.tveuropabad-marbach.de/api/payments/paypal-webhook
```

Zu abonnierende Ereignisse: `CHECKOUT.ORDER.APPROVED`, `CHECKOUT.ORDER.VOIDED`, `PAYMENT.CAPTURE.COMPLETED` und `PAYMENT.CAPTURE.DENIED`. Die im Dashboard angezeigte Webhook-ID muss zur jeweiligen App passen. Externe Buchungen bleiben zunächst `PENDING` und werden erst nach serverseitig geprüftem Capture auf `CONFIRMED` gesetzt. Abgelaufene oder fehlgeschlagene Zahlungen geben den Slot frei; verspätete Zahlungen werden automatisch zurückerstattet.

## Rate Limiting

Die sensiblen Endpunkte nutzen einen gemeinsamen, PostgreSQL-basierten Anfrageschutz:

- Login
- Registrierung
- Passwort vergessen
- Passwort zurücksetzen
- Gastbuchung und Gaststornierung

Abgelaufene Zaehler werden im taeglichen Wartungslauf entfernt.

## E-Mail-Versand mit Resend

Die App nutzt Resend fuer:

- Passwort-zuruecksetzen-E-Mails
- Admin-Benachrichtigung bei neuer Registrierung
- Gast-Buchungsbestaetigungen und Erinnerungen

Einrichtung:

1. Resend-Account erstellen
2. API-Key erzeugen
3. Absenderdomain verifizieren oder einen erlaubten Absender konfigurieren
4. In Vercel unter Settings / Environment Variables setzen:

```env
RESEND_API_KEY=re_...
EMAIL_FROM="TV Europabad Marbach <noreply@deine-domain.de>"
ADMIN_EMAILS=admin@beispiel.de,vorstand@beispiel.de
NEXT_PUBLIC_APP_URL=https://buchung.tveuropabad-marbach.de
```

Danach in Vercel ein neues Deployment ausloesen.

## Taeglicher Wartungslauf

`vercel.json` plant den geschuetzten Endpunkt `/api/cron/daily-maintenance` taeglich um 05:15 UTC ein. Er erledigt folgende Arbeiten:

- abgelaufene vorlaeufige Buchungen freigeben
- fehlgeschlagene Bestaetigungs-E-Mails erneut versuchen
- an bevorstehende Gastbuchungen erinnern
- Gastdaten nach der im Adminbereich festgelegten Aufbewahrungsfrist anonymisieren
- abgelaufene Rate-Limit-Eintraege entfernen

In Vercel muss dafuer ein langer Zufallswert als `CRON_SECRET` gesetzt werden. Der Endpunkt akzeptiert ausschliesslich `Authorization: Bearer <CRON_SECRET>`.

## Manuelle Produktionspruefungen

- Vollstaendige Vereinsangaben im Impressum juristisch pruefen und ergaenzen.
- Datenschutzerklaerung und Buchungsbedingungen vom Verein freigeben lassen.
- Neon-Backups beziehungsweise Point-in-Time-Recovery im gebuchten Tarif kontrollieren.
- In Vercel Benachrichtigungen fuer fehlgeschlagene Deployments und Funktionsfehler aktivieren.
- Die Subdomain im DNS einrichten und danach `APP_URL` sowie `NEXT_PUBLIC_APP_URL` aktualisieren.

Hinweise:

- `ADMIN_EMAILS` kann mehrere kommagetrennte E-Mail-Adressen enthalten.
- Wenn `RESEND_API_KEY` oder `EMAIL_FROM` fehlen, bricht eine Registrierung nicht ab.
- In Development wird die geplante E-Mail in der Konsole angezeigt.
- In Production wird nur gewarnt, wenn der E-Mail-Versand nicht konfiguriert ist.

## Datenbank

Das Projekt ist auf PostgreSQL konfiguriert und damit passend fuer Neon/Vercel:

```prisma
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
```

Ein reiner SQLite-Betrieb ist fuer Vercel nicht geeignet, weil Vercel serverlos arbeitet und kein persistentes lokales Datenbankfile garantiert. Neon PostgreSQL ist die passende Alternative.

Falls lokal weiterhin ohne Neon entwickelt werden soll, wird eine lokale PostgreSQL-Datenbank benoetigt. Einfacher ist es, lokal ebenfalls eine Neon-Branch-URL in `.env` zu setzen.

Achtung: Wenn in der lokalen `.env` noch `DATABASE_URL="file:./dev.db"` steht, schlagen Prisma- und API-Aufrufe nach der PostgreSQL-Umstellung fehl. Ersetze diesen Wert durch die Neon-URL oder eine lokale PostgreSQL-URL.

## Statischer Export

**Nicht moeglich fuer diese App, ohne wesentliche Funktionen zu verlieren.**

Grund:

- API-Routes werden gebraucht
- Datenbankzugriffe werden gebraucht
- Login/Session wird gebraucht
- PayPal/Webhook wird gebraucht
- Buchungen muessen serverseitig geprueft und gespeichert werden

Es gibt daher keinen empfohlenen FTP-Upload-Ordner wie `out/` oder `dist/`.

## nuLiga-Import und Datenschutz

Im Adminbereich gibt es eine One-Click-Funktion **nuLiga-Daten importieren**. Sie liest öffentlich erreichbare Mannschafts- und Spielerinformationen für den Verein von:

```text
https://htv.liga.nu/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/clubPools?club=24835
```

Technisch wichtig:

- Der Import läuft serverseitig über `/api/admin/nuliga/import`.
- Die Route ist nur für Admins nutzbar.
- Importierte Spieler werden als `TeamPlayer` gespeichert.
- Ein App-Nutzer kann über `UserTeamPlayer` mit mehreren nuLiga-Spielerprofilen verknüpft werden, falls eine Person in mehreren Mannschaften spielt.
- Ein importierter nuLiga-Spieler ist noch kein bestätigter App-Nutzer.
- Registrierte Nutzer können im Adminbereich manuell mit einem nuLiga-Spieler verknüpft werden.
- Die Mitgliedsfreigabe bleibt eine bewusste Admin-Aktion.
- Ein Namens-Treffer wird nur als möglicher Treffer angezeigt und schaltet niemanden automatisch frei.

Datenschutz-Hinweis:

- Die Daten stammen aus öffentlich erreichbaren Mannschaftsmeldungen.
- Der Import dient der internen Vereinsverwaltung, Mannschaftszuordnung und Mitgliedsprüfung.
- Es werden keine Passwörter, Tokens oder Zahlungsdaten importiert.
- Eine datenschutzrechtliche Prüfung und passende Information der Mitglieder bleibt Aufgabe des Vereins.

Für Vercel/Neon müssen nach dieser Erweiterung die Migrationen erneut gegen die Produktionsdatenbank ausgeführt werden:

```bash
npx prisma migrate deploy
```

## Vertragsstatus und Schlüsselverwaltung

Die Mitgliederverwaltung enthält interne Verwaltungsfelder für:

- Vertragsstatus/Mitgliedschaftsart
- Vertragsbeginn und Vertragsende
- Jahresbeitrag und Arbeitsstunden
- interne Vertragsnotiz
- Schlüsselstatus, Schlüsselart, Ausgabe- und Rückgabedatum
- interne Schlüsselnotiz

Abgebildete Mitgliedschaftsarten:

- Vollmitglied: 120 EUR, 6 Arbeitsstunden
- Familienmitglied: 60 EUR
- Passivmitglied: 25 EUR
- Jugend bis 18 Jahre: 50 EUR
- Saisonkarte: 95 EUR, nur für 1 Jahr möglich
- Noch nicht festgelegt

Datenschutz-Hinweise:

- Vertrags- und Schlüsselstatus sind interne Verwaltungsdaten.
- Zugriff erfolgt nur im Adminbereich.
- Diese Daten werden normalen Mitgliedern oder Gastspielern nicht angezeigt.
- Es werden keine Bankdaten, IBANs, SEPA-Mandate oder Zahlungsdaten aus dem Aufnahmeantrag gespeichert.
- Der Verein sollte die Speicherung und Aufbewahrungsfristen dieser Verwaltungsdaten datenschutzrechtlich prüfen.

## CSV-Import und CSV-Export

Der Adminbereich bietet CSV-Funktionen für die Mitgliederverwaltung:

- Mitglieder exportieren
- CSV-Vorlage herunterladen
- Mitglieder importieren mit Vorschau und Bestätigung

Sicherheits- und Datenschutzregeln:

- CSV-Import und CSV-Export sind nur für Admins verfügbar.
- CSV-Dateien werden serverseitig geparst, aber nicht dauerhaft gespeichert.
- Der Export enthält personenbezogene Verwaltungsdaten und muss vertraulich behandelt werden.
- Nicht exportiert werden Passwort-Hashes, Reset-Tokens, Sessions, technische Secrets, PayPal-Zahlungs-IDs, Bankdaten, SEPA-Daten, IBAN oder BIC.
- Neue per CSV importierte Nutzer erhalten kein Passwort. Sie können später über „Passwort vergessen“ ein Passwort setzen.
- Adminrechte aus CSV werden nicht automatisch übernommen; Adminrechte sollten manuell vergeben werden.
- Normale Nutzer sehen keine internen Vertrags-, Schlüssel- oder Adminnotizen.

## nuLiga-Spieltage und Platzsperren

Der Adminbereich kann zusätzlich zu Mannschaften und Spielern öffentlich erreichbare nuLiga-Spielpläne importieren.

- Quelle: `https://htv.liga.nu/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/clubTeams?club=24835`
- Importiert werden Mannschaft, Saison, Datum, Uhrzeit, Heimteam, Auswärtsteam, Gegner, Heimspielstatus, Gruppe/Liga und Quell-URL.
- Heimspiele des TV Europabad Marbach werden als vorgeschlagene Platzsperren markiert.
- Admins können vorgeschlagene Heimspiel-Sperren einzeln oder gesammelt erstellen.
- Bestehende Buchungen werden nicht automatisch gelöscht oder überschrieben. Wenn im betroffenen Zeitraum Buchungen vorhanden sind, wird keine Sperre erstellt und der Termin muss geprüft werden.
- Sperrregeln wie Dauer, Standard-Startzeit, Plätze und Pufferzeiten werden im Adminbereich unter „Preise & Zeiten“ gepflegt.
- Der Verein sollte importierte Sperren vor Veröffentlichung prüfen, besonders bei MSG- oder uneindeutigen Heimspiel-Zuordnungen.

## Production-Check vom 2026-05-03

Ausgefuehrt:

```bash
npx prisma generate
npm run build
```

Ergebnis:

- Prisma-Schema ist PostgreSQL-kompatibel
- Prisma Client wurde generiert
- Production-Build wurde mit PostgreSQL-`DATABASE_URL` geprueft
- Fuer lokale Builds muss `DATABASE_URL` auf eine PostgreSQL-Verbindungszeichenfolge zeigen
- Keine Debug-`console.log`-Ausgaben im Frontend gefunden

Hinweis:

- Prisma meldet aktuell eine Warnung, dass `package.json#prisma` in Prisma 7 entfernt wird. Das blockiert den Build nicht, sollte aber vor einem spaeteren Prisma-7-Upgrade auf eine `prisma.config.ts` umgestellt werden.

## Offene Punkte vor Livegang

- Neon-Zugänge in Vercel für Production und Preview getrennt wie oben beschrieben setzen
- PostgreSQL-Migrationen gegen Neon ausfuehren
- Seed-Daten fuer die vier Plaetze einmalig einspielen, falls die Datenbank leer ist
- PayPal-Live-App anlegen und echte Live-Zugangsdaten setzen
- PayPal-Webhook auf `https://buchung.tveuropabad-marbach.de/api/payments/paypal-webhook` konfigurieren und dessen ID speichern
- `AUTH_SECRET` als langen Zufallswert setzen
- Admin-E-Mail-Adressen final setzen
- Backups fuer Datenbank einrichten
- Datenschutz/Impressum/AGB bzw. Buchungsbedingungen auf der Vereinsseite abstimmen
- Mailversand und E-Mail-Verifizierung für die Produktionsdomain prüfen

## Schlussfolgerung

FTP in WordPress moeglich? **Nein, nicht fuer die echte Buchungsapp.**  
Empfohlene Variante: **Variante B - separate Subdomain.**  
iFrame moeglich? **Ja, aber nur als Einbettung einer separat laufenden App.**  
Node.js-Server benoetigt? **Ja.**

## Quellen

- Next.js Static Exports: https://nextjs.org/docs/app/guides/static-exports
- Next.js Self-Hosting: https://nextjs.org/docs/app/guides/self-hosting
- WordPress Custom HTML Block: https://wordpress.org/documentation/article/custom-html-block/

## Vereinszentrale

Unter /verein?bereich=Zentrale können berechtigte Vereinsrollen die Beitragsordnung pflegen und fehlende Beitragskonten nach Vorschau anlegen. Der Einzelbetrag hat Vorrang. Arbeitsersatzgebühren werden separat ausgewiesen. Die Kassenübersicht ist eine interne Übersicht nach Beitragsjahr. HTV-Datei und SEPA-Sammeldatei vor Weitergabe auf Vollständigkeit bzw. mit dem Bankprogramm prüfen. Die Anwendung übermittelt diese Dateien nicht.

CLUB_ADMIN_MFA=true verlangt bei der ersten Anmeldung ein persönliches Gerät zur Passkey-Einrichtung. Anschließend unter Profil einen zweiten Passkey auf einem unabhängigen Gerät hinzufügen. Bei Verlust aller Schlüssel ist eine manuelle Identitätsprüfung und Rücksetzung durch den technischen Betreiber nötig.

CLUB_CHECKIN_GRACE_MINUTES leer lassen, solange die Check-in-Pflicht nicht kommuniziert und die Anlage nicht besetzt ist. Bei Aktivierung werden laufende kostenlose Mitgliederbuchungen ohne Check-in nach der Frist beim nächsten Kalenderabruf freigegeben. Keine rückwirkende Aktivierung während des Spielbetriebs. CLUB_DUES_REMINDERS=true aktiviert monatliche Erinnerungen im täglichen Lauf. Keine automatische Bankeinreichung.

Der lokale macOS-Dienst de.marbach.tve.club-backup führt scripts/club-backup.mjs täglich um 04:35 Uhr im angemeldeten Benutzerkonto aus. Arbeitsverzeichnis, Node, Projektabhängigkeiten und .env mit DATABASE_URL müssen verfügbar sein. Ergebnisse liegen in ~/Library/Application Support/TVE-Backup. Die Anwendungstabellen werden in einem konsistenten Leselauf über Neon exportiert und verschlüsselt. Jede Sicherung wird vor Freigabe mit PGlite geprüft. Die Datei backup.key muss unabhängig vom Rechner sicher verwahrt werden. Eine Sicherung erneut mit node scripts/club-backup.mjs /Pfad/zur/Datei.tve prüfen. Dieser Befehl stellt ausschließlich in einer temporären Datenbank wieder her. Kein Ersatz für extern gesicherte Schlüssel, offsite Kopien oder vollständige PostgreSQL-Backups inklusive Rollen. Aufbewahrung und Speicherbedarf überwachen.

### Vereinsleben und Betrieb

Die Funktionen verwenden ClubEntry, ClubRecord und AuthChallenge ab Migration 20261213000200. Eine weitere Migration ist nicht nötig. Der Tageslauf protokolliert seinen Zustand, bereinigt alte Einträge und sendet Geburtstagsgrüße bei aktivierter Profiloption. Die Spielstände trägt die sportliche Leitung in der Zentrale ein. Bei geöffneter Zentrale wird eine laufende Auslosung alle 30 Sekunden aktualisiert.

Administratoren können unter Profil mit dem aktuellen Passwort einen Ersatzcode erzeugen. Getrennt vom Passkey aufbewahren. Beim Einlösen werden Passwort und Code benötigt. Der Code wird bereits beim Start der Neueinrichtung verbraucht. Alte Passkeys werden erst nach erfolgreicher Registrierung ersetzt. Ein zweiter Passkey bleibt sinnvoll.

Optional in der lokalen .env CLUB_BACKUP_DIR auf einen bestehenden geschützten Ordner setzen. Der Sicherungslauf prüft auch die externe Kopie durch Wiederherstellung. Schlüssel separat sichern. Archive werden nicht automatisch gelöscht. Die Synchronisation des Zielordners ist unabhängig vom Kopiertest zu prüfen.

Der lokale Dienst de.marbach.tve.monitor startet scripts/availability-monitor.mjs alle fünf Minuten bei angemeldetem Mac-Benutzer. Er prüft die Buchungsseite, Datenbank und Alter der Sicherungen. Bei Statusänderungen erscheint eine macOS-Mitteilung, sofern erlaubt. Der letzte Zustand steht in ~/Library/Application Support/TVE-Backup/monitor.txt.
