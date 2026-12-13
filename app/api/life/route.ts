import { prisma as db } from "@/lib/prisma";
import { requireSession, isVerifiedMember } from "@/lib/session";
import { handleRoute, jsonError } from "@/lib/http";
import { verified } from "@/lib/operations";
import { localClock } from "@/lib/club";
import { randomUUID } from "node:crypto";
import { checkRateLimit } from "@/lib/rate-limit";
import { z } from "zod";
import sharp from "sharp";
const hidden = { "Cache-Control": "private, no-store" };
const denied = () => jsonError("Nicht verfügbar.", 403);
const conflict = () =>
  jsonError("Bitte Belegung, Berechtigung und aktuellen Stand prüfen.", 409);
const fields = {
  id: true,
  kind: true,
  title: true,
  starts: true,
  minutes: true,
  ref: true,
  note: true,
  state: true,
  userId: true,
};
const family = "Sorgeberechtigung";
export async function GET(req: Request) {
  return handleRoute(async () => {
    const s = await requireSession(),
      manage = s.permissions.includes("members.write"),
      sports = s.permissions.includes("members.sports"),
      member = isVerifiedMember(s),
      staff = manage || sports || s.permissions.includes("courts.manage");
    if (!member && !staff) return denied();
    const image = new URL(req.url).searchParams.get("image");
    if (image) {
      if (!member && !manage) return denied();
      const row = await db.clubEntry.findFirst({
        where: { id: image, kind: "Foto" },
        select: { attachment: true },
      });
      return row?.attachment
        ? new Response(new Uint8Array(row.attachment), {
            headers: {
              ...hidden,
              "Content-Type": "image/jpeg",
              "X-Content-Type-Options": "nosniff",
            },
          })
        : denied();
    }
    const rows = await db.clubEntry.findMany({
      where: {
        OR: [
          {
            kind: {
              in: [
                "Clubhaus",
                "Helferdienst",
                "Sponsor",
                ...(member || manage ? ["Foto"] : []),
              ],
            },
          },
          { kind: family, ...(!manage ? { userId: s.id } : {}) },
          { kind: "Hilfe", ...(!staff ? { userId: s.id } : {}) },
          ...(sports ? [{ kind: { in: ["Gruppe", "Teilnahme"] } }] : []),
        ],
      },
      select: fields,
      orderBy: { createdAt: "desc" },
    });
    const children = await db.user.findMany({
      where: {
        ...verified,
        id: {
          in: rows
            .filter((r) => r.kind === family && r.userId === s.id)
            .map((r) => r.ref),
        },
        contractType: "YOUTH_MEMBER",
        passwordHash: null,
      },
      select: {
        id: true,
        name: true,
        phoneNumber: true,
        city: true,
        street: true,
        postalCode: true,
      },
    });
    const people = staff
      ? await db.user.findMany({
          where: verified,
          select: {
            id: true,
            name: true,
            contractType: true,
            passwordHash: true,
            memberNumber: true,
            birthYear: true,
            birthDate: true,
          },
          orderBy: { name: "asc" },
        })
      : [];
    return Response.json(
      {
        rows: rows.map((r) => ({
          ...r,
          userId: staff || r.userId === s.id ? r.userId : "",
          note: r.kind === "Gruppe" && !sports ? "" : r.note,
        })),
        children,
        people: people.map((p) => ({
          id: p.id,
          name: p.name,
          number: manage ? p.memberNumber : null,
          child: manage && p.contractType === "YOUTH_MEMBER" && !p.passwordHash,
          login:
            manage && p.contractType !== "YOUTH_MEMBER" && !!p.passwordHash,
          year: manage ? (p.birthDate?.getUTCFullYear() ?? p.birthYear) : null,
        })),
        staff,
      },
      { headers: hidden },
    );
  });
}
const schema = z.object({
  action: z.string(),
  ref: z.string().max(120).default(""),
  title: z.string().trim().max(100).default(""),
  note: z.string().trim().max(380).default(""),
  date: z.string().max(16).default(""),
  minutes: z.coerce.number().int().min(0).max(1440).default(0),
  ids: z.array(z.string().max(100)).max(150).default([]),
  file: z.string().max(2700000).optional(),
  consent: z.literal("on").optional(),
  phoneNumber: z.string().max(40).optional(),
  street: z.string().max(100).optional(),
  postalCode: z.string().max(12).optional(),
  city: z.string().max(80).optional(),
});
export async function POST(req: Request) {
  return handleRoute(async () => {
    const s = await requireSession(),
      manage = s.permissions.includes("members.write"),
      sports = s.permissions.includes("members.sports"),
      member = isVerifiedMember(s),
      staff = manage || sports || s.permissions.includes("courts.manage");
    if (!member && !staff) return denied();
    if ((await checkRateLimit("life:" + s.id, 50)).limited)
      return jsonError("Bitte später erneut versuchen.", 429);
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return conflict();
    const b = parsed.data,
      { action: kind, ref, title, note, minutes, ids } = b,
      starts = b.date ? new Date(b.date + ":00Z") : null,
      now = localClock();
    if (
      starts &&
      (!Number.isFinite(+starts) ||
        starts.toISOString().slice(0, 16) !== b.date)
    )
      return conflict();
    let attachment: Buffer<ArrayBuffer> | undefined;
    if (kind === "Foto") {
      if (!manage || !b.consent || !b.file) return denied();
      const bytes = Buffer.from(b.file, "base64");
      if (bytes[0] !== 255 || bytes[1] !== 216) return conflict();
      const jpg = await sharp(bytes, { limitInputPixels: 24000000 })
        .rotate()
        .resize({
          width: 1400,
          height: 1200,
          fit: "inside",
          withoutEnlargement: true,
        })
        .jpeg({ quality: 80 })
        .toBuffer()
        .catch(() => null);
      if (!jpg) return conflict();
      attachment = Buffer.from(jpg);
    }
    const result = await db
      .$transaction(
        async (tx) => {
          const item = ref
            ? await tx.clubEntry.findUnique({
                where: { id: ref },
                select: fields,
              })
            : null;
          const roster = async () =>
            ids.length &&
            (await tx.user.count({
              where: { ...verified, id: { in: ids } },
            })) === ids.length;
          let key = ref || randomUUID();
          if (kind === "Storno") {
            if (
              !item ||
              !(
                (["Foto", "Sponsor", family].includes(item.kind) && manage) ||
                (item.kind === "Gruppe" && sports) ||
                (item.kind === "Helferdienst" && staff) ||
                (item.kind === "Clubhaus" && (staff || item.userId === s.id)) ||
                (item.kind === "Hilfe" && item.userId === s.id)
              )
            )
              return false;
            await tx.clubEntry.delete({ where: { id: ref } });
            if (item.kind === "Gruppe" || item.kind === "Helferdienst")
              await tx.clubEntry.deleteMany({
                where: {
                  kind: item.kind === "Gruppe" ? "Teilnahme" : "Hilfe",
                  ref: { startsWith: ref + "/" },
                },
              });
          } else if (kind === family) {
            if (
              !manage ||
              ids.length !== 1 ||
              !b.consent ||
              !(await tx.user.findFirst({
                where: {
                  id: ref,
                  ...verified,
                  passwordHash: null,
                  contractType: "YOUTH_MEMBER",
                },
              })) ||
              !(await tx.user.findFirst({
                where: {
                  id: ids[0],
                  ...verified,
                  passwordHash: { not: null },
                  contractType: { not: "YOUTH_MEMBER" },
                },
              }))
            )
              return false;
            await tx.clubEntry.create({
              data: { kind, userId: ids[0], ref, title: "Kontaktpflege" },
            });
          } else if (kind === "Kontakt") {
            if (
              !member ||
              !(await tx.clubEntry.findFirst({
                where: { kind: family, userId: s.id, ref },
              }))
            )
              return false;
            await tx.user.update({
              where: {
                id: ref,
                ...verified,
                contractType: "YOUTH_MEMBER",
                passwordHash: null,
              },
              data: {
                phoneNumber: b.phoneNumber,
                street: b.street,
                postalCode: b.postalCode,
                city: b.city,
              },
            });
          } else if (kind === "Teilnahme") {
            if (
              !sports ||
              item?.kind !== "Gruppe" ||
              !starts ||
              starts > now ||
              ids.some((i) => !item.note.split(",").includes(i)) ||
              (ids.length && !(await roster()))
            )
              return false;
            const target = ref + "/" + b.date;
            await tx.clubEntry.deleteMany({ where: { kind, ref: target } });
            await tx.clubEntry.create({
              data: {
                kind,
                ref: target,
                userId: s.id,
                title: item.title,
                starts,
                note: ids.join(","),
              },
            });
          } else if (kind === "Hilfe") {
            if (
              !member ||
              item?.kind !== "Helferdienst" ||
              !item.starts ||
              item.starts <= now
            )
              return false;
            await tx.clubEntry.create({
              data: {
                kind,
                userId: s.id,
                title: item.title,
                starts: item.starts,
                ref: ref + "/shift",
              },
            });
          } else if (kind === "Arbeitsstunden") {
            if (!manage || minutes > 100 || !(await roster())) return false;
            const old = await tx.user.findMany({
              where: { id: { in: ids } },
              select: { id: true, workHoursRequired: true },
            });
            const stamp = new Date();
            await tx.user.updateMany({
              where: { id: { in: ids } },
              data: { workHoursRequired: minutes, updatedAt: stamp },
            });
            key = randomUUID();
            await tx.clubRecord.create({
              data: {
                kind: "undoHours",
                key,
                value: {
                  actor: s.id,
                  old,
                  stamp: stamp.toISOString(),
                  hours: minutes,
                },
              },
            });
          } else if (kind === "Rückgängig") {
            if (!manage) return false;
            const op = await tx.clubRecord.findFirst({
              where: {
                key: ref,
                kind: "undoHours",
                createdAt: { gt: new Date(Date.now() - 900000) },
              },
            });
            if (!op) return false;
            const v = op.value as {
              actor: string;
              stamp: string;
              old: { id: string; workHoursRequired: number | null }[];
              hours: number;
            };
            if (v.actor !== s.id) return false;
            for (const u of v.old)
              await tx.user.update({
                where: {
                  id: u.id,
                  workHoursRequired: v.hours,
                  updatedAt: new Date(v.stamp),
                },
                data: { workHoursRequired: u.workHoursRequired },
              });
            await tx.clubRecord.delete({ where: { id: op.id } });
          } else {
            if (!title) return false;
            if (kind === "Clubhaus") {
              if (
                (!member && !staff) ||
                !starts ||
                starts <= now ||
                minutes < 15 ||
                minutes > 720
              )
                return false;
              const other = await tx.clubEntry.findMany({
                where: {
                  kind,
                  starts: {
                    lt: new Date(+starts + minutes * 60000),
                    gte: new Date(+starts - 720 * 60000),
                  },
                },
                select: { starts: true, minutes: true },
              });
              if (
                other.some(
                  (x) => x.starts && +x.starts + x.minutes * 60000 > +starts,
                )
              )
                return false;
            } else if (kind === "Helferdienst") {
              if (!staff || !starts || starts <= now) return false;
            } else if (kind === "Sponsor") {
              if (
                !manage ||
                !/^https:\/\/[^\s]+$/i.test(note) ||
                !URL.canParse(note)
              )
                return false;
            } else if (kind === "Gruppe") {
              if (!sports || !(await roster())) return false;
            } else if (kind !== "Foto") return false;
            key = randomUUID();
            await tx.clubEntry.create({
              data: {
                kind,
                userId: s.id,
                title,
                ref: key,
                starts,
                minutes,
                note: kind === "Gruppe" ? ids.join(",") : note,
                attachment,
              },
            });
          }
          await tx.auditLog.create({
            data: {
              actorUserId: s.id,
              action: "LIFE_" + kind,
              entityType: "ClubEntry",
              entityId: key,
            },
          });
          return { undo: kind === "Arbeitsstunden" ? key : null };
        },
        { isolationLevel: "Serializable", timeout: 12000 },
      )
      .catch(() => false);
    return result ? Response.json(result) : conflict();
  });
}
