import { clubDaily } from "@/lib/club-daily";
import { prisma } from "@/lib/prisma";
import { dailyOperations } from "@/lib/operations";
import { leagueFeed } from "@/lib/league-feed";
import { runDailyMaintenance } from "@/lib/maintenance";

export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Nicht autorisiert." }, { status: 401 });
  }

  const [result, nuLigaResults, operations, life] = await Promise.all([
    runDailyMaintenance(),
    clubDaily()
      .then(() => true)
      .catch(() => false),
    leagueFeed()
      .then((feed) => feed.scores.length)
      .catch(() => null),
    dailyOperations()
      .then(() => true)
      .catch(() => false),
  ]);
  const ok = operations && life;
  const value = { ok, time: new Date().toISOString() };
  await prisma.clubRecord.upsert({
    where: { kind_key: { kind: "monitor", key: "daily" } },
    create: { kind: "monitor", key: "daily", value },
    update: { value },
  });
  return Response.json(
    { ok, operations, life, nuLigaResults, ...result },
    { status: ok ? 200 : 500 },
  );
}
