export async function GET() {
  try {
    const response = await fetch(
      "https://api.open-meteo.com/v1/forecast?latitude=50.82&longitude=8.74&hourly=temperature_2m,precipitation_probability&timezone=Europe%2FBerlin&forecast_days=8",
      { next: { revalidate: 3600 }, signal: AbortSignal.timeout(4500) },
    );
    if (response.ok) {
      const { hourly } = await response.json();
      return Response.json(hourly);
    }
  } catch {}
  return Response.json(null, { status: 503 });
}
