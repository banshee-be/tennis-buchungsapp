import { createHmac, timingSafeEqual } from "node:crypto";
import { headers, cookies } from "next/headers";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  hasPermission,
  normalizeRole,
  permissionsForRole,
  type AppRole,
  type Permission,
} from "@/lib/permissions";

const COOKIE_NAME = "tennis_session";

export function isAccountActive(
  user: Pick<User, "isActive" | "lifecycleStatus" | "archivedAt">,
) {
  return user.isActive && user.lifecycleStatus === "ACTIVE" && !user.archivedAt;
}

export type UserRole = AppRole;
export type MembershipType = "MEMBER" | "EXTERNAL";
export type MembershipStatus = "PENDING" | "VERIFIED" | "REJECTED";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  membershipType: MembershipType;
  membershipStatus: MembershipStatus;
  memberNumber?: string | null;
  permissions: Permission[];
};

function getSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret && process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET fehlt in der Produktionsumgebung.");
  }
  return secret || "dev-secret-change-me-before-production";
}

function sign(payload: string) {
  return createHmac("sha256", getSecret()).update(payload).digest("base64url");
}

function verifySignature(payload: string, signature: string) {
  const expected = sign(payload);
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(signature);

  if (expectedBuffer.length !== actualBuffer.length) {
    return false;
  }

  return timingSafeEqual(expectedBuffer, actualBuffer);
}

export function toSessionUser(
  user: Pick<
    User,
    | "id"
    | "name"
    | "email"
    | "role"
    | "membershipType"
    | "membershipStatus"
    | "memberNumber"
  >,
): SessionUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: normalizeRole(user.role),
    membershipType: user.membershipType === "MEMBER" ? "MEMBER" : "EXTERNAL",
    membershipStatus:
      user.membershipStatus === "PENDING" ||
      user.membershipStatus === "REJECTED"
        ? user.membershipStatus
        : "VERIFIED",
    memberNumber: user.memberNumber,
    permissions: permissionsForRole(user.role),
  };
}

export async function createSession(
  user: Pick<User, "id" | "role" | "sessionVersion">,
  secondFactor = false,
) {
  const maxAge = hasPermission(user.role, "admin.access")
    ? 12 * 60 * 60
    : 14 * 24 * 60 * 60;
  const issuedAt = Math.floor(Date.now() / 1000);
  const agent = (await headers()).get("user-agent") || "";
  const device = await prisma.authChallenge.create({
    data: {
      purpose: "device",
      userId: user.id,
      version: user.sessionVersion,
      expiresAt: new Date((issuedAt + maxAge) * 1000),
      challenge:
        (agent.match(/iPhone|iPad|Android|Macintosh|Windows|Linux/)?.[0] ||
          "Browser") +
        " · " +
        new Date().toISOString(),
    },
  });
  const payload = Buffer.from(
    JSON.stringify({
      device: device.id,
      id: user.id,
      version: user.sessionVersion,
      secondFactor,
      issuedAt,
      expiresAt: issuedAt + maxAge,
    }),
  ).toString("base64url");
  const token = `${payload}.${sign(payload)}`;
  const cookieStore = await cookies();
  const embeddedCookieMode = process.env.EMBEDDED_COOKIE_MODE === "true";

  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: embeddedCookieMode ? "none" : "lax",
    secure: process.env.NODE_ENV === "production" || embeddedCookieMode,
    path: "/",
    maxAge,
  });
}

export async function currentDevice(): Promise<string | null> {
  const [p, s] = ((await cookies()).get(COOKIE_NAME)?.value || "").split(".");
  if (!p || !s || !verifySignature(p, s)) return null;
  return JSON.parse(Buffer.from(p, "base64url").toString()).device || null;
}
export async function clearSession() {
  const cookieStore = await cookies();
  const id = await currentDevice();
  if (id)
    await prisma.authChallenge.deleteMany({ where: { id, purpose: "device" } });
  cookieStore.delete(COOKIE_NAME);
}

export async function readSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;

  if (!token) {
    return null;
  }

  const [payload, signature] = token.split(".");

  if (!payload || !signature || !verifySignature(payload, signature)) {
    return null;
  }

  let claims: {
    device?: string;
    secondFactor?: boolean;
    id?: string;
    version?: number;
    expiresAt?: number;
  } | null;
  try {
    claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (
    !claims ||
    typeof claims.id !== "string" ||
    !Number.isInteger(claims.version) ||
    typeof claims.expiresAt !== "number" ||
    claims.expiresAt <= Math.floor(Date.now() / 1000)
  ) {
    return null;
  }
  if (
    claims.device &&
    !(await prisma.authChallenge.findFirst({
      where: { id: claims.device, userId: claims.id, purpose: "device" },
    }))
  )
    return null;
  const user = await prisma.user.findUnique({ where: { id: claims.id } });
  if (
    user &&
    process.env.CLUB_ADMIN_MFA === "true" &&
    hasPermission(user.role, "admin.access") &&
    claims.secondFactor !== true
  )
    return null;
  return user &&
    user.passwordHash &&
    isAccountActive(user) &&
    user.sessionVersion === claims.version
    ? toSessionUser(user)
    : null;
}

export async function requireSession() {
  const session = await readSession();

  if (!session) {
    throw new Response("Nicht angemeldet", { status: 401 });
  }

  return session;
}

export async function requireAdmin() {
  const session = await requireSession();
  if (!hasPermission(session.role, "admin.access")) {
    throw new Response("Kein Zugriff auf den Admin-Bereich", { status: 403 });
  }

  return session;
}

export async function requirePermission(permission: Permission) {
  const admin = await requireAdmin();
  if (!hasPermission(admin.role, permission)) {
    throw new Response("Keine Berechtigung für diese Aktion", { status: 403 });
  }
  return admin;
}

export function isVerifiedMember(
  user:
    | Pick<User, "membershipType" | "membershipStatus">
    | SessionUser
    | null
    | undefined,
) {
  return (
    user?.membershipType === "MEMBER" && user.membershipStatus === "VERIFIED"
  );
}
