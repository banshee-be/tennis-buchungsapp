import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { hash } from "bcryptjs";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
const db = await PGlite.create();
const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 55478 });
const url = "postgresql://postgres@127.0.0.1:55478/postgres?connection_limit=1";
const base = "http://localhost:38319";
let app;
const client = new PrismaClient({ datasourceUrl: url });
try {
  for (const f of readdirSync("prisma/migrations")
    .filter((f) => /^2/.test(f))
    .sort())
    await db.exec(
      readFileSync("prisma/migrations/" + f + "/migration.sql", "utf8"),
    );
  await server.start();
  const password = randomBytes(20).toString("hex");
  const passwordHash = await hash(password, 10);
  for (const role of ["USER", "ADMIN"])
    await client.user.create({
      data: {
        name: "Test " + role,
        email: role.toLowerCase() + "@example.invalid",
        role,
        passwordHash,
        membershipType: "MEMBER",
        membershipStatus: "VERIFIED",
      },
    });
  await client.court.create({ data: { name: "Platz A" } });
  await client.settings.create({
    data: { id: "default", maxAdvanceBookingDaysMember: 21 },
  });
  await client.registryReview.create({
    data: {
      name: "Test Name",
      ref: "check",
      reason: "Prüfen",
      birthYear: 1987,
    },
  });
  await client.$disconnect();
  await db.exec("DEALLOCATE ALL");
  app = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      "38319",
    ],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        DATABASE_URL: url,
        APP_URL: base,
        NEXT_PUBLIC_APP_URL: base,
        AUTH_SECRET: randomBytes(32).toString("hex"),
        RESEND_API_KEY: "",
        EMAIL_FROM: "",
        PAYPAL_CLIENT_SECRET: "",
        PAYPAL_CLIENT_ID: "",
        NODE_ENV: "production",
      },
    },
  );
  for (let i = 0; i < 80; i++) {
    if (app.exitCode !== null) throw Error("Server beendet");
    if (
      await fetch(base + "/verein")
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await delay(200);
  }
  let cookie = "";
  async function call(
    path,
    body,
    status = 200,
    method = body ? "POST" : "GET",
  ) {
    const r = await fetch(base + "/api/" + path, {
      method,
      headers: { origin: base, "content-type": "application/json", cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => null);
    assert.equal(r.status, status, path + " " + r.status + " " + data?.error);
    cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return data;
  }
  let userCookie;
  for (const role of ["user", "admin"]) {
    cookie = "";
    await call("auth/login", { email: role + "@example.invalid", password });
    const club = await call("club");
    const account = await call("account");
    assert.equal(account.devices.length, 1);
    assert.equal(account.current, account.devices[0].id);
    assert.equal((await call("health")).ok, true);
    await call("account", { action: "birthday", enabled: true });
    assert.equal((await call("account")).birthday, true);
    await call("account", { action: "birthday", enabled: false });
    assert.ok(club.places[0].blocks);
    assert.ok(club.card.startsWith("data:image/"));
    assert.ok(club.member);
    await call("club", {
      action: "Profil",
      street: "Test",
      phoneNumber: "",
      city: "Marburg",
      postalCode: "35041",
    });
    const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    if (role === "user") {
      await call("club", { action: "Regensperre", minutes: 60 }, 400);
      await call("admin/statistics", null, 403);
      await call("operations", { action: "rates", rates: { work: 200 } }, 403);
      assert.equal((await call("operations")).people.length, 0);
      await call("club", { action: "Meldung", title: "Test" }, 403);
      await call("club", { action: "Ergebnis", title: "Test" }, 403);
      userCookie = cookie;
      const partner = club.people.find((p) => p.id !== club.s.id);
      await call("club", { action: "Favorit", ref: partner.id });
      await call("club", { action: "Lieblingsplatz", ref: "1" });
      const preferred = await call("club/players?favorites=1");
      assert.deepEqual(preferred.courts, [1]);
      assert.equal(preferred.people[0].favorite, true);
      const booking = await call("bookings", {
        date: day,
        startTime: "12:00",
        durationMinutes: 60,
        courtId: 1,
        players: [club.people.find((p) => p.id !== club.s.id).id],
      });
      assert.equal(booking.requiresPayment, false);
      assert.equal((await call("club/home")).next.court.name, "Platz A");
      assert.equal((await call("club")).bookings.length, 1);
      await call("club", { action: "Spielersuche", title: "Mittwoch" });
      const row = (await call("bookings")).bookings[0];
      const move = {
        date: day,
        courtId: 1,
        id: row.id,
        version: row.updatedAt,
        startTime: "13:00",
      };
      await call("bookings/move", move);
      await call("bookings/move", move, 409);
      assert.equal(
        (await call("bookings")).bookings[0].startTime.slice(11, 16),
        "13:00",
      );
      assert.equal((await call("life")).people.length, 0);
      await call(
        "life",
        { action: "Gruppe", title: "Test", ids: [club.s.id] },
        409,
      );
      const reservation = {
        action: "Clubhaus",
        date: day + "T10:00",
        minutes: 60,
        title: "Test",
      };
      await call("life", reservation);
      await call("life", { ...reservation, date: day + "T10:30" }, 409);
      await call("life", { ...reservation, date: day + "T11:00" });
    } else {
      const ids = [club.s.id];
      const change = await call("life", {
        action: "Arbeitsstunden",
        minutes: 5,
        ids,
      });
      await call("life", { action: "Rückgängig", ref: change.undo });
      await call("life", { action: "Rückgängig", ref: change.undo }, 409);
      await call("life", { action: "Gruppe", ids, title: "Jugend" });
      const group = (await call("life")).rows.find((r) => r.kind === "Gruppe");
      await call("life", {
        action: "Teilnahme",
        ref: group.id,
        ids,
        date: "2026-01-02T10:00",
      });
      await call("life", { action: "Storno", ref: group.id });
      await call("club", {
        action: "Arbeitseinsatz",
        title: "Pflege",
        date: day + "T09:00",
        minutes: 90,
      });
      await call("club", {
        action: "Serie",
        title: "Training",
        ref: "1",
        date: day + "T15:00",
        minutes: 60,
        count: 3,
      });
      assert.ok((await call("admin/statistics")).series);
      assert.ok(
        (await call("auth/passkey", { action: "register", password }))
          .challengeId,
      );
    }
    if (role === "admin") {
      await call("operations", {
        action: "rates",
        rates: { work: 1000, FULL_MEMBER: 2200 },
      });
      await call("operations", { action: "poll", title: "Sommerfest?" });
      const testOps = await call("operations");
      assert.equal(testOps.rates.work, 1000);
      assert.equal(testOps.reports.length, 2);
      const vote = { action: "vote", ref: testOps.feed[0].id, choice: "YES" };
      await call("operations", vote);
      await call("operations", vote);
      assert.equal((await call("operations")).feed[0].yes, 1);
      const offline = (await call("admin/users", { name: "Mia Muster" }, 201))
        .user;
      const path = "admin/users/" + offline.id;
      await call("admin/users", { name: "Muster, Mia" }, 409);
      await call(
        path,
        { birthYear: 1987, membershipStatus: "VERIFIED" },
        200,
        "PATCH",
      );
      await call("admin/users/registry", {
        id: offline.id,
        ref: "check",
        name: "Test Name",
      });
      await call(
        "admin/users/registry",
        { id: offline.id, ref: "check", name: "Test Name" },
        409,
      );
      const profile = (await call("admin/users")).users.find(
        (u) => u.id === offline.id,
      );
      assert.equal(profile.registryRef, "check");
      assert.equal(profile.hasAccount, false);
      assert.equal(profile.email, "");
      assert.equal(profile.birthYear, 1987);
      assert(!(await call("club/players")).some((u) => u.id === offline.id));
      await call(path + "/actions", { action: "invite" }, 400);
      await call(path, { email: "user@example.invalid" }, 409, "PATCH");
      await call(path, { email: "mia@example.invalid" }, 200, "PATCH");
      await call(path, { email: "mia2@example.invalid" }, 403, "PATCH");
      await call("club", { action: "Meldung", title: "Testnachricht" });
      await call("club", { action: "Ergebnis", title: "A – B 4:2" });
      const home = await call("club/home");
      assert.equal(home.events[0].title, "Pflege");
      const adminCookie = cookie;
      const profileSettings = {
        action: "profile",
        visible: true,
        ranked: true,
        level: 2,
        times: [0, 1],
        goal: 12,
      };
      await call("club/games", profileSettings);
      cookie = userCookie;
      await call("club/games", profileSettings);
      assert.equal((await call("club/games")).partners.length, 1);
      const created = await call("bookings", {
        date: day,
        startTime: "10:00",
        durationMinutes: 60,
        courtId: 1,
      });
      const match = (await call("club/games")).matches.find(
        (m) => m.id === created.booking.id,
      );
      const ref = { id: match.id, stamp: match.stamp };
      await call("club/games", { action: "open", ...ref, size: 2 });
      await call("club/games", { action: "invite", ...ref, target: club.s.id });
      cookie = adminCookie;
      assert.equal((await call("club")).invitations, 1);
      assert.equal(
        (await call("club/games")).matches.find((m) => m.id === ref.id).invited,
        true,
      );
      await call("club/games", { action: "open", ...ref }, 409);
      await call("club/games", { action: "accept", ...ref });
      assert.equal((await call("club")).invitations, 0);
      await call("club/games", { action: "accept", ...ref }, 409);
      await call("club/games", { action: "leave", ...ref });
      await call("club/games", { action: "join", ...ref });
      cookie = userCookie;
      const nextDay = new Date(Date.parse(day) + 7 * 86400000)
        .toISOString()
        .slice(0, 10);
      const again = {
        repeatId: ref.id,
        date: nextDay,
        startTime: "10:00",
        durationMinutes: 60,
        courtId: 1,
      };
      const repeated = await call("bookings", again);
      assert.equal(repeated.booking.players.length, 0);
      await call("bookings", again, 409);
      await call("club/games", { action: "delete" });
      cookie = adminCookie;
      assert.equal((await call("club/games")).partners.length, 0);
      await call("bookings", again, 409);
      console.log("Matches, invitations, repeat and privacy OK");
      cookie = "";
      const guest = await call("club/home");
      assert.equal(guest.next, null);
      assert.equal(guest.name, null);
      assert.equal(guest.events.length, 0);
      assert.equal(guest.posts.length, 2);
      cookie = adminCookie;
      await call("club", { action: "Zurückziehen", ref: guest.posts[0].id });
      assert.equal((await call("club/home")).posts.length, 1);
    }
    console.log(role, "OK");
  }
} finally {
  app?.kill();
  await client.$disconnect();
  await server.stop();
  await db.close();
}
