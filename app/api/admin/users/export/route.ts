import {writeAuditLog} from "@/lib/audit";
import {isRegistryEmail} from "@/lib/registry";
import { NextResponse } from "next/server";
import { toCsv } from "@/lib/admin-user-csv";
import { handleRoute } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";

const contractLabels: Record<string, string> = {
  FULL_MEMBER: "Vollmitglied",
  FAMILY_MEMBER: "Familienmitglied",
  PASSIVE_MEMBER: "Passivmitglied",
  YOUTH_MEMBER: "Jugend bis 18 Jahre",
  SEASON_CARD: "Saisonkarte",
  NONE: "Nicht festgelegt"
};

const keyLabels: Record<string, string> = {
  NONE: "Kein Schlüssel",
  MAIN_CHANGING_COURTS: "Haupttür / Umkleide / Plätze",
  MAIN_CHANGING_COURTS_CLUBROOM: "Haupttür / Umkleide / Plätze & Gastraum"
};

export async function GET() {
  return handleRoute(async () => {
    const admin = await requirePermission("members.export");
    const canManageMembers = hasPermission(admin.role, "members.write");
    const canViewFinance = hasPermission(admin.role, "members.finance");
    const canViewKeys = hasPermission(admin.role, "members.keys");
    const users = await prisma.user.findMany({
      orderBy: { name: "asc" },
      include: {
        bookings: { where: { status: { in: ["PENDING", "CONFIRMED"] }, endTime: { gt: new Date() } }, select: { id: true } },
        teamPlayer: { include: { team: true } },
        teamPlayerLinks: { include: { teamPlayer: { include: { team: true } } } }
      }
    });

    await writeAuditLog({actorUserId:admin.id,action:"MEMBER_EXPORT",entityType:"User",details:{count:users.length}});
    const csv = toCsv([
      [
        "Name",
        "E-Mail",
        "Telefonnummer",
        "Geburtsdatum", "Geburtsjahr", "HTV-Referenz", "Geschlecht laut HTV",
        "Straße",
        "Adresszusatz",
        "PLZ",
        "Ort",
        "Land",
        "Notfallkontakt",
        "Notfall-Telefon",
        "Mitgliedsnummer",
        "Kontotyp",
        "Mitgliedsstatus",
        "Lebenszyklus",
        "Eintritt",
        "Austritt",
        "Austrittsgrund",
        "Rolle",
        "Vertragsstatus",
        "Beitrag",
        "Arbeitsstunden erforderlich",
        "Arbeitsstunden erledigt",
        "Vertragsbeginn",
        "Vertragsende",
        "Schlüsselstatus",
        "Schlüsselart",
        "Schlüsselausgabe",
        "Schlüsselrückgabe",
        "Mannschaften",
        "nuLiga-Spieler verknüpft",
        "nuLiga-ID",
        "Lizenznummer",
        "Mannschaftsführer",
        "Anzahl aktiver Buchungen",
        "Registriert am",
        "Letzte Änderung",
        "Aktiv/Inaktiv"
      ],
      ...users.map((user) => {
        const linkedPlayers = user.teamPlayerLinks.length
          ? user.teamPlayerLinks.map((link) => link.teamPlayer)
          : user.teamPlayer
            ? [user.teamPlayer]
            : [];
        return [
        user.name,
        isRegistryEmail(user.email)?"":user.email,
        canManageMembers ? user.phoneNumber ?? "" : "",
        canManageMembers ? user.birthDate?.toISOString().slice(0, 10) ?? "" : "",
        canManageMembers ? String(user.birthYear??""):"",canManageMembers?user.registryRef??"":"",canManageMembers?user.registryGender??"":"",
        canManageMembers ? user.street ?? "" : "",
        canManageMembers ? user.addressAdditional ?? "" : "",
        canManageMembers ? user.postalCode ?? "" : "",
        canManageMembers ? user.city ?? "" : "",
        canManageMembers ? user.country : "",
        canManageMembers ? user.emergencyContactName ?? "" : "",
        canManageMembers ? user.emergencyContactPhone ?? "" : "",
        user.memberNumber ?? "",
        user.membershipType === "MEMBER" ? "Mitglied" : "Gastspieler",
        user.membershipStatus,
        user.lifecycleStatus,
        user.joinedAt?.toISOString().slice(0, 10) ?? "",
        user.leftAt?.toISOString().slice(0, 10) ?? "",
        canManageMembers ? user.resignationReason ?? "" : "",
        user.role,
        contractLabels[user.contractType],
        canViewFinance && user.annualFeeCents !== null ? String(user.annualFeeCents / 100) : "",
        user.workHoursRequired ?? "",
        user.workHoursDone,
        user.contractStartDate?.toISOString().slice(0, 10) ?? "",
        user.contractEndDate?.toISOString().slice(0, 10) ?? "",
        canViewKeys ? (user.hasKey ? "Mit Schlüssel" : "Ohne Schlüssel") : "",
        canViewKeys ? keyLabels[user.keyType] : "",
        canViewKeys ? user.keyIssuedAt?.toISOString().slice(0, 10) ?? "" : "",
        canViewKeys ? user.keyReturnedAt?.toISOString().slice(0, 10) ?? "" : "",
        Array.from(new Set(linkedPlayers.map((player) => player.team.name))).join("; "),
        linkedPlayers.map((player) => player.fullName).join("; "),
        linkedPlayers.map((player) => `${player.team.name}: ${player.nuLigaId ?? ""}`).filter((value) => !value.endsWith(": ")).join("; "),
        linkedPlayers.map((player) => `${player.team.name}: ${player.licenseNumber ?? ""}`).filter((value) => !value.endsWith(": ")).join("; "),
        linkedPlayers.map((player) => `${player.team.name}: ${player.isCaptain ? "Ja" : "Nein"}`).join("; "),
        user.bookings.length,
        user.createdAt.toISOString(),
        user.updatedAt.toISOString(),
        user.isActive ? "Aktiv" : "Inaktiv"
        ];
      })
    ]);

    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(csv, {
      headers: {
        "cache-control": "private, no-store",
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="mitglieder-tv-europabad-marbach-${date}.csv"`
      }
    });
  });
}
