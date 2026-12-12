import { handleRoute, jsonError } from "@/lib/http";
import { passkeyRequest } from "@/lib/passkey";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
export async function POST(request: Request) {
  return handleRoute(async () => {
    if ((await checkRateLimit("passkey:" + getClientIp(request), 30)).limited)
      return jsonError("Bitte später erneut versuchen.", 429);
    const body = await request.json().catch(() => null);
    return body
      ? passkeyRequest(body, request)
      : jsonError("Ungültige Anfrage.");
  });
}
