import { createHmac } from "node:crypto";
import { prisma } from "./prisma";
import { sendClubMail } from "./email";
import * as webpush from "web-push";
export const publicKinds = [
  "Termin",
  "Arbeitseinsatz",
  "Turnier",
  "Meisterschaft",
  "Spielersuche",
  "Wartung",
  "Rangliste",
  "Platzhinweis",
];
export function cardCode(
  id: string,
  day = new Date().toISOString().slice(0, 10),
) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw Error("AUTH_SECRET fehlt");
  return createHmac("sha256", secret)
    .update("club-card:" + id + ":" + day)
    .digest("hex")
    .slice(0, 32);
}
export function localClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Berlin",
    dateStyle: "short",
    timeStyle: "medium",
  }).format(now);
  return new Date(parts.replace(" ", "T") + "Z");
}
export function eligibleEndpoint(value: string) {
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      !u.port &&
      !u.username &&
      !u.password &&
      [
        "fcm.googleapis.com",
        "updates.push.services.mozilla.com",
        "web.push.apple.com",
        "notify.windows.com",
      ].some((host) => u.hostname === host || u.hostname.endsWith("." + host))
    );
  } catch {
    return false;
  }
}
export async function notifyMember(
  userId: string,
  title: string,
  text: string,
  key: string,
) {
  const member = await prisma.user.findFirst({
    where: {
      id: userId,
      isActive: true,
      archivedAt: null,
      lifecycleStatus: "ACTIVE",
    },
    select: { email: true, subscriptions: true },
  });
  if (!member) return;
  const {
    VAPID_PRIVATE_KEY: privateKey,
    NEXT_PUBLIC_VAPID_KEY: publicKey,
    VAPID_CONTACT: subject,
  } = process.env;
  await sendClubMail(member.email, title, text, key);
  if (privateKey && publicKey && subject)
    await Promise.allSettled(
      member.subscriptions
        .filter((d) => eligibleEndpoint(d.endpoint))
        .map(async (d) => {
          try {
            await webpush.sendNotification(
              {
                endpoint: d.endpoint,
                keys: { auth: d.auth, p256dh: d.p256dh },
              },
              title,
              {
                vapidDetails: { subject, publicKey, privateKey },
                timeout: 5000,
              },
            );
          } catch (error) {
            if (
              [404, 410].includes((error as { statusCode: number }).statusCode)
            )
              await prisma.pushDevice.deleteMany({
                where: { endpoint: d.endpoint, userId },
              });
          }
        }),
    );
}
export async function clubMaintenance(hours: number) {
  const now = localClock();
  const bookings = await prisma.booking.findMany({
    where: {
      userId: { not: null },
      status: "CONFIRMED",
      reminderEmailSentAt: null,
      startTime: { gt: now, lte: new Date(+now + hours * 3600000) },
    },
    include: { court: true },
    take: 60,
  });
  for (const b of bookings) {
    try {
      await notifyMember(
        b.userId!,
        "Erinnerung an deine Buchung",
        b.court.name +
          " · " +
          b.startTime.toISOString().slice(0, 16).replace("T", " ") +
          " Uhr",
        "booking-" + b.id,
      );
      await prisma.booking.updateMany({
        where: { id: b.id, reminderEmailSentAt: null },
        data: { reminderEmailSentAt: new Date() },
      });
    } catch {
      console.warn("Buchungserinnerung ausstehend");
    }
  }
  await checkWaitingList();
  await processClubTasks(now);
}
export async function checkWaitingList(place?: number) {
  const now = localClock();
  const waits = await prisma.clubEntry.findMany({
    where: {
      kind: "Warteliste",
      state: "OPEN",
      starts: { gt: now },
      ...(place ? { ref: { startsWith: place + "/" } } : {}),
    },
    take: 100,
  });
  for (const w of waits) {
    const courtId = Number(w.ref.split("/")[0]),
      start = w.starts!,
      end = new Date(+start + w.minutes * 60000);
    const free = await prisma.court.findFirst({
      where: {
        id: courtId,
        isActive: true,
        blocks: { none: { startTime: { lt: end }, endTime: { gt: start } } },
        bookings: {
          none: {
            startTime: { lt: end },
            endTime: { gt: start },
            OR: [
              { status: "CONFIRMED" },
              { status: "PENDING", expiresAt: { gt: new Date() } },
            ],
          },
        },
      },
    });
    if (free)
      try {
        await notifyMember(
          w.userId,
          "Platz wieder frei",
          w.title + " ist wieder verfügbar. Bitte buche den Platz in der App.",
          "wait-" + w.id,
        );
        await prisma.clubEntry.updateMany({
          where: { id: w.id },
          data: { state: "SENT" },
        });
      } catch {
        console.warn("Warteliste ausstehend");
      }
  }
}
async function processClubTasks(now: Date) {
  if (process.env.CLUB_DUES_REMINDERS === "true") {
    const fees = await prisma.memberContribution.findMany({
      where: {
        isExempt: false,
        dueDate: { lt: new Date() },
        status: { not: "PAID" },
      },
      take: 100,
    });
    for (const f of fees) {
      const ref = f.id + "/" + now.toISOString().slice(0, 7);
      if (
        f.amountDueCents <= f.amountPaidCents ||
        (await prisma.clubEntry.findFirst({
          where: { kind: "Beitragshinweis", ref },
        }))
      )
        continue;
      try {
        await notifyMember(
          f.userId,
          "Mitgliedsbeitrag " + f.year,
          "Bitte prüfe deinen noch offenen Vereinsbeitrag im Mitgliederbereich.",
          "fee-" + ref,
        );
        await prisma.clubEntry.create({
          data: {
            kind: "Beitragshinweis",
            ref,
            userId: f.userId,
            title: "Beitrag " + f.year,
          },
        });
      } catch {
        console.warn("Beitragshinweis ausstehend");
      }
    }
  }
  await prisma.clubEntry.deleteMany({
    where: { kind: "Warteliste", starts: { lt: now } },
  });
  if (process.env.CLUB_AUTO_BLOCKS === "true") {
    const { createBlocksForProposedMatches } = await import("./nuliga-matches");
    await createBlocksForProposedMatches();
  }
}
