import { randomUUID } from "node:crypto";
import { requirePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { handleRoute, jsonError } from "@/lib/http";
import { registryName } from "@/lib/registry";
import { z } from "zod";
export async function POST(request: Request) {
  return handleRoute(async () => {
    const admin = await requirePermission("members.write");
    const input = z
      .object({
        id: z.string(),
        ref: z.string(),
        name: z.string().trim().max(100),
      })
      .safeParse(await request.json().catch(() => null));
    if (!input.success) return jsonError("Angaben prüfen.");
    const { ref, id, name } = input.data;
    return prisma.$transaction(
      async (tx) => {
        const r = await tx.registryReview.findUnique({ where: { ref } });
        if (!r) return jsonError("Bereits bearbeitet.", 409);
        const data = {
          registryRef: ref,
          registryGender: r.gender,
          birthYear: r.birthYear,
        };
        let userId = id;
        if (id) {
          const user = await tx.user.findUnique({ where: { id } });
          if (
            !user ||
            user.archivedAt ||
            user.registryRef ||
            user.role !== "USER"
          )
            return jsonError("Profil nicht verfügbar.", 409);
          const year = user.birthDate?.getUTCFullYear() ?? user.birthYear;
          if (year && r.birthYear && year !== r.birthYear)
            return jsonError("Geburtsjahre stimmen nicht überein.", 409);
          await tx.user.update({
            where: { id, AND: [{registryRef: null}] },
            data: { ...data, birthYear: year ?? r.birthYear },
          });
        } else {
          if (!/\S+\s+\S+/.test(name) || /^(Kind|Ehefrau)\s/i.test(name))
            return jsonError("Bitte Vor- und Nachnamen ergänzen.");
          const people = await tx.user.findMany({ select: { name: true } });
          if (people.some((u) => registryName(name) === registryName(u.name)))
            return jsonError(
              "Name bereits vorhanden. Bitte Profil zuordnen.",
              409,
            );
          const created = await tx.user.create({
            data: {
              ...data,
              name,
              email: randomUUID() + "@import.local",
              membershipType: "MEMBER",
              membershipStatus: "VERIFIED",
            },
            select: { id: true },
          });
          userId = created.id;
        }
        await tx.registryReview.delete({ where: { ref } });
        await tx.auditLog.create({
          data: {
            actorUserId: admin.id,
            action: "REGISTRY_RESOLVED",
            entityType: "User",
            entityId: userId,
            details: { ref },
          },
        });
        return Response.json({ ok: true });
      },
      { isolationLevel: "Serializable" },
    );
  });
}
