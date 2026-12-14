import type { Game } from "@/lib/games";
import { after } from "next/server";
import { z } from "zod";
import { requireSession, isVerifiedMember } from "@/lib/session";
import { handleRoute, jsonError } from "@/lib/http";
import { checkWaitingList, localClock } from "@/lib/club";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { parseBookingInput } from "@/lib/time";
import {
  assertCourtCanBeBooked,
  createSlotsForBooking,
  releaseExpiredPendingBookings,
} from "@/lib/bookings";
import { courtQuote } from "@/lib/court-options";
export async function POST(request: Request) {
  return handleRoute(async () => {
    const s = await requireSession();
    if (!isVerifiedMember(s)) return jsonError("Nur für Mitglieder.", 403);
    const input = z
      .object({
        id: z.string(),
        date: z.iso.date(),
        startTime: z.string().regex(/^\d\d:\d\d$/),
        courtId: z.number().int(),
        version: z.iso.datetime(),
      })
      .safeParse(await request.json().catch(() => null));
    if (!input.success) return jsonError("Bitte Termin prüfen.");
    const b = input.data,
      settings = await getSettings();
    const old = await prisma
      .$transaction(
        async (tx) => {
          const row = await tx.booking.findFirst({
            where: {
              id: b.id,
              userId: s.id,
              updatedAt: new Date(b.version),
              status: "CONFIRMED",
              paymentStatus: "NOT_REQUIRED",
              totalAmountCents: 0,
              checkedInAt: null,
              lighting: false,
              rackets: 0,
            },
            include: { court: true },
          });
          if (!row) return null;
          const target = await tx.court.findUniqueOrThrow({
            where: { id: b.courtId },
          });
          const now = +localClock(),
            p = parseBookingInput(
              { ...b, durationMinutes: row.durationMinutes },
              settings,
            );
          if (
            +row.startTime <= now ||
            +row.startTime - now <
              settings.cancellationDeadlineHours * 3600000 ||
            +p.start <= now ||
            +p.start > now + 86400000 * settings.maxAdvanceBookingDaysMember ||
            target.sport !== row.court.sport ||
            courtQuote(
              target,
              0,
              row.durationMinutes,
              p.startMinutes - settings.openingHour * 60,
              true,
              0,
              false,
            ) !== 0
          )
            throw Error();
          await releaseExpiredPendingBookings(tx);
          await assertCourtCanBeBooked(tx, b.courtId, p.start, p.end, b.id);
          const match = await tx.clubRecord.findUnique({
            where: { kind_key: { kind: "game", key: b.id } },
          });
          const joined = (match?.value as Game | undefined)?.joined ?? [];
          if (match) await tx.clubRecord.delete({ where: { id: match.id } });
          await tx.bookingSlot.deleteMany({ where: { bookingId: b.id } });
          await tx.booking.update({
            where: { id: b.id, updatedAt: row.updatedAt },
            data: {
              courtId: b.courtId,
              startTime: p.start,
              endTime: p.end,
              players: row.players.filter((pid) => !joined.includes(pid)),
              reminderEmailSentAt: null,
            },
          });
          await createSlotsForBooking(tx, b.id, b.courtId, p.slotStarts);
          await tx.auditLog.create({
            data: {
              actorUserId: s.id,
              entityType: "Booking",
              entityId: b.id,
              action: "MOVED",
              details: {
                from: row.startTime.toISOString(),
                court: row.courtId,
                to: p.start.toISOString(),
                target: b.courtId,
              },
            },
          });
          return row.courtId;
        },
        { isolationLevel: "Serializable" },
      )
      .catch(() => null);
    if (old === null)
      return jsonError(
        "Umbuchung nicht möglich. Bitte Belegung und Fristen prüfen. Die Änderung wurde nicht gespeichert.",
        409,
      );
    after(() => checkWaitingList(old));
    return Response.json({ ok: true });
  });
}
