import { requirePermission } from "@/lib/session";
import { handleRoute } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
export async function GET(request: Request) {
  return handleRoute(async () => {
    const admin = await requirePermission("admin.access");
    const finance = hasPermission(admin.role, "members.finance");
    const members = hasPermission(admin.role, "members.write");
    const year =
      new Date().getUTCFullYear() -
      (new URL(request.url).searchParams.get("previous") === "1" ? 1 : 0);
    const start = new Date(Date.UTC(year, 0, 1)),
      end = new Date(Date.UTC(year + 1, 0, 1));
    const [users, bookings, courts, settings, fees] = await Promise.all([
      prisma.user.findMany({
        where: { membershipType: "MEMBER", membershipStatus: "VERIFIED" },
        select: {
          workHoursRequired: true,
          workHoursDone: true,
          joinedAt: true,
          createdAt: true,
          leftAt: true,
          birthDate: members,
          birthYear: members,
          isActive: true,
          name: members,
        },
      }),
      prisma.booking.findMany({
        where: {
          startTime: { gte: start, lt: end },
          status: { in: ["CONFIRMED", "CANCELLED"] },
        },
        select: {
          bookingCode: true,
          courtId: true,
          startTime: true,
          durationMinutes: true,
          status: true,
          paymentStatus: true,
          totalAmountCents: true,
          noShow: true,
        },
      }),
      prisma.court.findMany(),
      prisma.settings.findUniqueOrThrow({ where: { id: "default" } }),
      finance
        ? prisma.memberContribution.findMany({
            where: { year, isExempt: false },
            select: { amountDueCents: true, amountPaidCents: true },
          })
        : [],
    ]);
    const active = bookings.filter((b) => b.status === "CONFIRMED");
    const months = Array.from(
      { length: 12 },
      (_, i) => new Date(Date.UTC(year, i + 1, 1)),
    );
    const hours = Array.from(
      { length: settings.closingHour - settings.openingHour },
      (_, i) => i + settings.openingHour,
    );
    const series: Record<string, number[]> = {
      Gastbuchungen: months.map(
        (_, i) =>
          active.filter((b) => b.bookingCode && b.startTime.getUTCMonth() === i)
            .length,
      ),
      "Bestätigte Buchungen": months.map(
        (_, i) => active.filter((b) => b.startTime.getUTCMonth() === i).length,
      ),
      "Mitglieder zum Monatsende": months.map(
        (d) =>
          users.filter(
            (u) =>
              (u.joinedAt ?? u.createdAt) < d && (!u.leftAt || u.leftAt >= d),
          ).length,
      ),
      "Stornierungen (%)": months.map((_, i) => {
        const all = bookings.filter((b) => b.startTime.getUTCMonth() === i);
        return Math.round(
          (100 * all.filter((b) => b.status === "CANCELLED").length) /
            (all.length || 1),
        );
      }),
    };
    if (finance)
      series["Bezahlte Buchungen (€)"] = months.map(
        (_, i) =>
          active.reduce(
            (a, b) =>
              a +
              (b.startTime.getUTCMonth() === i && b.paymentStatus === "PAID"
                ? b.totalAmountCents
                : 0),
            0,
          ) / 100,
      );
    if (finance)
      series["Gastumsatz (€)"] = months.map(
        (_, i) =>
          active
            .filter(
              (b) =>
                b.bookingCode &&
                b.paymentStatus === "PAID" &&
                b.startTime.getUTCMonth() === i,
            )
            .reduce((sum, b) => sum + b.totalAmountCents, 0) / 100,
      );
    const days = Array(7).fill(0);
    for (let d = +start; d < +end; d += 86400000)
      days[(new Date(d).getUTCDay() + 6) % 7]++;
    const heat = days.map(() => hours.map(() => 0));
    for (const b of active) {
      const day = (b.startTime.getUTCDay() + 6) % 7;
      const from = b.startTime.getUTCHours() * 60 + b.startTime.getUTCMinutes();
      hours.forEach((h, i) => {
        heat[day][i] += Math.max(
          0,
          Math.min(h * 60 + 60, from + b.durationMinutes) -
            Math.max(h * 60, from),
        );
      });
    }
    const birthdays = members
      ? users
          .flatMap((u) =>
            u.birthDate && u.isActive
              ? [{ name: u.name, date: u.birthDate.toISOString().slice(5, 10) }]
              : [],
          )
          .sort((a, b) => a.date.localeCompare(b.date))
      : [];
    const pending = members
      ? await prisma.user.count({
          where: {
            isActive: true,
            archivedAt: null,
            membershipStatus: "PENDING",
          },
        })
      : null;
    const required = users
      .filter((u) => u.isActive && u.workHoursRequired)
      .reduce((sum, u) => sum + (u.workHoursRequired || 0), 0);
    const done = users
      .filter((u) => u.isActive && u.workHoursRequired)
      .reduce(
        (sum, u) => sum + Math.min(u.workHoursDone, u.workHoursRequired || 0),
        0,
      );
    const daily = (
      await prisma.clubRecord.findUnique({
        where: { kind_key: { kind: "monitor", key: "daily" } },
      })
    )?.value as { time: string; ok: boolean } | undefined;
    return Response.json({
      pending,
      fulfillment:
        required && members ? Math.round((done * 100) / required) : null,
      daily,
      year,
      series,
      hours,
      heat: heat.map((row, d) =>
        row.map((v) =>
          Math.round((v * 100) / (days[d] * 60 * Math.max(courts.length, 1))),
        ),
      ),
      courts: courts
        .map((c) => ({
          name: c.name,
          count: active.filter((b) => b.courtId === c.id).length,
        }))
        .sort((a, b) => b.count - a.count),
      birthdays,
      ages: members
        ? [0, 18, 30, 50, 65].map(
            (min, i) =>
              users.filter((u) => {
                const age = u.birthDate
                  ? year - u.birthDate.getUTCFullYear()
                  : u.birthYear
                    ? year - u.birthYear
                    : -1;
                return (
                  u.isActive && age >= min && age < [18, 30, 50, 65, 200][i]
                );
              }).length,
          )
        : [],
      missing: active.filter((b) => b.noShow).length,
      open: finance
        ? fees.reduce(
            (sum, f) => sum + Math.max(0, f.amountDueCents - f.amountPaidCents),
            0,
          ) / 100
        : null,
    });
  });
}
