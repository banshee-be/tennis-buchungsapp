import { prisma as db } from "@/lib/prisma";
import { requireSession, currentDevice, isVerifiedMember } from "@/lib/session";
import { handleRoute, jsonError } from "@/lib/http";
import { verifyPassword } from "@/lib/passwords";
import { checkRateLimit } from "@/lib/rate-limit";
import { randomBytes, createHash } from "node:crypto";
export async function GET() {
  return handleRoute(async () => {
    const s = await requireSession(),
      u = await db.user.findUniqueOrThrow({
        where: { id: s.id },
        select: { sessionVersion: true },
      });
    const devices = await db.authChallenge.findMany({
      where: {
        userId: s.id,
        purpose: "device",
        version: u.sessionVersion,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, expiresAt: true, challenge: true },
      orderBy: { expiresAt: "desc" },
    });
    const birthday = !!(await db.clubRecord.findUnique({
      where: { kind_key: { kind: "birthday", key: s.id } },
    }));
    return Response.json(
      { devices, current: await currentDevice(), birthday },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
export async function POST(req: Request) {
  return handleRoute(async () => {
    const s = await requireSession(),
      b = await req.json().catch(() => null);
    if (b?.action === "birthday" && isVerifiedMember(s)) {
      const key = s.id,
        kind = "birthday";
      if (b.enabled === true)
        await db.clubRecord.upsert({
          where: { kind_key: { kind, key } },
          create: { kind, key, value: true },
          update: { value: true },
        });
      else await db.clubRecord.deleteMany({ where: { kind, key } });
    } else if (
      b?.action === "revoke" &&
      typeof b.id === "string" &&
      b.id !== (await currentDevice())
    ) {
      await db.authChallenge.deleteMany({
        where: { id: b.id, userId: s.id, purpose: "device" },
      });
    } else if (
      b?.action === "recovery" &&
      s.permissions.includes("admin.access")
    ) {
      if ((await checkRateLimit("recovery:" + s.id, 5)).limited)
        return jsonError("Bitte später erneut versuchen.", 429);
      const u = await db.user.findUniqueOrThrow({ where: { id: s.id } });
      if (
        !u.passwordHash ||
        typeof b.password !== "string" ||
        !(await verifyPassword(b.password, u.passwordHash))
      )
        return jsonError("Passwort prüfen.", 403);
      const code = randomBytes(20).toString("hex");
      await db.$transaction([
        db.authChallenge.deleteMany({
          where: { userId: s.id, purpose: "recovery" },
        }),
        db.authChallenge.create({
          data: {
            purpose: "recovery",
            userId: s.id,
            version: u.sessionVersion,
            challenge: createHash("sha256").update(code).digest("hex"),
            expiresAt: new Date(Date.now() + 365 * 86400000),
          },
        }),
        db.auditLog.create({
          data: {
            actorUserId: s.id,
            entityType: "User",
            entityId: s.id,
            action: "RECOVERY_CREATED",
          },
        }),
      ]);
      return Response.json(
        { code },
        { headers: { "Cache-Control": "no-store" } },
      );
    } else return jsonError("Nicht verfügbar.", 403);
    return Response.json({ ok: true });
  });
}
