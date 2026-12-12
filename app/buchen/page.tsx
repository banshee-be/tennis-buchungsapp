import { BookingBoard } from "@/components/BookingBoard";

export default async function BookingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { date, court, time, duration } = await searchParams;
  const initial =
    typeof date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    typeof time === "string" &&
    /^\d{2}:\d{2}$/.test(time) &&
    Number.isInteger(Number(court)) &&
    Number.isInteger(Number(duration)) &&
    Number(duration) > 0 &&
    Number(duration) <= 1440
      ? { date, time, court: Number(court), duration: Number(duration) }
      : undefined;
  return (
    <section className="page-shell">
      <div className="section-heading">
        <p className="eyebrow booking-page-eyebrow">TV Europabad Marbach</p>
        <h1>Platz buchen</h1>
        <p className="booking-page-description">
          <span className="desktop-only">
            Wähle die Spieldauer und tippe auf eine freie Startzeit.
          </span>
          <span className="mobile-only">Wähle Datum, Dauer und Platz.</span>
        </p>
      </div>
      <BookingBoard key={JSON.stringify(initial)} initial={initial} />
    </section>
  );
}
