import { requireSession, isVerifiedMember } from "@/lib/session";
import { handleRoute, jsonError } from "@/lib/http";
import { prisma } from "@/lib/prisma";
export async function GET() {
  return handleRoute(async () => {
    const s = await requireSession();
    if (!isVerifiedMember(s)) return jsonError("Nur für Mitglieder.", 403);
    const [people, favorites] = await Promise.all([
      prisma.user.findMany({
        where: {
          id: { not: s.id },
          isActive: true, passwordHash:{not:null},
          lifecycleStatus: "ACTIVE",
          archivedAt: null,
          membershipStatus: "VERIFIED",
          membershipType: "MEMBER",
        },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      prisma.clubEntry.findMany({
        where: { userId: s.id, kind: "Favorit" },
        select: { ref: true },
      }),
    ]);
    const ids = new Set(favorites.map((f) => f.ref));
    return Response.json(
      people.sort((a, b) => Number(ids.has(b.id)) - Number(ids.has(a.id))),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
