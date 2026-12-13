import {writeAuditLog} from "@/lib/audit";
import { NextResponse } from "next/server";
import { handleRoute, jsonError } from "@/lib/http";
import { getNuLigaSummary, importNuLigaClubData } from "@/lib/nuliga";
import { requirePermission } from "@/lib/session";

export async function GET() {
  return handleRoute(async () => {
    await requirePermission("members.sports");
    return NextResponse.json(await getNuLigaSummary());
  });
}

export async function POST() {
  return handleRoute(async () => {
    const admin=await requirePermission("members.sports");

    try {
      const result=await importNuLigaClubData();await writeAuditLog({actorUserId:admin.id,action:"NULIGA_IMPORTNULIGACLUBDATA",entityType:"Team"});return NextResponse.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Import fehlgeschlagen.";
      return jsonError(message, 502);
    }
  });
}
