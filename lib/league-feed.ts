import { unstable_cache } from "next/cache";
import { berlinNow } from "./day-view";
import { resultsUrl, parseScores } from "./league-scores";
export const leagueFeed = unstable_cache(
  async () => {
    const today = berlinNow().slice(0, 10),
      url = resultsUrl(today);
    const r = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(8500),
      redirect: "error",
    });
    if (!r.ok) throw Error("nuLiga nicht erreichbar");
    const scores = parseScores(await r.text(), today);
    return { scores, url, updated: new Date().toISOString() };
  },
  ["htv-24835-results-v1"],
  { revalidate: 3600 },
);
