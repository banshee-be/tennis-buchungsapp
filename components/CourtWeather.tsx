"use client";
import { useEffect, useState } from "react";
type Forecast = {
  time: string[];
  temperature_2m: number[];
  precipitation_probability: number[];
};
export function CourtWeather({ date, time }: { date: string; time: string }) {
  const [weather, set] = useState<Forecast | null>();
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/club/weather", { signal: ctrl.signal })
      .then((r) => r.json())
      .then(set)
      .catch(() => {
        if (!ctrl.signal.aborted) set(null);
      });
    return () => ctrl.abort();
  }, []);
  const i = weather?.time?.indexOf(date + "T" + time.slice(0, 2) + ":00") ?? -1;
  return (
    <small>
      {weather&&i>=0&&weather.precipitation_probability[i]>=65&&<strong>Erhöhtes Regenrisiko · </strong>}
      {weather && i >= 0
        ? weather.temperature_2m[i] +
          " °C · " +
          weather.precipitation_probability[i] +
          " % Regenrisiko · "
        : "Wetter derzeit nicht verfügbar · "}
      <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
        Open-Meteo
      </a>
    </small>
  );
}
