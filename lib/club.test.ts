import { describe, it, expect } from "vitest";
import { courtQuote } from "./court-options";
import { sepaFile, validIban } from "./sepa";
import { localClock, eligibleEndpoint } from "./club";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
describe("Vereinsportal", () => {
  it("validiert die IBAN und maskiert XML-Sonderzeichen", () => {
    const iban = "DE89370400440532013000";
    expect(validIban(iban)).toBe(true);
    expect(validIban(iban.slice(0, -1) + "1")).toBe(false);
    const xml = sepaFile(
      { year: 2026, cents: 1599, name: "Test", number: null, id: "123" },
      {
        creditor: "TV & Club",
        debtor: "Test",
        creditorId: "DE98ZZZ09999999999",
        iban,
        creditorIban: iban,
        mandate: "Test",
        signed: "2020-01-01",
        due: "2099-12-01",
        sequence: "RCUR",
      },
    );
    expect(xml).toContain("TV &amp; Club");
    expect(xml).toContain("15.99");
  });
  it("berechnet Leihe und Licht nur bei passendem Zeitraster", () => {
    const court = {
      sport: "PADEL",
      hourlyRateCents: 2000,
      rentalCents: 300,
      lightCents: 150,
      slotMinutes: 60,
    };
    expect(courtQuote(court, 1800, 120, 0, false, 4, true)).toBe(5350);
    expect(courtQuote(court, 1800, 90, 0, false, 0, false)).toBeNull();
    expect(courtQuote(court, 1800, 60, 30, false, 0, false)).toBeNull();
    expect(courtQuote(court, 1800, 60, 0, true, 0, false)).toBe(0);
    expect(courtQuote(court, 1800, 60, 0, true, 1, false)).toBeNull();
  });
  it("nutzt die lokale Platzzeit im Winter und Sommer", () => {
    expect(localClock(new Date("2026-01-01T10:00:00Z")).getUTCHours()).toBe(11);
    expect(localClock(new Date("2026-07-01T10:00:00Z")).getUTCHours()).toBe(12);
  });
  it("beschränkt Push auf unterstützte Anbieter", () => {
    expect(eligibleEndpoint("https://fcm.googleapis.com/send/demo")).toBe(true);
    expect(eligibleEndpoint("https://other.invalid/demo")).toBe(false);
  });
  it("migriert eine bestehende Platzdatenbank und bewahrt die Belegung", async () => {
    const p = new PGlite();
    try {
      const migrations = readdirSync("prisma/migrations")
        .filter((f) => /^2/.test(f))
        .sort();
      for (const f of migrations) {
        if (f.endsWith("club_portal")) {
          await p.exec(
            `INSERT INTO "Court" ("id","name","updatedAt") VALUES (999,'Test',now()); INSERT INTO "Booking" ("id","courtId","startTime","endTime","durationMinutes","totalAmountCents","updatedAt") VALUES ('test',999,now(),now()+interval '1 hour',60,0,now());`,
          );
        }
        await p.exec(
          readFileSync("prisma/migrations/" + f + "/migration.sql", "utf8"),
        );
      }
      expect(
        (await p.query('SELECT "sport" FROM "Court" WHERE id=999')).rows,
      ).toEqual([{ sport: "TENNIS" }]);
      expect(
        (
          await p.query(
            'SELECT "players","noShow" FROM "Booking" WHERE id=\'test\'',
          )
        ).rows,
      ).toEqual([{ players: [], noShow: false }]);
    } finally {
      await p.close();
    }
  }, 30000);
});
