import {writeAuditLog} from "@/lib/audit";
import { NextResponse } from "next/server";
import { handleRoute, jsonError } from "@/lib/http";
import { importNuLigaMatches } from "@/lib/nuliga-matches";
import { requirePermission } from "@/lib/session";

export async function POST() {
  return handleRoute(async () => {
    const admin=await requirePermission("members.sports");

    try {
      const result=await importNuLigaMatches();await writeAuditLog({actorUserId:admin.id,action:"NULIGA_IMPORTNULIGAMATCHES",entityType:"Team"});return NextResponse.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Spieltermine konnten nicht importiert werden.";
      return jsonError(message, 502);
    }
  });
}
