import {registryName,isRegistryEmail} from "@/lib/registry";
import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { getPublicAppUrl, sendAccountActivationEmail } from "@/lib/email";
import { jsonError } from "@/lib/http";
import { hashResetToken, isValidEmail, normalizeEmail } from "@/lib/passwords";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

type RegisterBody = {
  name?: string;
  email?: string;
  membershipType?: "MEMBER" | "EXTERNAL";
  memberNumber?: string;
};

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as RegisterBody | null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const email = typeof body?.email === "string" ? normalizeEmail(body.email) : "";
  const membershipType = body?.membershipType === "MEMBER" ? "MEMBER" : "EXTERNAL";
  const memberNumber = membershipType === "MEMBER" && typeof body?.memberNumber === "string"
    ? body.memberNumber.trim().slice(0, 64) || null
    : null;
  const rateLimit = await checkRateLimit(`register:ip:${getClientIp(request)}`, 15);

  if (rateLimit.limited) {
    return jsonError("Zu viele Versuche. Bitte später erneut versuchen.", 429);
  }

  if (name.length < 2 || name.length > 100) {
    return jsonError("Bitte geben Sie Ihren Namen ein.");
  }

  if (isRegistryEmail(email) || email.length > 254 || !isValidEmail(email)) {
    return jsonError("Bitte geben Sie eine gültige E-Mail-Adresse ein.");
  }

  const message = "Wenn eine neue Registrierung möglich ist, erhältst du einen Link per E-Mail. Für ein bereits vom Verein angelegtes Konto wende dich bitte an die Mitgliederverwaltung.";
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    return NextResponse.json({ message });
  }
  const offline=await prisma.user.findMany({where:{archivedAt:null,passwordHash:null,email:{endsWith:"@import.local"}},select:{name:true}});
  if(offline.some(u=>registryName(name)===registryName(u.name))) return NextResponse.json({message});
  const token = randomBytes(32).toString("base64url");
  try {
    await prisma.user.create({
      data: {
        name, email, membershipType, memberNumber, selfRegisteredAt: new Date(),
        membershipStatus: membershipType === "MEMBER" ? "PENDING" : "VERIFIED",
        resetTokens: {
          create: {
            tokenHash: hashResetToken(token),
            expiresAt: new Date(Date.now() + 60 * 60_000)
          }
        }
      }
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ message });
    }
    throw error;
  }
  await sendAccountActivationEmail(email, `${getPublicAppUrl()}/passwort-zuruecksetzen?token=${token}`).catch(() => {
    console.error("Aktivierungsmail konnte nicht versendet werden.");
  });
  return NextResponse.json({ message });
}
