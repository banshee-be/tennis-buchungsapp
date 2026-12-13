import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { POST as register } from "@/app/api/auth/register/route";
import { POST as requestReset } from "@/app/api/auth/password-reset/request/route";
import { createSession, readSession } from "@/lib/session";
import { middleware } from "@/middleware";

const mocks = vi.hoisted(() => ({
  device:vi.fn(),offline: vi.fn(), find: vi.fn(), create: vi.fn(), token: vi.fn(), mail: vi.fn(), set: vi.fn(), get: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    authChallenge:{create:async()=>({id:"test-device"}),findFirst:mocks.device},
    user: { findMany:mocks.offline, findUnique: mocks.find, create: mocks.create },
    passwordResetToken: { create: mocks.token }
  }
}));
vi.mock("next/headers", () => ({ headers:async()=>new Headers(),cookies: async () => ({ set: mocks.set, get: mocks.get }) }));
vi.mock("@/lib/email", () => ({
  getPublicAppUrl: () => "https://club.example",
  sendAccountActivationEmail: mocks.mail,
  sendPasswordResetEmail: mocks.mail
}));
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: async () => ({ limited: false }), getClientIp: () => "127.0.0.1"
}));

const user = {
  id: "member", name: "Mitglied", email: "member@example.org", role: "USER",
  membershipType: "MEMBER", membershipStatus: "VERIFIED", passwordHash: "stored-hash",
  isActive: true, archivedAt: null, lifecycleStatus: "ACTIVE", sessionVersion: 1
};

function request(path: string, origin = "https://club.example") {
  return new NextRequest(`https://club.example${path}`, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ email: user.email, name: user.name, membershipType: "MEMBER" })
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.device.mockResolvedValue({id:"test-device"});
  mocks.offline.mockResolvedValue([]);
  mocks.mail.mockResolvedValue(undefined);
  mocks.set.mockImplementation((_name, value) => mocks.get.mockReturnValue({ value }));
});

it("blocks public activation of pre-created accounts", async () => {
  mocks.find.mockResolvedValue({ ...user, passwordHash: null, role: "ADMIN" });
  expect((await register(request("/api/auth/register"))).status).toBe(200);
  expect((await requestReset(request("/api/auth/password-reset/request"))).status).toBe(200);
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.token).not.toHaveBeenCalled();
  expect(mocks.mail).not.toHaveBeenCalled();
});

it("sends an activation link without granting a session or role", async () => {
  mocks.find.mockResolvedValue(null);
  expect((await register(request("/api/auth/register"))).status).toBe(200);
  const data = mocks.create.mock.calls[0][0].data;
  expect(data.passwordHash).toBeUndefined();
  expect(data.role).toBeUndefined();
  expect(data.membershipStatus).toBe("PENDING");
  const token = new URL(mocks.mail.mock.calls[0][1]).searchParams.get("token");
  expect(token).toBeTruthy();
  expect(data.resetTokens.create.tokenHash).not.toBe(token);
  expect(mocks.set).not.toHaveBeenCalled();
});

it("revokes a single signed device session",async()=>{
 await createSession(user);
 mocks.find.mockResolvedValue(user);
 mocks.device.mockResolvedValue(null);
 expect(await readSession()).toBeNull();
});
it("rejects inactive, revoked and expired sessions", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(2_000_000_000_000);
  try {
    await createSession(user);
    mocks.find.mockResolvedValue(user);
    expect((await readSession())?.id).toBe(user.id);
    mocks.find.mockResolvedValue({ ...user, role: "ADMIN", isActive: false });
    expect(await readSession()).toBeNull();
    mocks.find.mockResolvedValue({ ...user, sessionVersion: 2 });
    expect(await readSession()).toBeNull();
    mocks.find.mockResolvedValue(user);
    clock.mockReturnValue(2_000_000_000_000 + 15 * 24 * 60 * 60 * 1000);
    expect(await readSession()).toBeNull();
  } finally {
    clock.mockRestore();
  }
});

it("only accepts browser writes from the booking site", () => {
  expect(middleware(request("/api/bookings")).status).toBe(200);
  expect(middleware(request("/api/bookings", "https://other.example")).status).toBe(403);
});

it("does not create another login for a matching offline member", async () => {
  mocks.find.mockResolvedValue(null);
  mocks.device.mockResolvedValue({id:"test-device"});
  mocks.offline.mockResolvedValue([{name:user.name}]);
  expect((await register(request("/api/auth/register"))).status).toBe(200);
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.mail).not.toHaveBeenCalled();
});
