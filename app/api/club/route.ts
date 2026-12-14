import type {Game} from "@/lib/games";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma as db } from "@/lib/prisma";
import { requireSession, isVerifiedMember } from "@/lib/session";
import { handleRoute, jsonError } from "@/lib/http";
import {
  cardCode,
  eligibleEndpoint,
  publicKinds,
  localClock,
  notifyMember,
} from "@/lib/club";
import { writeAuditLog } from "@/lib/audit";
import { checkRateLimit } from "@/lib/rate-limit";
import { z } from "zod";
import { assertCourtCanBeBooked } from "@/lib/bookings";
import { parseBookingInput } from "@/lib/time";
import { getSettings } from "@/lib/settings";
import { sendClubMail } from "@/lib/email";
import { createBookingCalendarFile } from "@/lib/calendar";
import QRCode from "qrcode";

const person = { id: true, name: true };
const active = {
  passwordHash:{not:null},
  isActive: true,
  lifecycleStatus: "ACTIVE",
  archivedAt: null,
  membershipType: "MEMBER",
  membershipStatus: "VERIFIED",
};
const denied = () => jsonError("Keine Berechtigung.", 403);
const invalid = () => jsonError("Eingaben oder Termin prüfen.", 400);
export async function GET(req: NextRequest) {
  return handleRoute(async () => {
    const s = await requireSession(),
      id = s.id,
      member = isVerifiedMember(s),
      manage = s.permissions.includes("members.write"),
      courts = s.permissions.includes("courts.manage"),
      sports = s.permissions.includes("members.sports");
    const params = req.nextUrl.searchParams;
    if (params.has("file")) {
      const file = await db.clubEntry.findUnique({
        where: { id: params.get("file")! },
      });
      if (
        !file?.attachment ||
        !(file.userId === id || (file.kind === "Schaden" ? courts : manage))
      )
        return denied();
      await writeAuditLog({
        actorUserId: id,
        action: "CLUB_FILE_READ",
        entityType: "ClubEntry",
        entityId: file.id,
        request: req,
      });
      return new Response(new Uint8Array(file.attachment), {
        headers: {
          "Content-Type":
            file.kind === "Schaden" ? "image/jpeg" : "application/pdf",
          "Content-Disposition":
            "attachment; filename=" +
            (file.kind === "Schaden" ? "schaden.jpg" : "dokument.pdf"),
          "Cache-Control": "private, no-store",
        },
      });
    }
    if (params.has("calendar")) {
      const b = await db.booking.findFirst({
        where: {
          id: params.get("calendar")!,
          OR: [{ userId: id }, ...(member ? [{ players: { has: id } }] : [])],
          status: "CONFIRMED",
        },
        include: { court: true },
      });
      if (!b) return denied();
      const ics = createBookingCalendarFile({
        bookingCode: b.id,
        courtName: b.court.name,
        startTime: b.startTime,
        endTime: b.endTime,
      }).replace(/(DTSTART|DTEND):([0-9T]+)Z/g, "$1;TZID=Europe/Berlin:$2");
      return new Response(ics, {
        headers: {
          "Content-Type": "text/calendar",
          "Content-Disposition": "attachment; filename=platz.ics",
          "Cache-Control": "private, no-store",
        },
      });
    }
    const now = localClock();
    const [profile, entries, bookings, people, matches, places, attendance] =
      await Promise.all([
        db.user.findUniqueOrThrow({
          where: { id },
          select: {
            phoneNumber: true,
            street: true,
            postalCode: true,
            city: true,
            workHoursDone: true,
            workHoursRequired: true,
            contributions: {
              select: {
                year: true,
                amountDueCents: true,
                amountPaidCents: true,
                isExempt: true,
              },
            },
            passkeys: { select: { createdAt: true } },
            keyAssignments: {
              select: { keyType: true, issuedAt: true, returnedAt: true },
            },
          },
        }),
        db.clubEntry.findMany({
          where: {
            OR: [
              { userId: id,kind:{notIn:["Gruppe","Teilnahme","Foto","Clubhaus","Hilfe","Helferdienst","Sponsor","Sorgeberechtigung"]} },
              { ref: id, kind: { in: ["Forderung", "Familie"] } },
              ...(member || sports || courts
                ? [{ kind: { in: publicKinds } }]
                : []),
              ...(manage
                ? [
                    {
                      kind: {
                        in: [
                          "Antrag",
                          "Kündigung",
                          "Familie",
                          "Dokument",
                          "Anmeldung",
                          "Übergabe",
                        ],
                      },
                    },
                  ]
                : []),
              ...(courts ? [{ kind: { in: ["Schaden", "Anmeldung"] } }] : []),
              ...(sports
                ? [{ kind: { in: ["Spieltag", "Forderung", "Anmeldung", "Meldung", "Ergebnis"] } }]
                : []),
            ],
          },
          select: {
            id: true,
            kind: true,
            title: true,
            note: true,
            starts: true,
            minutes: true,
            ref: true,
            state: true,
            user: { select: person },
          },
          orderBy: { createdAt: "desc" },
          take: 400,
        }),
        db.booking.findMany({
          where: {
            OR: [{ userId: id }, ...(member ? [{ players: { has: id } }] : [])],
            status: "CONFIRMED",
            endTime: { gt: now },
          },
          select: {
            id: true,
            startTime: true,
            endTime: true,
            checkedInAt: true,
            players: true,
            user: { select: person },
            court: { select: { name: true } },
          },
          orderBy: { startTime: "asc" },
        }),
        member || manage || sports
          ? db.user.findMany({
              where: active,
              select: person,
              orderBy: { name: "asc" },
            })
          : [],
        member || sports
          ? db.teamMatch.findMany({
              where: { startTime: { gt: now } },
              select: {
                id: true,
                startTime: true,
                homeTeam: true,
                awayTeam: true,
                isHomeMatch: true,
              },
              orderBy: { startTime: "asc" },
              take: 100,
            })
          : [],
        db.court.findMany({
          orderBy: { id: "asc" },
          include: {
            blocks: {
              where: { startTime: { lte: now }, endTime: { gt: now } },
              select: { title: true, endTime: true },
            },
            bookings: {
              where: {
                status: "CONFIRMED",
                startTime: { lte: now },
                endTime: { gt: now },
              },
              select: { endTime: true },
            },
          },
        }),
        s.permissions.includes("bookings.manage")
          ? db.booking.findMany({
              where: {
                status: "CONFIRMED",
                userId: { not: null },
                startTime: {
                  gte: new Date(+now - 14 * 86400000),
                  lte: new Date(+now + 1800000),
                },
              },
              select: {
                id: true,
                user: { select: person },
                court: { select: { name: true } },
                startTime: true,
                endTime: true,
                noShow: true,
                checkedInAt: true,
              },
              orderBy: { startTime: "desc" },
              take: 150,
            })
          : [],
      ]);
    const pendingGames=member?(await db.clubRecord.findMany({where:{kind:"game",value:{path:["pending"],array_contains:[id]}},select:{key:true,value:true}})).filter(x=>(x.value as Game).pending.includes(id)):[]
    const invitations=pendingGames.length?await db.booking.count({where:{id:{in:pendingGames.map(r=>r.key)},status:"CONFIRMED",startTime:{gt:now},archivedAt:null,paymentStatus:"NOT_REQUIRED",user:active}}):0
    const card = member
      ? await QRCode.toDataURL(
          req.nextUrl.origin + "/verein?check=" + id + "." + cardCode(id),
          { margin: 2, width: 200 },
        )
      : null;
    return Response.json(
      {
        s,
        profile,
        entries,
        bookings,
        people,
        matches,
        places,
        attendance,
        card,invitations,
        member,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
const input = z
  .object({
    action: z.string(),
    ref: z.string().max(200).default(""),
    title: z.string().trim().max(120).default(""),
    note: z.string().trim().max(1200).default(""),
    date: z.string().max(20).default(""),
    minutes: z.coerce.number().int().min(0).max(1440).default(0),
    state: z.string().max(30).default(""),
    file: z.string().max(2800000).optional(),
  })
  .passthrough();
export async function POST(req: NextRequest) {
  return handleRoute(async () => {
    const s = await requireSession(),
      id = s.id,
      member = isVerifiedMember(s),
      manage = s.permissions.includes("members.write"),
      courts = s.permissions.includes("courts.manage"),
      sports = s.permissions.includes("members.sports"),
      book = s.permissions.includes("bookings.manage");
    if ((await checkRateLimit("club:" + id, 100)).limited)
      return jsonError("Bitte später erneut versuchen.", 429);
    const parsed = input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return invalid();
    const b = parsed.data,
      { action, ref, title, note, minutes, state } = b;
    const now = localClock(),
      starts = b.date ? new Date(b.date + "Z") : null;
    if (starts && !Number.isFinite(+starts)) return invalid();
    const ok = (message = "Gespeichert.") => Response.json({ message });
    const log = async (entityId: string) =>
      writeAuditLog({
        actorUserId: id,
        action: "CLUB_" + action,
        entityType: "ClubEntry",
        entityId,
        request: req,
      });
    if (action === "unsubscribe" && typeof b.endpoint === "string") {
      await db.pushDevice.deleteMany({
        where: { userId: id, endpoint: b.endpoint },
      });
      return ok();
    }
    if (action === "push") {
      const key = z
        .object({ auth: z.string().max(100), p256dh: z.string().max(200) })
        .safeParse(b.keys);
      if (
        !key.success ||
        typeof b.endpoint !== "string" ||
        b.endpoint.length > 1600 ||
        !eligibleEndpoint(b.endpoint)
      )
        return invalid();
      await db.pushDevice.upsert({
        where: { endpoint: b.endpoint },
        create: { endpoint: b.endpoint, userId: id, ...key.data },
        update: { userId: id, ...key.data },
      });
      return ok();
    }
    if (action === "Profil") {
      const profile = z
        .object({
          phoneNumber: z.string().trim().max(40),
          street: z.string().trim().max(100),
          postalCode: z.string().trim().max(12),
          city: z.string().trim().max(80),
        })
        .safeParse(b);
      if (!profile.success) return invalid();
      await db.user.update({ where: { id }, data: profile.data });
      await log(id);
      return ok();
    }
    if (action === "Löschen") {
      const item = await db.clubEntry.findUnique({ where: { id: ref } });
      if (
        !item ||
        item.userId !== id ||
        ![
          "Warteliste",
          "Favorit",
          "Lieblingsplatz",
          "Spielersuche",
          "Anmeldung",
          "Forderung",
          "Familie",
        ].includes(item.kind) ||
        item.state === "CREDITED"
      )
        return denied();
      if(item.kind==="Anmeldung"&&await db.clubRecord.findUnique({where:{kind_key:{kind:"bracket",key:item.ref}}}))return invalid();
      await db.clubEntry.deleteMany({
        where: { id: ref, userId: id, state: { not: "CREDITED" } },
      });
      await log(ref);
      return ok("Entfernt.");
    }
    if (action === "Check-in" || action === "Fehltermin") {
      if (!book) return denied();
      const booking = await db.booking.findFirst({
        where: { id: ref, status: "CONFIRMED" },
      });
      if (!booking?.userId) return invalid();
      if (action === "Check-in") {
        if (
          +booking.startTime > +now + 1800000 ||
          booking.endTime < now ||
          note !== cardCode(booking.userId)
        )
          return invalid();
        await db.booking.update({
          where: { id: ref,status:"CONFIRMED" },
          data: { checkedInAt: new Date(), noShow: false },
        });
      } else {
        if (booking.endTime > now || booking.checkedInAt) return invalid();
        await db.booking.update({
          where: { id: ref },
          data: { noShow: state === "YES" },
        });
      }
      await log(ref);
      return ok();
    }
    if (action === "Gutschrift") {
      if (!manage && !courts) return denied();
      const result = await db.$transaction(async (tx) => {
        const entry = await tx.clubEntry.findFirst({
          where: { id: ref, kind: "Anmeldung", state: "YES" },
        });
        if (!entry) return false;
        const work = await tx.clubEntry.findFirst({
          where: {
            id: entry.ref,
            kind: "Arbeitseinsatz",
            starts: { lte: now },
          },
        });
        if (
          !work?.minutes ||
          !work.starts ||
          +work.starts + work.minutes * 60000 > +now ||
          s.id === entry.userId
        )
          return false;
        if (
          !(
            await tx.clubEntry.updateMany({
              where: { id: ref, state: "YES" },
              data: { state: "CREDITED" },
            })
          ).count
        )
          return false;
        await tx.memberWorkHour.create({
          data: {
            userId: entry.userId,
            minutes: work.minutes,
            activity: work.title,
            performedAt: work.starts,
            createdById: id,
          },
        });
        const sum = await tx.memberWorkHour.aggregate({
          where: { userId: entry.userId },
          _sum: { minutes: true },
        });
        await tx.user.update({
          where: { id: entry.userId },
          data: {
            workHoursDone: Math.max(
              0,
              Math.round((sum._sum.minutes || 0) / 60),
            ),
          },
        });
        return true;
      });
      if (!result) return invalid();
      await log(ref);
      return ok("Arbeitszeit gutgeschrieben.");
    }
    if (action === "Regensperre") {
      if (!courts || minutes < 15 || minutes > 720) return invalid();
      const end = new Date(+now + minutes * 60000);
      const places = await db.court.findMany({ where: { isActive: true } });
      const affected = await db.booking.findMany({
        where: {
          courtId: { in: places.map((c) => c.id) },
          status: "CONFIRMED",
          startTime: { lt: end },
          endTime: { gt: now },
        },
        select: { userId: true, guestEmail: true, id: true },
      });
      await db.courtBlock.createMany({
        data: places.map((c) => ({
          courtId: c.id,
          startTime: now,
          endTime: end,
          title: "Regensperre",
        })),
      });
      await log(id);
      const alerts = await Promise.allSettled(
        affected.map((a) => {
          const message =
            "Die Anlage ist wegen Regen bis " +
            end.toISOString().slice(0, 16).replace("T", " ") +
            " Uhr gesperrt. Bitte kontaktiere den Verein zur Umbuchung.";
          return a.userId
            ? notifyMember(
                a.userId,
                "Regensperre",
                message,
                "rain-" + a.id + "-" + now.getTime(),
              )
            : a.guestEmail
              ? sendClubMail(a.guestEmail, "Regensperre", message)
              : Promise.resolve();
        }),
      );
      return ok(
        "Anlage gesperrt. Betroffene Buchungen: " +
          affected.length +
          ". Versandfehler: " +
          alerts.filter((a) => a.status === "rejected").length +
          ". Bestehende Buchungen bitte prüfen.",
      );
    }
    if (action === "Platz") {
      if (!courts) return denied();
      const values = z
        .object({
          sport: z.enum(["TENNIS", "PADEL"]),
          hourlyRateCents: z.coerce.number().int().min(0).max(100000),
          lightCents: z.coerce.number().int().min(0).max(100000),
          rentalCents: z.coerce.number().int().min(0).max(100000),
          slotMinutes: z.coerce.number().int().min(15).max(120),
        })
        .safeParse(b);
      if (!values.success || !title) return invalid();
      const settings = await getSettings();
      if (values.data.slotMinutes % settings.slotDurationMinutes)
        return invalid();
      const data = { name: title, ...values.data };
      const place = ref
        ? await db.court.update({ where: { id: Number(ref) }, data })
        : await db.court.create({ data: { ...data, isActive: false } });
      await log(String(place.id));
      return ok(
        ref
          ? "Platz aktualisiert."
          : "Platz angelegt. Freigabe über die Platzverwaltung.",
      );
    }
    if (action === "Serie" || action === "Platzpflege") {
      if (!book || (action==="Platzpflege"&&!courts) || !starts || starts <= now || !minutes || !title)
        return invalid();
      const count = Number(b.count);
      if (!Number.isInteger(count) || count < (action==="Serie"?2:1) || count > 26) return invalid();
      const settings = await getSettings();
      try {
        await db.$transaction(
          async (tx) => {
            for (let i = 0; i < count; i++) {
              const date = new Date(+starts + i * 604800000).toISOString();
              const parsed = parseBookingInput(
                {
                  date: date.slice(0, 10),
                  startTime: date.slice(11, 16),
                  durationMinutes: minutes,
                },
                settings,
              );
              await assertCourtCanBeBooked(
                tx,
                Number(ref),
                parsed.start,
                parsed.end,
              );
              await tx.courtBlock.create({
                data: {
                  courtId: Number(ref),
                  title,
                  startTime: parsed.start,
                  endTime: parsed.end,
                  reason: action==="Serie"?"Trainingsserie":"Platzpflege",
                },
              });
            }
          },
          { isolationLevel: "Serializable" },
        );
      } catch {
        return jsonError(
          "Serie nicht angelegt. Zeiten und Platzbelegung prüfen.",
          409,
        );
      }
      await log(ref);
      return ok("Zeiten gesperrt.");
    }
    return handleEntry();
    async function handleEntry(): Promise<Response> {
      let userId = id,
        target = ref || randomUUID(),
        label = title,
        entryState = "OPEN",
        attachment: Buffer<ArrayBuffer> | undefined;
      if (action === "Zurückziehen") {
        if (!sports) return denied();
        const result=await db.clubEntry.updateMany({where:{id:ref,kind:{in:["Meldung","Ergebnis"]},state:"OPEN"},data:{state:"DONE"}});
        if (!result.count) return invalid();
        await log(ref);
        return ok("Beitrag zurückgezogen.");
      }
      if (action === "Status") {
        const item = await db.clubEntry.findUnique({ where: { id: ref } });
        if (!item) return invalid();
        if (item.kind === "Familie" || item.kind === "Forderung") {
          if (item.ref !== id || !["YES", "NO"].includes(state))
            return denied();
        } else if (
          !(
            (item.kind === "Schaden" && courts) ||
            (["Antrag", "Kündigung"].includes(item.kind) && manage)
          ) ||
          !["DONE", "OPEN"].includes(state)
        )
          return denied();
        await db.clubEntry.update({ where: { id: ref }, data: { state } });
        await log(ref);
        return ok();
      }
      if (action === "Spieltag" || action === "Anmeldung") {
        if (!member || !["YES", "NO"].includes(state)) return denied();
        const event =
          action === "Spieltag"
            ? await db.teamMatch.findFirst({
                where: { id: ref, startTime: { gt: now } },
                select: { homeTeam: true, awayTeam: true },
              })
            : null;
        const match =
          action === "Anmeldung"
            ? await db.clubEntry.findFirst({
                where: {
                  id: ref,
                  kind: {
                    in: [
                      "Arbeitseinsatz",
                      "Termin",
                      "Meisterschaft",
                      "Turnier",
                    ],
                  },
                  starts: { gt: now },
                },
              })
            : null;
        if (!event && !match) return invalid();
        if(match&&await db.clubRecord.findUnique({where:{kind_key:{kind:"bracket",key:ref}}}))return jsonError("Bereits ausgelost. Bitte die Turnierleitung kontaktieren.",409);
        label = event ? event.homeTeam + " – " + event.awayTeam : match!.title;
        entryState = state;
      } else if (action === "Warteliste") {
        if (!member || !starts || starts <= now || !minutes) return invalid();
        const court = await db.court.findFirst({
          where: { id: Number(ref), isActive: true },
        });
        if (!court) return invalid();
        const settings = await getSettings();
        if (
          +starts > +now + settings.maxAdvanceBookingDaysMember * 86400000 ||
          minutes > settings.maxBookingDurationMinutes ||
          minutes % settings.slotDurationMinutes ||
          starts.getUTCHours() < settings.openingHour ||
          starts.getUTCHours() * 60 + starts.getUTCMinutes() + minutes >
            settings.closingHour * 60 ||
          starts.getUTCMinutes() % settings.slotDurationMinutes
        )
          return invalid();
        target = ref + "/" + starts.toISOString() + "/" + minutes;
        label = court.name + " · " + b.date.replace("T", " ");
      } else if (
        ["Familie", "Forderung", "Favorit", "Rangliste"].includes(action)
      ) {
        if (action === "Rangliste" ? !sports : !member || ref === id)
          return denied();
        const other = await db.user.findFirst({
          where: { id: ref, ...active },
          select: person,
        });
        if (!other) return invalid();
        label = other.name;
        if (action === "Rangliste" && !minutes) return invalid();
      } else if (action === "Lieblingsplatz") {
        const place = await db.court.findUnique({ where: { id: Number(ref) } });
        if (!place) return invalid();
        label = place.name;
      } else if (action === "Antrag") {
        if (member) return invalid();
        target = id;
        label = "Mitgliedsantrag";
        await db.$transaction(async (tx) => {
          const changed = await tx.user.updateMany({
            where: {
              id,
              OR: [
                { membershipType: "EXTERNAL" },
                { membershipStatus: "PENDING" },
              ],
            },
            data: { membershipType: "MEMBER", membershipStatus: "PENDING" },
          });
          if (!changed.count)
            throw new Response("Status hat sich geändert.", { status: 409 });
          await tx.clubEntry.upsert({
            where: { kind_userId_ref: { kind: action, userId: id, ref: id } },
            create: { kind: action, userId: id, ref: id, title: label, note },
            update: { note, state: "OPEN" },
          });
        });
        await log(id);
        return ok("Antrag gespeichert.");
      } else if (action === "Kündigung") {
        if (!member || !starts || starts < now) return invalid();
        target = id;
        label = "Kündigungswunsch";
        const rule=(await db.clubRecord.findUnique({where:{kind_key:{kind:"config",key:"notice"}}}))?.value as {days:number}|undefined;
        if(rule&&+starts<+new Date(now.toISOString().slice(0,10))+rule.days*86400000)label+=" · Frist prüfen";
      } else if (
        action === "Schaden" ||
        action === "Dokument" ||
        action === "Übergabe"
      ) {
        if (action !== "Schaden") {
          if (!manage || !(await db.user.findUnique({ where: { id: ref } })))
            return denied();
          userId = ref;
        }
        if (action === "Schaden" && !member) return denied();
        if (action !== "Übergabe") {
          if (!b.file) return invalid();
          attachment = Buffer.from(b.file, "base64");
          if (
            attachment.length > 2000000 ||
            !(action === "Schaden"
              ? attachment[0] === 255 && attachment[1] === 216
              : attachment.subarray(0, 5).toString() === "%PDF-")
          )
            return invalid();
        }
        target = randomUUID();
      } else if (action==="Meldung" || action==="Ergebnis") {
        if(!sports) return denied();
        if(!title || starts || ref || minutes) return invalid();
        target=randomUUID();
      } else if (action === "Spielersuche") {
        if (!member) return denied();
        target = id;
      } else if (["Termin", "Turnier", "Meisterschaft"].includes(action)) {
        if (!sports || !starts || starts <= now) return denied();
      } else if (
        ["Wartung", "Arbeitseinsatz", "Platzhinweis"].includes(action)
      ) {
        if (!courts || !starts || starts <= now || !minutes) return invalid();
      } else return invalid();
      if (!label) return invalid();
      if (
        action === "Anmeldung" &&
        (await db.clubEntry.findFirst({
          where: { kind: action, userId, ref: target, state: "CREDITED" },
        }))
      )
        return denied();
      const data = {
        title: label,
        note,
        starts,
        minutes,
        state: entryState,
        attachment,
      };
      if (action === "Anmeldung") {
        await db.$transaction(async (tx) => {
          await tx.clubEntry.createMany({
            data: [{ kind: action, userId, ref: target, ...data }],
            skipDuplicates: true,
          });
          await tx.clubEntry.updateMany({
            where: {
              kind: action,
              userId,
              ref: target,
              state: { not: "CREDITED" },
            },
            data: { state: entryState },
          });
        });
        await log(target);
        return ok();
      }
      const saved = await db.clubEntry.upsert({
        where: { kind_userId_ref: { kind: action, userId, ref: target } },
        create: { kind: action, userId, ref: target, ...data },
        update: data,
      });
      await log(saved.id);
      return ok();
    }
  });
}
