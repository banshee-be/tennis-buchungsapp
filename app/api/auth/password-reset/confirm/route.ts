import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { hashPassword, hashResetToken, validatePassword } from "@/lib/passwords";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { isAccountActive } from "@/lib/session";
import { sendAdminNewRegistrationEmail } from "@/lib/email";

class InvalidResetToken extends Error {}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as
    | { token?: string; password?: string; passwordConfirm?: string }
    | null;
  const token = typeof body?.token === "string" ? body.token : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const passwordConfirm = typeof body?.passwordConfirm === "string" ? body.passwordConfirm : "";
  const rateLimit = await checkRateLimit(`password-reset-confirm:${getClientIp(request)}`);

  if (rateLimit.limited) {
    return jsonError("Zu viele Versuche. Bitte später erneut versuchen.", 429);
  }

  if (!token || token.length > 128) {
    return jsonError("Der Link ist ungültig oder abgelaufen.", 400);
  }

  const passwordError = validatePassword(password);
  if (passwordError) {
    return jsonError(passwordError);
  }

  if (password !== passwordConfirm) {
    return jsonError("Die Passwörter stimmen nicht überein.");
  }

  const resetToken = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashResetToken(token) },
    include: { user: true }
  });

  if (!resetToken || resetToken.usedAt || resetToken.expiresAt.getTime() <= Date.now() ||
      !isAccountActive(resetToken.user)) {
    return jsonError("Der Link ist ungültig oder abgelaufen.", 400);
  }

  const passwordHash = await hashPassword(password);

  try {
    await prisma.$transaction(async (tx) => {
      const now = new Date();
      const updated = await tx.user.updateMany({
        where: {
          id: resetToken.userId, sessionVersion: resetToken.user.sessionVersion,
          isActive: true, lifecycleStatus: "ACTIVE", archivedAt: null
        },
        data: { passwordHash, sessionVersion: { increment: 1 } }
      });
      if (!updated.count) throw new InvalidResetToken();

      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: resetToken.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now }
      });
      if (!consumed.count) throw new InvalidResetToken();
      await tx.passwordResetToken.updateMany({
        where: { userId: resetToken.userId, usedAt: null },
        data: { usedAt: now }
      });
    });
  } catch (error) {
    if (error instanceof InvalidResetToken) return jsonError("Der Link ist ungültig oder abgelaufen.", 400);
    throw error;
  }
  if (resetToken.user.selfRegisteredAt && !resetToken.user.passwordHash) {
    await sendAdminNewRegistrationEmail(resetToken.user).catch(() => {
      console.error("Admin-Benachrichtigung zur Registrierung konnte nicht gesendet werden.");
    });
  }

  return NextResponse.json({ message: "Das Passwort wurde aktualisiert." });
}
