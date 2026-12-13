import {createHash} from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { isValidEmail, normalizeEmail, verifyPassword } from "@/lib/passwords";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, clearRateLimit, getClientIp, getRateLimitStatus } from "@/lib/rate-limit";
import { createSession, isAccountActive, toSessionUser } from "@/lib/session";
import { writeAuditLog } from "@/lib/audit";
import { hasPermission } from "@/lib/permissions";
import { begin } from "@/lib/passkey";
import { sendClubMail } from "@/lib/email";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { email?: string; password?: string; recovery?:string } | null;
  const email = typeof body?.email === "string" ? normalizeEmail(body.email) : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const ip = getClientIp(request);
  const rateLimitKey = `login:pair:${ip}:${email.slice(0, 254)}`;
  const ipKey = `login:ip:${ip}`;
  const ipLimit = await checkRateLimit(ipKey, 40);
  if (ipLimit.limited) return jsonError("Zu viele Anmeldeversuche. Bitte später erneut versuchen.", 429);
  const rateLimit = await getRateLimitStatus(rateLimitKey);

  if (rateLimit.limited) {
    const retryMinutes = Math.max(1, Math.ceil((rateLimit.resetAt.getTime() - Date.now()) / 60_000));
    return jsonError(`Zu viele Fehlversuche. Bitte in etwa ${retryMinutes} Minuten erneut versuchen oder „Passwort vergessen“ verwenden.`, 429);
  }

  if (!email || email.length > 254 || !isValidEmail(email) || !password) {
    return jsonError("Bitte geben Sie eine gültige E-Mail-Adresse ein.");
  }

  const user = await prisma.user.findUnique({ where: { email } });

  if (!user?.passwordHash || !isAccountActive(user) || !(await verifyPassword(password, user.passwordHash))) {
    const failedAttempts = await checkRateLimit(rateLimitKey);
    if (failedAttempts.limited) {
      if (user && isAccountActive(user) && hasPermission(user.role,"admin.access")) {
        await writeAuditLog({actorUserId:user.id,action:"LOGIN_ALERT",entityType:"User",entityId:user.id,request});
        if (!(await checkRateLimit("alert:"+user.id,2,3600000)).limited) {
          await sendClubMail(user.email,"Mehrere fehlgeschlagene Anmeldungen","Für dein Vereinskonto gab es mehrere Fehlversuche. Prüfe bitte den Zugang.").catch(()=>console.warn("Warnmail fehlgeschlagen"));
        }
      }
      return jsonError("Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen oder „Passwort vergessen“ verwenden.", 429);
    }
    return jsonError("E-Mail oder Passwort ist falsch.", 401);
  }

  if(typeof body?.recovery==="string"&&body.recovery&&hasPermission(user.role,"admin.access")){
    const token=await prisma.authChallenge.deleteMany({where:{userId:user.id,purpose:"recovery",version:user.sessionVersion,expiresAt:{gt:new Date()},challenge:createHash("sha256").update(body.recovery.trim()).digest("hex")}})
    if(!token.count){await checkRateLimit(rateLimitKey);return jsonError("Ersatzcode ungültig oder abgelaufen.",401)}
    return begin(user,"replace")
  }
  await clearRateLimit(rateLimitKey);
  if (hasPermission(user.role,"admin.access") && await prisma.passkey.count({where:{userId:user.id}})) {
    return begin(user,"login");
  }
  if(hasPermission(user.role,"admin.access")&&process.env.CLUB_ADMIN_MFA==="true")return begin(user,"enroll");
  await createSession(user);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await writeAuditLog({ actorUserId: user.id, action: "LOGIN_SUCCEEDED", entityType: "User", entityId: user.id, request });

  return NextResponse.json({ user: toSessionUser(user) });
}
