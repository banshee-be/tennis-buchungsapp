import { expect, test } from "vitest";
import { firstStarts } from "./day-view";
const day = {
  date: "2026-12-13",
  settings: {
    openingHour: 8,
    slotDurationMinutes: 30,
    maxBookingDurationMinutes: 120,
  },
  courts: [
    {
      id: 1,
      name: "A",
      slotMinutes: 60,
      slots: ["08:00", "08:30", "09:00", "09:30"].map((time) => ({
        time,
        status: "free",
      })),
    },
  ],
};
test("vergangene und unpassende Startzeiten überspringen", () => {
  expect(firstStarts(day, "2026-12-13T08:01:00")[0].time).toBe("09:00");
  expect(firstStarts(day, "2026-12-13T09:10:00")).toEqual([]);
});
test("keine Vorschläge bei unterbrochenen Zeiträumen", () => {
  const d = structuredClone(day);
  d.courts[0].slots[1].status = "blocked";
  expect(firstStarts(d, "2026-12-13T07:20:00")[0].time).toBe("09:00");
});

import { freeStarts } from "./day-view";
test("Tagesliste prüft Dauer, Platzraster, Belegung und Spielzeit", () => {
  const now = "2026-12-13T07:59:00";
  expect(freeStarts(day, 60, now, "morning").map((s) => s.time)).toEqual([
    "08:00",
    "09:00",
  ]);
  expect(freeStarts(day, 90, now, "all")).toEqual([]);
  expect(freeStarts(day, 60, now, "evening")).toEqual([]);
  const d = structuredClone(day);
  d.courts[0].slots[1].status = "booked";
  expect(freeStarts(d, 120, now, "all")).toEqual([]);
  expect(freeStarts(d, 60, "2026-12-13T09:00:00", "all")).toEqual([]);
});
test("Tageszeit wechselt um 12 und 17 Uhr", () => {
  const courts = [
    {
      ...day.courts[0],
      slotMinutes: 30,
      slots: ["11:30", "12:00", "16:30", "17:00"].map((time) => ({
        time,
        status: "free",
      })),
    },
  ];
  const times = (p: string) =>
    freeStarts({ ...day, courts }, 30, "2026-12-13T10:00:00", p).map(
      (s) => s.time,
    );
  expect(times("afternoon")).toEqual(["12:00", "16:30"]);
  expect(times("evening")).toEqual(["17:00"]);
});
