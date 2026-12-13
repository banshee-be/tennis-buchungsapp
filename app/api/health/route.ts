import { prisma } from "@/lib/prisma";
export const dynamic = "force-dynamic";
export async function GET() {
  const ok = await prisma.settings
    .findUnique({ where: { id: "default" }, select: { id: true } })
    .then(Boolean)
    .catch(() => false);
  return Response.json(
    { ok },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
