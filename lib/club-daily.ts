import { prisma as db } from "./prisma";
import { localClock } from "./club";
import { verified } from "./operations";
import { sendClubMail } from "./email";
export async function clubDaily() {
  const records = await db.clubRecord.findMany({
    where: { kind: { in: ["game", "playProfile"] } },
    select: { id: true, kind: true, key: true },
  });
  if (records.length) {
    const games = await db.booking.findMany({
      where: {
        id: { in: records.filter((r) => r.kind === "game").map((r) => r.key) },
        endTime: { gt: localClock() },
        status: "CONFIRMED",
      },
      select: { id: true },
    });
    const members = await db.user.findMany({
      where: {
        ...verified,
        id: {
          in: records.filter((r) => r.kind === "playProfile").map((r) => r.key),
        },
      },
      select: { id: true },
    });
    const live = new Set([...games, ...members].map((x) => x.id));
    await db.clubRecord.deleteMany({
      where: {
        id: { in: records.filter((r) => !live.has(r.key)).map((r) => r.id) },
      },
    });
  }
  const today = localClock().toISOString().slice(0, 10);
  await db.clubRecord.deleteMany({
    where: {
      kind: "undoHours",
      createdAt: { lt: new Date(Date.now() - 900000) },
    },
  });
  await db.clubEntry.deleteMany({
    where: {
      kind: { in: ["Clubhaus", "Helferdienst", "Hilfe", "Teilnahme"] },
      starts: { lt: new Date(+localClock() - 365 * 86400000) },
    },
  });
  const preferences = await db.clubRecord.findMany({
    where: { kind: "birthday" },
    select: { key: true },
  });
  if (!preferences.length) return;
  const members = await db.user.findMany({
    where: {
      ...verified,
      id: { in: preferences.map((p) => p.key) },
      passwordHash: { not: null },
      birthDate: { not: null },
    },
    select: { id: true, email: true, birthDate: true },
  });
  for (const m of members) {
    if (m.birthDate?.toISOString().slice(5, 10) !== today.slice(5)) continue;
    const key = "birthday-" + today + "-" + m.id;
    if (
      await db.clubRecord.findUnique({
        where: { kind_key: { kind: "greeting", key } },
      })
    )
      continue;
    await sendClubMail(
      m.email,
      "Herzlichen Glückwunsch vom TV Europabad Marbach!",
      "Alles Gute zum Geburtstag, Gesundheit und viele schöne Stunden auf dem Tennisplatz wünscht dir dein TV Europabad Marbach! Du kannst diese Grüße unter Mein Verein → Profil abbestellen.",
      key,
    );
    await db.clubRecord.upsert({
      where: { kind_key: { kind: "greeting", key } },
      create: { key, kind: "greeting", value: true },
      update: {},
    });
  }
}
