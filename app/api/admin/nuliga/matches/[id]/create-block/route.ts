import {writeAuditLog} from "@/lib/audit";
import { NextRequest, NextResponse } from "next/server";
import { handleRoute, jsonError } from "@/lib/http";
import { createBlocksForMatch, skipMatchBlock } from "@/lib/nuliga-matches";
import { requirePermission } from "@/lib/session";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const admin=await requirePermission("members.sports");
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as { action?: string };

    try {
      if (body.action === "skip") {
        const match = await skipMatchBlock(id);
        await writeAuditLog({actorUserId:admin.id,action:"MATCH_SKIPPED",entityType:"TeamMatch",entityId:id});return NextResponse.json({ match });
      }

      const result=await createBlocksForMatch(id);await writeAuditLog({actorUserId:admin.id,action:"NULIGA_CREATEBLOCKSFORMATCH",entityType:"Team"});return NextResponse.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Platzsperre konnte nicht erstellt werden.";
      return jsonError(message, 409);
    }
  });
}
