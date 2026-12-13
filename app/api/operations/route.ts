import { prisma as db } from "@/lib/prisma";
import { requireSession, isVerifiedMember } from "@/lib/session";
import { jsonError, handleRoute } from "@/lib/http";
import { writeAuditLog } from "@/lib/audit";
import {
  charge,
  draw,
  verified,
  types,
  report,
  type Rates,
} from "@/lib/operations";
import { toCsv } from "@/lib/admin-user-csv";
import { localClock } from "@/lib/club";
import { checkRateLimit } from "@/lib/rate-limit";
import { randomUUID } from "node:crypto";
import { sendClubMail } from "@/lib/email";
import { z } from "zod";
import type { Prisma } from "@prisma/client";

const denied = () => jsonError("Keine Berechtigung.", 403);
const invalid = () =>
  jsonError("Bitte die Eingaben und den aktuellen Stand prüfen.", 400);
const rateList = async () =>
  ((
    await db.clubRecord.findUnique({
      where: { kind_key: { kind: "config", key: "fees" } },
    })
  )?.value ?? {}) as Rates;
const active = { ...verified, passwordHash: { not: null } };
const privateHeaders = { "Cache-Control": "private, no-store" };
const names = { id: true, name: true };
const keyOf = (kind: string, key: string) => ({ kind_key: { kind, key } });
const yearNow = () => localClock().getUTCFullYear();
const audience = (team: string) => ({
  ...active,
  ...(team
    ? {
        OR: [
          { teamPlayer: { teamId: team, isActive: true } },
          {
            teamPlayerLinks: {
              some: { teamPlayer: { teamId: team, isActive: true } },
            },
          },
        ],
      }
    : {}),
});
export async function GET(req: Request) {
  return handleRoute(async () => {
    const s = await requireSession(),
      can = (p: (typeof s.permissions)[number]) => s.permissions.includes(p),
      manage = can("members.write"),
      finance = can("members.finance"),
      admin = can("admin.access"),
      sports = can("members.sports"),
      member = isVerifiedMember(s);
    if (!admin && !member) return denied();
    const args = new URL(req.url).searchParams;
    if (args.has("scores"))
      return Response.json(
        await db.clubRecord.findMany({
          where: { kind: "bracket" },
          select: { id: true, value: true },
        }),
        { headers: privateHeaders },
      );
    const year = Number(args.get("year") || yearNow());
    if (!Number.isInteger(year) || year < 2000 || year > yearNow() + 1)
      return invalid();
    const month = args.get("month") || localClock().toISOString().slice(0, 7);
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) return invalid();
    const users =
      manage || finance
        ? await db.user.findMany({
            where: verified,
            orderBy: { name: "asc" },
            select: {
              ...names,
              memberNumber: true,
              birthYear: manage,
              birthDate: manage,
              registryGender: manage,
              contractType: true,
              workHoursRequired: true,
              workHoursDone: true,
              annualFeeCents: finance,
              contributions: finance
                ? {
                    where: { year },
                    select: {
                      amountDueCents: true,
                      amountPaidCents: true,
                      isExempt: true,
                    },
                  }
                : false,
            },
          })
        : [];
    const registry = manage
      ? users.map((u) => {
          const birth = u.birthDate?.getUTCFullYear() ?? u.birthYear;
          const missing = [
            !birth && "Geburtsjahr",
            !u.registryGender && "Geschlecht",
            !u.name.trim().includes(" ") && "Name",
          ]
            .filter(Boolean)
            .join(", ");
          return { name: u.name, birth, gender: u.registryGender, missing };
        })
      : [];
    if (args.has("htv")) {
      if (!manage || !can("members.export")) return denied();
      await writeAuditLog({
        actorUserId: s.id,
        action: "HTV_EXPORT",
        entityType: "User",
        request: req,
      });
      return new Response(
        "\ufeff" +
          toCsv([
            ["Name", "Geburtsjahr", "Geschlecht", "Prüfhinweis"],
            ...registry.map((u) => [u.name, u.birth, u.gender, u.missing]),
          ]),
        {
          headers: {
            ...privateHeaders,
            "Content-Disposition":
              'attachment; filename="HTV-Pruefliste-' + yearNow() + '.csv"',
            "Content-Type": "text/csv;charset=utf-8",
          },
        },
      );
    }
    const rates = finance || manage ? await rateList() : {};
    const people = users.map((u) => {
      const calc = charge(u, rates),
        fee = u.contributions?.[0];
      return {
        name: u.name,
        number: u.memberNumber,
        hours: calc.hours,
        extra: calc.extra,
        base: finance ? calc.base : null,
        due: fee ? (fee.isExempt ? 0 : fee.amountDueCents) : null,
        paid: fee?.amountPaidCents ?? 0,
      };
    });
    const kinds = [
      "post",
      "poll",
      "bracket",
      "lineup",
      ...(can("courts.manage") ? ["task"] : []),
      ...(finance ? ["cash"] : []),
    ];
    const records = await db.clubRecord.findMany({
      where: { kind: { in: kinds } },
      orderBy: { createdAt: "desc" },
    });
    const reactions = await db.clubEntry.findMany({
      where: {
        kind: { in: ["Lesebestätigung", "Stimme"] },
        ref: { in: records.map((r) => r.id) },
      },
      select: { ref: true, userId: true, state: true },
    });
    const feed = records.map((r) => {
      const a = reactions.filter((x) => x.ref === r.id);
      return {
        ...r,
        yes: a.filter((x) => x.state === "YES").length,
        no: a.filter((x) => x.state === "NO").length,
        mine: a.find((x) => x.userId === s.id)?.state,
      };
    });
    const bookings = await db.booking.findMany({
      where: {
        OR: [{ userId: s.id }, { players: { has: s.id } }],
        status: "CONFIRMED",
        startTime: {
          gte: new Date(year + "-01-01"),
          lt: new Date(year + 1 + "-01-01"),
        },
      },
      select: { durationMinutes: true, noShow: true },
    });
    const player = await db.user.findUniqueOrThrow({
      where: { id: s.id },
      select: {
        workHoursDone: true,
        workHoursRequired: true,
        teamPlayer: { select: { lk: true } },
        teamPlayerLinks: { select: { teamPlayer: { select: { lk: true } } } },
      },
    });
    const teams = manage
      ? await db.team.findMany({
          select: { ...names, season: true },
          orderBy: { name: "asc" },
        })
      : [];
    const tournaments = sports
      ? await db.clubEntry.findMany({
          where: { kind: { in: ["Turnier", "Meisterschaft"] } },
          select: { id: true, title: true, starts: true },
          orderBy: { starts: "desc" },
          take: 50,
        })
      : [];
    const previous = String(Number(month.slice(0, 4)) - 1) + month.slice(4);
    const reports = admin
      ? await Promise.all([report(month), report(previous)])
      : [];
    const notice = await db.clubRecord.findUnique({
      where: keyOf("config", "notice"),
    });
    const audit = can("settings.manage")
      ? {
          unprotected: await db.user.count({
            where: {
              role: { not: "USER" },
              isActive: true,
              passkeys: { none: {} },
            },
          }),
          retention: (await db.settings.findFirst())?.guestDataRetentionDays,
        }
      : null;
    const padel = can("courts.manage")
      ? await db.court.findMany({
          where: { sport: "PADEL" },
          select: {
            ...names,
            peakFrom: true,
            peakTo: true,
            peakRate: true,
            racketStock: true,
          },
        })
      : [];
    const tasks = admin
      ? await db.clubEntry.groupBy({
          by: ["kind"],
          where: {
            state: "OPEN",
            kind: {
              in: [
                ...(manage ? ["Antrag", "Kündigung"] : []),
                ...(can("courts.manage") ? ["Schaden"] : []),
              ],
            },
          },
          _count: true,
        })
      : [];
    const open = manage ? await db.registryReview.count() : 0;
    return Response.json(
      {
        people,
        registry,
        open,
        rates: finance ? rates : {},
        feed: feed.filter(
          (r) => r.kind !== "cash" || r.key.startsWith(year + "/"),
        ),
        teams,
        tournaments,
        reports,
        audit,
        padel,
        tasks,
        notice: notice?.value ?? null,
        stats: {
          count: bookings.length,
          minutes: bookings.reduce((n, b) => n + b.durationMinutes, 0),
          missed: bookings.filter((b) => b.noShow).length,
          lk:
            player.teamPlayer?.lk ??
            player.teamPlayerLinks.find((p) => p.teamPlayer.lk)?.teamPlayer.lk,
          remaining: Math.max(
            0,
            (player.workHoursRequired ?? 0) - player.workHoursDone,
          ),
        },
      },
      { headers: privateHeaders },
    );
  });
}

const input = z.object({
  action: z.string(),
  ref: z.string().max(120).default(""),
  title: z.string().trim().max(150).default(""),
  note: z.string().trim().max(2500).default(""),
  year: z.coerce.number().int().min(2000).max(2100).default(yearNow),
  date: z.string().date().optional(),
  amount: z.coerce.number().int().min(0).max(100000000).optional(),
  choice: z.enum(["YES", "NO"]).optional(),
  ids: z.array(z.string().max(100)).max(256).optional(),
  rates: z.record(z.string(), z.number().int().min(0).max(10000000)).optional(),
  from: z.coerce.number().int().min(0).max(23).optional(),
  to: z.coerce.number().int().min(1).max(24).optional(),
  stock: z.coerce.number().int().min(0).max(200).optional(),
  confirmed: z.boolean().optional(),
  token: z.string().uuid().optional(),
});
export async function POST(req: Request) {
  return handleRoute(async () => {
    const s = await requireSession(),
      can = (p: (typeof s.permissions)[number]) => s.permissions.includes(p),
      member = isVerifiedMember(s);
    if ((await checkRateLimit("ops/" + s.id, 80)).limited)
      return jsonError("Bitte kurz warten.", 429);
    const parsed = input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return invalid();
    const {
      action,
      ref,
      title,
      note,
      year,
      date,
      amount,
      choice,
      ids,
      rates,
      from,
      to,
      stock,
      confirmed,
      token,
    } = parsed.data;
    const done = async (message = "Gespeichert.") => {
      await writeAuditLog({
        actorUserId: s.id,
        action: "OPS_" + action,
        entityType: "ClubRecord",
        entityId: ref || null,
        request: req,
      });
      return Response.json({ message });
    };
    const put = async (
      kind: string,
      key: string,
      value: Prisma.InputJsonValue,
    ) =>
      db.clubRecord.upsert({
        where: keyOf(kind, key),
        create: { kind, key, value },
        update: { value },
      });
    if (action === "notice") {
      if (!can("members.write")) return denied();
      if (amount === undefined || amount > 730) return invalid();
      await put("config", "notice", { days: amount, note });
      return done();
    }
    if (action === "rates") {
      if (!can("members.finance")) return denied();
      if (
        !rates ||
        Object.keys(rates).some((k) => ![...types, "work"].includes(k))
      )
        return invalid();
      await put("config", "fees", rates);
      return done();
    }
    if (action === "annual") {
      if (!can("members.finance")) return denied();
      if (
        !confirmed ||
        !date ||
        !date.startsWith(year + "-") ||
        year < yearNow() ||
        year > yearNow() + 1 ||
        !rates
      )
        return invalid();
      const n = await db.$transaction(
        async (tx) => {
          const current =
            (await tx.clubRecord.findUnique({ where: keyOf("config", "fees") }))
              ?.value ?? {};
          if (
            JSON.stringify(Object.entries(current).sort()) !==
            JSON.stringify(Object.entries(rates).sort())
          )
            return -1;
          const users = await tx.user.findMany({
            where: {
              ...verified,
              contributions: { none: { year } },
              OR: [
                { contractEndDate: null },
                { contractEndDate: { gte: new Date(year + "-01-01") } },
              ],
              AND: [
                {
                  OR: [
                    { contractStartDate: null },
                    {
                      contractStartDate: { lt: new Date(year + 1 + "-01-01") },
                    },
                  ],
                },
              ],
            },
          });
          const data = users.flatMap((u) => {
            const c = charge(u, rates);
            return c.base === null || c.base === 0
              ? []
              : [
                  {
                    year,
                    userId: u.id,
                    dueDate: new Date(date),
                    amountDueCents: c.base,
                    status: "OPEN",
                  },
                ];
          });
          if (!data.length) return 0;
          return (
            await tx.memberContribution.createMany({
              data,
              skipDuplicates: true,
            })
          ).count;
        },
        { isolationLevel: "Serializable" },
      );
      return n < 0
        ? invalid()
        : done(n + " neue Beitragskonten. Bestehende Konten unverändert.");
    }
    if (action === "cash") {
      if (!can("members.finance")) return denied();
      if (
        !date ||
        !date.startsWith(year + "-") ||
        !amount ||
        !choice ||
        !title ||
        !token
      )
        return invalid();
      await db.clubRecord.createMany({
        data: [
          {
            kind: "cash",
            key: year + "/" + token,
            value: { date, title, cents: choice === "YES" ? amount : -amount },
          },
        ],
        skipDuplicates: true,
      });
      return done();
    }
    if (action === "mail") {
      if (!can("members.write")) return denied();
      if (!confirmed || !title || !note || !token) return invalid();
      const users = await db.user.findMany({
        where: {
          ...audience(ref),
          passwordHash: undefined,
          NOT: { email: { endsWith: "@import.local" } },
        },
        select: { id: true, email: true },
      });
      let sent = 0;
      for (let i = 0; i < users.length; i += 2) {
        await Promise.all(
          users.slice(i, i + 2).map(async (u) => {
            if (u.email.endsWith("@import.local")) return;
            try {
              await sendClubMail(
                u.email,
                title,
                note,
                "newsletter-" + token + "-" + u.id,
              );
              sent++;
            } catch {}
          }),
        );
      }
      return done(
        sent +
          " von " +
          users.length +
          " E-Mails an den Versanddienst übergeben.",
      );
    }
    if (["post", "poll", "task"].includes(action)) {
      if (!can(action === "task" ? "courts.manage" : "members.write"))
        return denied();
      if (!title) return invalid();
      await put(action, randomUUID(), { title, note });
      return done();
    }
    if (action === "close") {
      const item = await db.clubRecord.findUnique({ where: { id: ref } });
      if (
        !item ||
        !["task", "poll", "post"].includes(item.kind) ||
        !can(item.kind === "task" ? "courts.manage" : "members.write")
      )
        return denied();
      await db.clubRecord.update({
        where: { id: ref },
        data: { value: { ...(item.value as object), closed: true } },
      });
      return done();
    }
    if (action === "vote") {
      if (!member || !choice) return denied();
      const item = await db.clubRecord.findUnique({ where: { id: ref } });
      if (
        !item ||
        !["poll", "post"].includes(item.kind) ||
        (item.value as { closed?: boolean }).closed
      )
        return invalid();
      const kind = item.kind === "poll" ? "Stimme" : "Lesebestätigung",
        userId = s.id,
        state = item.kind === "poll" ? choice : "YES";
      await db.clubEntry.upsert({
        where: { kind_userId_ref: { kind, userId, ref } },
        create: { kind, userId, ref, title: kind, state },
        update: { state },
      });
      return done();
    }
    if (action === "draw") {
      if (!can("members.sports")) return denied();
      const event = await db.clubEntry.findFirst({
        where: { id: ref, kind: { in: ["Turnier", "Meisterschaft"] } },
      });
      if (!event) return invalid();
      const players = await db.clubEntry.findMany({
        where: { ref, kind: "Anmeldung", state: "YES", user: active },
        select: { user: { select: names } },
      });
      if (players.length < 2)
        return jsonError(
          "Mindestens zwei angemeldete Mitglieder erforderlich.",
        );
      const games = draw(players.map((p) => p.user.id));
      const namesById = Object.fromEntries(
        players.map((p) => [p.user.id, p.user.name]),
      );
      const result = await db.clubRecord.createMany({
        data: [
          {
            kind: "bracket",
            key: ref,
            value: {
              title: event.title,
              rounds: [games.map((g) => g.map((id) => namesById[id]))],
            },
          },
        ],
        skipDuplicates: true,
      });
      return result.count ? done() : jsonError("Schon ausgelost.", 409);
    }
    if (action === "score") {
      if (!can("members.sports")) return denied();
      if (
        !amount ||
        !/^\d{1,3}$/.test(title) ||
        !/^\d{1,2}:\d{1,2}( \d{1,2}:\d{1,2}){0,4}$/.test(note)
      )
        return invalid();
      const saved = await db.$transaction(
        async (tx) => {
          const item = await tx.clubRecord.findFirst({
            where: { kind: "bracket", id: ref },
          });
          if (!item) return false;
          const value = item.value as {
            rounds: string[][][];
            winner?: string;
            scores?: Record<string, string>;
          };
          if (
            value.winner ||
            value.rounds.length !== amount ||
            value.rounds.at(-1)?.[Number(title)]?.length !== 2
          )
            return false;
          value.scores = {
            ...value.scores,
            [amount + "/" + Number(title)]: note,
          };
          await tx.clubRecord.update({ where: { id: ref }, data: { value } });
          return true;
        },
        { isolationLevel: "Serializable" },
      );
      return saved ? done() : invalid();
    }
    if (action === "advance") {
      if (!can("members.sports")) return denied();
      const ok = await db.$transaction(
        async (tx) => {
          const item = await tx.clubRecord.findFirst({
            where: { kind: "bracket", id: ref },
          });
          if (!item) return false;
          const value = item.value as {
            title: string;
            rounds: string[][][];
            winner?: string;
          };
          const games = value.rounds.at(-1)!;
          if (
            value.winner ||
            amount !== value.rounds.length ||
            !ids ||
            ids.length !== games.length ||
            games.some((g, i) => !g.includes(ids[i]))
          )
            return false;
          if (ids.length === 1) value.winner = ids[0];
          else
            value.rounds.push(
              ids.flatMap((id, i) => (i % 2 ? [] : [[id, ids[i + 1]]])),
            );
          await tx.clubRecord.update({ where: { id: ref }, data: { value } });
          return true;
        },
        { isolationLevel: "Serializable" },
      );
      return ok ? done() : invalid();
    }
    if (action === "lineup") {
      if (!can("members.sports")) return denied();
      const match = await db.teamMatch.findUnique({ where: { id: ref } });
      if (!match || !ids?.length || match.startTime <= localClock())
        return invalid();
      const players = await db.clubEntry.findMany({
        where: {
          kind: "Spieltag",
          ref,
          state: "YES",
          userId: { in: ids },
          user: active,
        },
        select: { user: { select: names } },
      });
      if (players.length !== ids.length) return invalid();
      await put(action, ref, {
        title: match.homeTeam + " – " + match.awayTeam,
        note: ids
          .map((i) => players.find((p) => p.user.id === i)!.user.name)
          .join(", "),
      });
      return done();
    }
    if (action === "padel") {
      if (!can("courts.manage")) return denied();
      if (
        stock === undefined ||
        from === undefined ||
        !to ||
        from >= to ||
        amount === undefined
      )
        return invalid();
      const saved = await db.court.updateMany({
        where: { sport: "PADEL", id: Number(ref) },
        data: {
          racketStock: stock,
          peakFrom: from,
          peakTo: to,
          peakRate: amount || null,
        },
      });
      return saved.count ? done() : invalid();
    }
    return invalid();
  });
}
