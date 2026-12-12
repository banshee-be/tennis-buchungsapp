import { leagueFeed } from "@/lib/league-feed";
export async function GET() {
  try {
    return Response.json(await leagueFeed(), {
      headers: { "Cache-Control": "public, max-age=60" },
    });
  } catch {
    return Response.json(
      { error: "nuLiga ist vorübergehend nicht erreichbar." },
      { status: 503 },
    );
  }
}
