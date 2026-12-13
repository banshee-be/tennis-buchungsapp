import {writeAuditLog} from "@/lib/audit";
import { NextRequest, NextResponse } from "next/server";
import type { CsvImportUser } from "@/lib/admin-user-csv";
import { handleRoute, jsonError } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";

function dateOrNull(value?: string | null) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function POST(request: NextRequest) {
  return handleRoute(async () => {
    const admin=await requirePermission("members.write");
    const body = (await request.json().catch(() => null)) as { rows?: CsvImportUser[] } | null;

    if (!Array.isArray(body?.rows) || !body.rows.length || body.rows.length > 500) {
      return jsonError("Der Import muss zwischen 1 und 500 Zeilen enthalten.");
    }

    let created = 0;
    let updated = 0;

    await prisma.$transaction(async (tx) => {
      for (const row of body.rows ?? []) {
        const existing = await tx.user.findFirst({
          where: {
            OR: [{ email: row.email ?? "" }, ...(row.memberNumber ? [{ memberNumber: row.memberNumber }] : [])]
          }
        });

        const data = {
          name: row.name,
          phoneNumber: row.phoneNumber,
          memberNumber: row.memberNumber,
          membershipType: row.membershipType,
          membershipStatus: row.membershipType === "EXTERNAL" ? "VERIFIED" : row.membershipStatus,
          contractType: row.contractType,
          contractStartDate: dateOrNull(row.contractStartDate),
          contractEndDate: dateOrNull(row.contractEndDate),
          workHoursRequired: row.workHoursRequired,
          workHoursDone: row.workHoursDone ?? 0,
          keyType: row.keyType,
          hasKey: row.keyType !== "NONE",
          keyIssuedAt: dateOrNull(row.keyIssuedAt),
          keyReturnedAt: dateOrNull(row.keyReturnedAt)
        };

        if (existing) {
          if (hasPermission(existing.role, "admin.access")) continue;
          const result = await tx.user.updateMany({ where: { id: existing.id, role: "USER" }, data });
          updated += result.count;
        } else {
          await tx.user.create({ data: {
            ...data,
            email: row.email?.trim().toLowerCase() || `${row.memberNumber}@import.local`,
            role: "USER"
          } });
          created += 1;
        }
      }
    });

    await writeAuditLog({actorUserId:admin.id,action:"MEMBER_IMPORT",entityType:"User",details:{created,updated},request});
    return NextResponse.json({ created, updated });
  });
}
