export async function verifyCredential(
  data: { options: unknown; challengeId: string },
  register = false,
) {
  const web = await import("@simplewebauthn/browser");
  const response = register
    ? await web.startRegistration({
        optionsJSON: data.options as Parameters<
          typeof web.startRegistration
        >[0]["optionsJSON"],
      })
    : await web.startAuthentication({
        optionsJSON: data.options as Parameters<
          typeof web.startAuthentication
        >[0]["optionsJSON"],
      });
  const res = await fetch("/api/auth/passkey", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ challengeId: data.challengeId, response }),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error);
  return result;
}
