import { prisma as db } from "@/lib/prisma";
import { isVerifiedMember, requireSession } from "@/lib/session";
import { verified } from "@/lib/operations";
import { localClock } from "@/lib/club";
import { jsonError, handleRoute } from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  changeGame,
  fit,
  badges,
  levels,
  windows,
  type Game,
  type Profile,
} from "@/lib/games";
import { z } from "zod";
const member = { ...verified, passwordHash: { not: null } };
const allowed = {
  status: "CONFIRMED",
  paymentStatus: "NOT_REQUIRED",
  totalAmountCents: 0,
  archivedAt: null,
  user: member,
};
const stamp = (b: { courtId: number; startTime: Date; endTime: Date }) =>
  [b.courtId, +b.startTime, +b.endTime].join("/");
const denied = () => jsonError("Nur für bestätigte Mitglieder.", 403);
const conflict = () =>
  jsonError(
    "Das Spiel hat sich geändert oder die Plätze sind vergeben. Bitte prüfe die aktuelle Liste.",
    409,
  );
const key = (kind: string, key: string) => ({ kind_key: { kind, key } });
export async function GET() {
  return handleRoute(async () => {
    const s = await requireSession();
    if (!isVerifiedMember(s)) return denied();
    const now = localClock(),
      year = now.getUTCFullYear();
    const [members, records, upcoming, past] = await Promise.all([
      db.user.findMany({ where: member, select: { id: true, name: true } }),
      db.clubRecord.findMany({
        where: { kind: { in: ["game", "playProfile"] } },
        select: { kind: true, key: true, value: true },
      }),
      db.booking.findMany({
        where: { ...allowed, startTime: { gt: now } },
        orderBy: { startTime: "asc" },
        select: {
          id: true,
          userId: true,
          players: true,
          courtId: true,
          court: { select: { name: true } },
          startTime: true,
          endTime: true,
        },
      }),
      db.booking.findMany({
        where: {
          ...allowed,
          noShow: false,
          startTime: { gte: new Date(Date.UTC(year, 0, 1)) },
          endTime: { lte: now },
        },
        select: {
          userId: true,
          players: true,
          checkedInAt: true,
          durationMinutes: true,
          startTime: true,
        },
      }),
    ]);
    const names = new Map(members.map((p) => [p.id, p.name]));
    const profiles = new Map(
      records
        .filter((r) => r.kind === "playProfile" && names.has(r.key))
        .map((r) => [r.key, r.value as Profile]),
    );
    const games = new Map(
      records
        .filter((r) => r.kind === "game")
        .map((r) => [r.key, r.value as Game]),
    );
    const mine = profiles.get(s.id);
    const matches = upcoming.flatMap((b) => {
      const record = games.get(b.id),
        owner = b.userId!,
        own = owner === s.id;
      const g = record?.stamp === stamp(b) ? record : null;
      const invited = !!g?.pending.includes(s.id),
        joined = !!g?.joined.includes(s.id) && b.players.includes(s.id);
      const size = g?.size ?? 4,
        free = size - 1 - b.players.length - (g?.pending.length ?? 0);
      if (
        !own &&
        !invited &&
        !joined &&
        (!g?.open || free <= 0 || b.players.includes(s.id))
      )
        return [];
      return [
        {
          id: b.id,
          stamp: stamp(b),
          court: b.court.name,
          start: b.startTime,
          end: b.endTime,
          own,
          host: names.get(owner),
          invited,
          joined,
          open: !!g?.open,
          size,
          free,
          level: profiles.get(owner)?.visible
            ? profiles.get(owner)?.level
            : null,
          players: own ? b.players : [],
          pending: own ? (g?.pending ?? []) : [],
          declined: own ? (g?.declined ?? []) : [],
        },
      ];
    });
    const stats = past.filter(
      (b) => b.userId === s.id || b.players.includes(s.id),
    );
    const counts = new Map<string, Set<string>>();
    for (const b of past)
      if (b.checkedInAt && b.userId) {
        const days = counts.get(b.userId) ?? new Set<string>();
        days.add(b.startTime.toISOString().slice(0, 10));
        counts.set(b.userId, days);
      }
    const count = counts.get(s.id)?.size ?? 0;
    const ranking = [...profiles]
      .filter(([id, p]) => p.ranked && counts.has(id))
      .map(([id]) => ({
        name: names.get(id),
        points: counts.get(id)!.size * 10,
      }))
      .sort((a, b) => b.points - a.points);
    const partners = mine
      ? [...profiles]
          .filter(([id, p]) => id !== s.id && p.visible)
          .map(([id, p]) => ({
            id,
            name: names.get(id),
            level: p.level,
            ...fit(mine, p),
          }))
          .filter((p) => p.score)
          .sort((a, b) => b.score - a.score)
          .slice(0, 8)
      : [];
    return Response.json(
      {
        year,
        matches,
        partners,
        ranking,
        profile: mine
          ? { ...mine, goal: mine.year === year ? mine.goal : 0 }
          : null,
        stats: {
          points: count * 10,
          badges: badges(count),
          minutes: stats.reduce((n, b) => n + b.durationMinutes, 0),
          games: stats.length,
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("profile"),
    level: z
      .number()
      .int()
      .min(0)
      .max(levels.length - 1),
    times: z
      .array(
        z
          .number()
          .int()
          .min(0)
          .max(windows.length - 1),
      )
      .min(1)
      .max(windows.length),
    visible: z.boolean(),
    ranked: z.boolean(),
    goal: z.number().int().min(0).max(1000),
  }),
  z.object({ action: z.literal("delete") }),
  z.object({
    action: z.enum([
      "open",
      "close",
      "invite",
      "retract",
      "accept",
      "decline",
      "join",
      "leave",
    ]),
    id: z.string().max(100),
    stamp: z.string().max(100),
    target: z.string().max(100).default(""),
    size: z.union([z.literal(2), z.literal(4)]).default(4),
  }),
]);
export async function POST(req: Request) {
  return handleRoute(async () => {
    const s = await requireSession();
    if (!isVerifiedMember(s)) return denied();
    if ((await checkRateLimit("games:" + s.id, 60)).limited)
      return jsonError("Bitte kurz warten.", 429);
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success)
      return jsonError("Bitte Spielstärke, Zeiten und Eingaben prüfen.");
    const b = parsed.data;
    if (b.action === "profile") {
      const value = {
        level: b.level,
        times: [...new Set(b.times)],
        goal: b.goal,
        visible: b.visible,
        ranked: b.ranked,
        year: localClock().getUTCFullYear(),
      };
      await db.clubRecord.upsert({
        where: key("playProfile", s.id),
        create: { kind: "playProfile", key: s.id, value },
        update: { value },
      });
    } else if (b.action === "delete") {
      await db.clubRecord.deleteMany({
        where: { kind: "playProfile", key: s.id },
      });
    } else {
      const result = await db
        .$transaction(
          async (tx) => {
            const row = await tx.booking.findFirst({
              where: { ...allowed, id: b.id, startTime: { gt: localClock() } },
              select: {
                id: true,
                userId: true,
                players: true,
                startTime: true,
                endTime: true,
                courtId: true,
              },
            });
            if (!row?.userId || stamp(row) !== b.stamp) return false;
            const where = key("game", b.id);
            const current = (await tx.clubRecord.findUnique({ where }))
              ?.value as Game | undefined;
            const g =
              current?.stamp === b.stamp
                ? current
                : {
                    stamp: b.stamp,
                    open: false,
                    size: 4,
                    pending: [],
                    declined: [],
                    joined: [],
                  };
            const next = changeGame(
              g,
              row.players,
              row.userId,
              s.id,
              b.action,
              b.target,
              b.size,
            );
            if (!next) return false;
            if (
              b.action === "invite" &&
              !(await tx.user.findFirst({
                where: { ...member, id: b.target },
                select: { id: true },
              }))
            )
              return false;
            if (b.action === "join" || b.action === "accept") {
              const overlap = await tx.booking.findFirst({
                where: {
                  status: "CONFIRMED",
                  startTime: { lt: row.endTime },
                  endTime: { gt: row.startTime },
                  OR: [{ userId: s.id }, { players: { has: s.id } }],
                },
                select: { id: true },
              });
              if (overlap) return false;
            }
            if (next.players !== row.players)
              await tx.booking.update({
                where: { id: b.id },
                data: { players: next.players },
              });
            await tx.clubRecord.upsert({
              where,
              create: { kind: "game", key: b.id, value: next.game },
              update: { value: next.game },
            });
            return true;
          },
          { isolationLevel: "Serializable" },
        )
        .catch((e) => {
          if (["P2034", "P2002"].includes(e.code)) return false;
          throw e;
        });
      if (!result) return conflict();
    }
    return Response.json({ ok: true });
  });
}
