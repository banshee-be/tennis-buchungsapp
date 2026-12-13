import {dailyOperations} from "@/lib/operations";
import { leagueFeed } from "@/lib/league-feed";
import { runDailyMaintenance } from "@/lib/maintenance";

export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Nicht autorisiert." }, { status: 401 });
  }

  const [result, nuLigaResults, operations] = await Promise.all([
    runDailyMaintenance(),
    leagueFeed()
      .then((feed) => feed.scores.length)
      .catch(() => null),
    dailyOperations().then(()=>true).catch(()=>false),
  ]);
  return Response.json({ ok: true, operations, nuLigaResults, ...result });
}
