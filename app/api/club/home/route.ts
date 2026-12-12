import { readSession, isVerifiedMember } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { localClock } from "@/lib/club";
export async function GET() {
  const s = await readSession(),
    now = localClock(),
    member = s && isVerifiedMember(s);
  const select = {
    id: true,
    kind: true,
    title: true,
    note: true,
    starts: true,
  };
  const [next, events, news, scores] = await Promise.all([
    s
      ? prisma.booking.findFirst({
          where: {
            status: "CONFIRMED",
            endTime: { gt: now },
            OR: [
              { userId: s.id },
              ...(member ? [{ players: { has: s.id } }] : []),
            ],
          },
          orderBy: { startTime: "asc" },
          select: { startTime: true, court: { select: { name: true } } },
        })
      : null,
    member || s?.permissions.includes("members.sports")
      ? prisma.clubEntry.findMany({
          where: {
            kind: {
              in: ["Termin", "Turnier", "Meisterschaft", "Arbeitseinsatz"],
            },
            starts: { gt: now },
          },
          orderBy: { starts: "asc" },
          select,
          take: 3,
        })
      : [],
    ...["Meldung", "Ergebnis"].map((kind) =>
      prisma.clubEntry.findMany({
        where: { kind, state: "OPEN" },
        select,
        orderBy: { createdAt: "desc" },
        take: 3,
      }),
    ),
  ]);
  return Response.json(
    {
      name: s?.name.split(" ")[0] ?? null,
      next,
      events,
      posts: [...news, ...scores],
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
