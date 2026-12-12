import { requirePermission } from "@/lib/session";
import { handleRoute } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { writeAuditLog } from "@/lib/audit";
export async function GET(request: Request) {
  return handleRoute(async () => {
    const admin = await requirePermission("members.finance");
    const fees = await prisma.memberContribution.findMany({
      where: {
        isExempt: false,
        status: { not: "PAID" },
        user: {
          isActive: true,
          archivedAt: null,
          lifecycleStatus: "ACTIVE",
          membershipType: "MEMBER",
          membershipStatus: "VERIFIED",
        },
      },
      select: {
        id: true,
        year: true,
        amountDueCents: true,
        amountPaidCents: true,
        user: { select: { name: true, memberNumber: true } },
      },
    });
    const items = fees
      .filter((f) => f.amountDueCents > f.amountPaidCents)
      .map((f) => ({
        id: f.id,
        year: f.year,
        name: f.user.name,
        number: f.user.memberNumber,
        cents: f.amountDueCents - f.amountPaidCents,
      }));
    await writeAuditLog({
      actorUserId: admin.id,
      action: "DUES_EXPORT_VIEW",
      entityType: "MemberContribution",
      details: { count: items.length },
      request,
    });
    return Response.json(items, {
      headers: { "cache-control": "private, no-store" },
    });
  });
}
