import { NextRequest, NextResponse } from "next/server";
import { clearSession, readSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export async function POST(request: NextRequest) {
  if (request.nextUrl.searchParams.get("all") === "1") {
    const session = await readSession();
    if (session) {
      await prisma.user.updateMany({
        where: { id: session.id },
        data: { sessionVersion: { increment: 1 } }
      });
    }
  }
  await clearSession();
  return NextResponse.json({ ok: true });
}
