import { requireSession, isVerifiedMember } from "@/lib/session";
import { handleRoute, jsonError } from "@/lib/http";
import { prisma } from "@/lib/prisma";
export async function GET(req: Request) {
  return handleRoute(async () => {
    const s = await requireSession();
    if (!isVerifiedMember(s)) return jsonError("Nur für Mitglieder.", 403);
    const [people, favorites] = await Promise.all([
      prisma.user.findMany({
        where: {
          id: { not: s.id },
          isActive: true,
          passwordHash: { not: null },
          lifecycleStatus: "ACTIVE",
          archivedAt: null,
          membershipStatus: "VERIFIED",
          membershipType: "MEMBER",
        },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      prisma.clubEntry.findMany({
        where: { userId: s.id, kind: { in: ["Favorit", "Lieblingsplatz"] } },
        select: { ref: true, kind: true },
      }),
    ]);
    const ids = new Set(
      favorites.filter((f) => f.kind === "Favorit").map((f) => f.ref),
    );
    const sorted = people.sort(
      (a, b) => Number(ids.has(b.id)) - Number(ids.has(a.id)),
    );
    return Response.json(
      new URL(req.url).searchParams.has("favorites")
        ? {
            people: sorted.map((p) => ({ ...p, favorite: ids.has(p.id) })),
            courts: favorites
              .filter((f) => f.kind === "Lieblingsplatz")
              .map((f) => Number(f.ref)),
          }
        : sorted,
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
