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
