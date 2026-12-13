import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { prisma } from "./prisma";
import {
  isAccountActive,
  requireSession,
  createSession,
  toSessionUser,
} from "./session";
import { writeAuditLog } from "./audit";
import { hasPermission } from "./permissions";
import { getPublicAppUrl } from "./email";
import { jsonError } from "./http";

function relyingParty() {
  const site = new URL(getPublicAppUrl());
  return { rpID: site.hostname, origin: site.origin };
}
export async function begin(
  user: { id: string; email: string; sessionVersion: number },
  purpose: "register" | "enroll" | "replace" | "login" | "passwordless",
) {
  const { rpID } = relyingParty();
  const keys = await prisma.passkey.findMany({
    where: { userId: user.id },
    select: { id: true },
  });
  const options =
    purpose === "register" || purpose === "enroll" || purpose === "replace"
      ? await generateRegistrationOptions({
          rpName: "TV Europabad Marbach",
          rpID,
          userName: user.email,
          userID: new TextEncoder().encode(user.id),
          excludeCredentials: keys,
          authenticatorSelection: {
            userVerification: "required",
            residentKey: "preferred",
          },
        })
      : await generateAuthenticationOptions({
          rpID,
          userVerification: "required",
          allowCredentials: keys,
        });
  const challenge = await prisma.authChallenge.create({
    data: {
      purpose,
      userId: user.id,
      version: user.sessionVersion,
      challenge: options.challenge,
      expiresAt: new Date(Date.now() + 180000),
    },
  });
  return Response.json({
    options,
    challengeId: challenge.id,
    enroll: purpose === "enroll" || purpose === "replace",
  });
}
export async function passkeyRequest(
  body: Record<string, unknown>,
  request: Request,
) {
  const reject = () =>
    jsonError("Passkey-Prüfung fehlgeschlagen oder abgelaufen.", 401);
  if (body.action === "register") {
    const session = await requireSession();
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: session.id },
    });
    if (!isAccountActive(user) || typeof body.password !== "string")
      return reject();
    const { verifyPassword } = await import("./passwords");
    if (
      !user.passwordHash ||
      !(await verifyPassword(body.password, user.passwordHash))
    )
      return reject();
    return begin(user, "register");
  }
  if (body.action === "passwordless" && typeof body.email === "string") {
    const user = await prisma.user.findUnique({
      where: { email: body.email.trim().toLowerCase() },
    });
    if (
      !user ||
      !isAccountActive(user) ||
      hasPermission(user.role, "admin.access")
    )
      return reject();
    return begin(user, "passwordless");
  }
  if (
    typeof body.challengeId !== "string" ||
    !body.response ||
    typeof body.response !== "object"
  )
    return reject();
  const challenge = await prisma.authChallenge.findUnique({
    where: { id: body.challengeId },
    include: { user: true },
  });
  if (
    !challenge ||
    !["login", "register", "passwordless", "enroll", "replace"].includes(
      challenge.purpose,
    ) ||
    challenge.expiresAt <= new Date() ||
    !isAccountActive(challenge.user) ||
    challenge.user.sessionVersion !== challenge.version
  )
    return reject();
  const consumed = await prisma.authChallenge.deleteMany({
    where: { id: challenge.id },
  });
  if (!consumed.count) return reject();
  const { user, purpose } = challenge;
  const { rpID, origin } = relyingParty();
  const checks = {
    expectedChallenge: challenge.challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
  };
  if (purpose === "register" || purpose === "enroll" || purpose === "replace") {
    if (purpose === "register" && (await requireSession()).id !== user.id)
      return reject();
    if (
      purpose === "enroll" &&
      (!hasPermission(user.role, "admin.access") ||
        (await prisma.passkey.count({ where: { userId: user.id } })))
    )
      return reject();
    const result = await verifyRegistrationResponse({
      ...checks,
      response: body.response as Parameters<
        typeof verifyRegistrationResponse
      >[0]["response"],
    }).catch(() => null);
    if (!result?.verified) return reject();
    const key = result.registrationInfo.credential;
    const updated = await prisma.user.update({
      where: { id: user.id, sessionVersion: challenge.version },
      data: {
        sessionVersion: { increment: 1 },
        passkeys: {
          ...(purpose === "replace" ? { deleteMany: {} } : {}),
          create: {
            id: key.id,
            publicKey: Buffer.from(key.publicKey),
            counter: key.counter,
          },
        },
      },
    });
    await createSession(updated, true);
    await writeAuditLog({
      actorUserId: user.id,
      action: "PASSKEY_REGISTERED",
      entityType: "User",
      entityId: user.id,
      request,
    });
    return Response.json({
      message: "Passkey gespeichert.",
      user: toSessionUser(updated),
    });
  }
  if (
    purpose !== "login" &&
    (purpose !== "passwordless" || hasPermission(user.role, "admin.access"))
  )
    return reject();
  const response = body.response as Parameters<
    typeof verifyAuthenticationResponse
  >[0]["response"];
  if (typeof response.id !== "string") return reject();
  const key = await prisma.passkey.findUnique({ where: { id: response.id } });
  if (!key || key.userId !== user.id) return reject();
  const result = await verifyAuthenticationResponse({
    ...checks,
    response,
    credential: {
      id: key.id,
      publicKey: new Uint8Array(key.publicKey),
      counter: Number(key.counter),
    },
  }).catch(() => null);
  if (!result?.verified) return reject();
  const changed = await prisma.passkey.updateMany({
    where: { id: key.id, counter: key.counter },
    data: { counter: result.authenticationInfo.newCounter },
  });
  if (!changed.count) return reject();
  await prisma.user.update({
    where: { id: user.id, sessionVersion: challenge.version },
    data: { lastLoginAt: new Date() },
  });
  await writeAuditLog({
    actorUserId: user.id,
    action: "PASSKEY_LOGIN",
    entityType: "User",
    entityId: user.id,
    request,
  });
  await createSession(user, true);
  return Response.json({ user: toSessionUser(user) });
}
