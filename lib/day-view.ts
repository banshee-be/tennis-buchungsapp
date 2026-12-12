export type Day = {
  date: string;
  settings: {
    openingHour: number;
    slotDurationMinutes: number;
    maxBookingDurationMinutes: number;
  };
  courts: {
    id: number;
    name: string;
    slotMinutes?: number | null;
    slots: { time: string; status: string }[];
  }[];
};
const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Berlin",
  dateStyle: "short",
  timeStyle: "medium",
});
export function berlinNow() {
  return clock.format(new Date()).replace(" ", "T");
}
export function firstStarts(day: Day, now: string) {
  const step = day.settings.slotDurationMinutes;
  return day.courts
    .flatMap((court) => {
      const unit = court.slotMinutes || step;
      const possible = Array.from(
        { length: Math.floor(day.settings.maxBookingDurationMinutes / step) },
        (_, i) => (i + 1) * step,
      ).filter((m) => m % unit === 0);
      const duration = possible.find((m) => m >= 60) ?? possible[0];
      if (!duration) return [];
      const count = duration / step;
      const slot = court.slots.find(
        ({ time }, i) =>
          day.date + "T" + time + ":00" > now &&
          (i * step) % unit === 0 &&
          i + count <= court.slots.length &&
          court.slots.slice(i, i + count).every((x) => x.status === "free"),
      );
      return slot ? [{ court, time: slot.time, duration }] : [];
    })
    .sort((a, b) => a.time.localeCompare(b.time));
}
