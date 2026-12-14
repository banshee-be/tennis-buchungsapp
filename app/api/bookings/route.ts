import {repeatDate} from "@/lib/games";
import {localClock} from "@/lib/club";
import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import {
  assertCourtCanBeBooked,
  bookingInclude,
  createSlotsForBooking,
  deletePendingBookingHold,
  releaseExpiredPendingBookings,
  serializeBooking
} from "@/lib/bookings";
import { handleRoute, jsonError } from "@/lib/http";
import { createBookingCode } from "@/lib/guest-bookings";
import { createCheckoutForBooking } from "@/lib/payments";
import { prisma } from "@/lib/prisma";
import {getSettings} from "@/lib/settings";
import {courtQuote} from "@/lib/court-options";
import { isAccountActive, isVerifiedMember, requireSession } from "@/lib/session";
import { parseBookingInput } from "@/lib/time";
import { hasPermission } from "@/lib/permissions";

export async function GET() {
  return handleRoute(async () => {
    const session = await requireSession();
    await releaseExpiredPendingBookings(prisma);

    const bookings = await prisma.booking.findMany({
      where: { userId: session.id },
      include: bookingInclude(),
      orderBy: { startTime: "desc" }
    });
    const settings = await getSettings();
    const now = Date.now();

    return NextResponse.json({
      bookings: bookings.map((booking) => {
        const serialized = serializeBooking(booking);
        const canCancel =
          booking.status !== "CANCELLED" &&
          booking.startTime.getTime() > now &&
          booking.startTime.getTime() - now >= settings.cancellationDeadlineHours * 60 * 60_000;
        const cancellationUnavailableReason =
          booking.status === "CANCELLED"
            ? null
            : booking.startTime.getTime() <= now
              ? "Vergangene Buchungen können nicht storniert werden."
              : canCancel
                ? null
                : "Stornierung nicht mehr möglich.";

        return { ...serialized, canManageGame:isVerifiedMember(session)&&booking.paymentStatus==="NOT_REQUIRED"&&!booking.totalAmountCents&&!booking.archivedAt, canMove:canCancel&&isVerifiedMember(session)&&booking.paymentStatus==="NOT_REQUIRED"&&!booking.checkedInAt&&!booking.totalAmountCents, canCancel, cancellationUnavailableReason };
      })
    });
  });
}

export async function POST(request: NextRequest) {
  return handleRoute(async () => {
    const session = await requireSession();
    const body = (await request.json().catch(() => null)) as
      | { repeatId?:string;courtId?: number; date?: string; startTime?: string; durationMinutes?: number; players?:string[]; rackets?:number; lighting?:boolean }
      | null;

    if (!body?.courtId || !body.date || !body.startTime || !body.durationMinutes) {
      return jsonError("Bitte Platz, Datum, Uhrzeit und Dauer auswählen.");
    }

    const settings = await getSettings();
    const parsed = parseBookingInput(
      {
        date: body.date,
        startTime: body.startTime,
        durationMinutes: Number(body.durationMinutes)
      },
      settings
    );
    const user = await prisma.user.findUnique({ where: { id: session.id } });

    if (!user || !isAccountActive(user)) {
      return jsonError("Bitte melden Sie sich erneut an.", 401);
    }

    const isMember = isVerifiedMember(user);
    if(body.repeatId!==undefined){
      if(!isMember||typeof body.repeatId!=="string")return jsonError("Nur eigene Mitgliederbuchungen sind wiederholbar.",403)
      if(body.players?.length||body.lighting||body.rackets||!Number.isInteger(body.courtId))return jsonError("Wiederholung nur ohne Mitspieler und Extras möglich.")
      const source=await prisma.booking.findFirst({where:{id:body.repeatId,userId:user.id,courtId:body.courtId,durationMinutes:parsed.durationMinutes,status:"CONFIRMED",paymentStatus:"NOT_REQUIRED",archivedAt:null,totalAmountCents:0}})
      if(!source||source.startTime.toISOString().slice(11,16)!==body.startTime||repeatDate(source.startTime.toISOString(),localClock().toISOString())!==body.date)return jsonError("Termin hat sich geändert. Bitte neu laden.",409)
      if(await prisma.booking.findFirst({where:{status:"CONFIRMED",startTime:{lt:parsed.end},endTime:{gt:parsed.start},OR:[{userId:user.id},{players:{has:user.id}}]},select:{id:true}}))return jsonError("Zu dieser Zeit spielst du bereits.",409)
    }
    const court=await prisma.court.findUnique({where:{id:Number(body.courtId)}});
    if(!court)return jsonError("Platz nicht gefunden.");
    const players=body.players??[];
    if(!Array.isArray(players)||players.length>3||players.some(p=>typeof p!=="string"||p===user.id))return jsonError("Maximal drei Mitspieler auswählen.");
    if(players.length&&(!isMember||await prisma.user.count({where:{id:{in:players},passwordHash:{not:null},isActive:true,lifecycleStatus:"ACTIVE",archivedAt:null,membershipType:"MEMBER",membershipStatus:"VERIFIED"}})!==players.length))return jsonError("Mitspieler nicht verfügbar.");
    const rackets=body.rackets??0,lighting=body.lighting===true;
    const amountCents=courtQuote(court,settings.externalHourlyRateCents,parsed.durationMinutes,parsed.startMinutes-settings.openingHour*60,isMember,rackets,lighting,settings.openingHour);
    if(amountCents===null)return jsonError("Bitte Platzzeiten und Ausstattung prüfen.");
    let bookingIdForCleanup: string | null = null;
    const isAdmin = hasPermission(user.role, "bookings.manage");

    if (!isAdmin) {
      const activeBookings = await prisma.booking.count({
        where: {
          userId: user.id,
          startTime: { gt: new Date() },
          OR: [
            { status: "CONFIRMED" },
            {
              status: "PENDING",
              expiresAt: { gt: new Date() }
            }
          ]
        }
      });

      if (activeBookings >= settings.maxActiveBookingsPerUser) {
        return jsonError("Du hast die maximale Anzahl aktiver Buchungen erreicht.", 409);
      }

      const maxAdvanceDays = isMember ? settings.maxAdvanceBookingDaysMember : settings.maxAdvanceBookingDaysGuest;
      const latestAllowedStart = new Date();
      latestAllowedStart.setDate(latestAllowedStart.getDate() + maxAdvanceDays);

      if (parsed.start > latestAllowedStart) {
        return jsonError("Dieses Datum liegt außerhalb des erlaubten Buchungszeitraums.", 409);
      }
    }

    try {
      const result = await prisma.$transaction(async (tx) => {
        await releaseExpiredPendingBookings(tx);
        if(rackets&&court.racketStock!=null){
          await tx.$queryRaw`SELECT id FROM "Court" WHERE id=${court.id} FOR UPDATE`;
          const available=await tx.court.findUniqueOrThrow({where:{id:court.id}});
          const reserved=await tx.booking.aggregate({where:{courtId:court.id,startTime:{lt:parsed.end},endTime:{gt:parsed.start},status:{in:["PENDING","CONFIRMED"]}},_sum:{rackets:true}});
          if((reserved._sum.rackets??0)+rackets>(available.racketStock??0))throw new Error("Nicht genügend Leihschläger verfügbar.");
        }
        await assertCourtCanBeBooked(tx, Number(body.courtId), parsed.start, parsed.end);

        const booking = await tx.booking.create({
          data: {
            userId: user.id,
            players,lighting,rackets,
            courtId: Number(body.courtId),
            startTime: parsed.start,
            endTime: parsed.end,
            durationMinutes: parsed.durationMinutes,
            status: isMember ? "CONFIRMED" : "PENDING",
            paymentStatus: isMember ? "NOT_REQUIRED" : "PENDING",
            totalAmountCents: amountCents,
            bookingCode: isMember ? null : createBookingCode(),
            expiresAt: isMember ? null : new Date(Date.now() + 15 * 60_000)
          },
          include: bookingInclude()
        });

        await createSlotsForBooking(tx, booking.id, Number(body.courtId), parsed.slotStarts);

        const payment = isMember
          ? null
          : await tx.payment.create({
              data: {
                bookingId: booking.id,
                amountCents,
                currency: "eur",
                provider: "paypal",
                status: "PENDING"
              }
            });

        return { booking, payment };
      });

      bookingIdForCleanup = result.booking.id;

      if (isMember || !result.payment) {
        return NextResponse.json({
          booking: serializeBooking(result.booking),
          requiresPayment: false,
          message: "Buchung bestätigt."
        });
      }

      const checkout = await createCheckoutForBooking({
        booking: result.booking,
        payment: result.payment,
        customer: user,
        courtName: result.booking.court.name,
        origin: process.env.APP_URL ?? request.nextUrl.origin
      });

      await prisma.payment.update({
        where: { bookingId: result.booking.id },
        data: {
          providerSessionId: checkout.providerSessionId
        }
      });

      return NextResponse.json({
        booking: serializeBooking(result.booking),
        requiresPayment: true,
        checkoutUrl: checkout.checkoutUrl,
        message: "Bitte Zahlung abschließen."
      });
    } catch (error) {
      if (bookingIdForCleanup) {
        await prisma.$transaction((tx) => deletePendingBookingHold(tx, bookingIdForCleanup!));
      }

      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return jsonError("Dieses Zeitfenster wurde gerade von jemand anderem gebucht.", 409);
      }

      if (error instanceof Error) {
        return jsonError(error.message, 409);
      }

      throw error;
    }
  });
}
