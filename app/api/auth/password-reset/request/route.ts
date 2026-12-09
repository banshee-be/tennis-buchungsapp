import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getPublicAppUrl, sendPasswordResetEmail } from "@/lib/email";
import { isValidEmail, normalizeEmail, hashResetToken } from "@/lib/passwords";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { isAccountActive } from "@/lib/session";

const NEUTRAL_MESSAGE = "Falls ein Konto mit dieser E-Mail existiert, wurde ein Link zum Zurücksetzen gesendet.";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { email?: string } | null;
  const email = typeof body?.email === "string" ? normalizeEmail(body.email) : "";
  const ipLimit = await checkRateLimit(`password-reset-request:ip:${getClientIp(request)}`, 15);
  if (ipLimit.limited) return NextResponse.json({ message: NEUTRAL_MESSAGE });
  if (email.length > 254 || !isValidEmail(email)) return NextResponse.json({ message: NEUTRAL_MESSAGE });
  const rateLimit = await checkRateLimit(`password-reset-request:email:${email}`);

  if (rateLimit.limited) {
    return NextResponse.json({ error: "Zu viele Versuche. Bitte später erneut versuchen." }, { status: 429 });
  }

  const user = await prisma.user.findUnique({ where: { email } });

  if (user && isAccountActive(user) && (user.passwordHash || user.selfRegisteredAt)) {
    const token = randomBytes(32).toString("base64url");
    const resetUrl = `${getPublicAppUrl()}/passwort-zuruecksetzen?token=${token}`;

    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashResetToken(token),
        expiresAt: new Date(Date.now() + 60 * 60_000)
      }
    });

    await sendPasswordResetEmail({ email, resetUrl }).catch(() => {
      console.error("Passwort-Mail konnte nicht versendet werden.");
    });
  }

  return NextResponse.json({ message: NEUTRAL_MESSAGE });
}
