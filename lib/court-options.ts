export type CourtOptions = {
  sport: string;
  hourlyRateCents: number | null;
  lightCents: number;
  rentalCents: number;
  slotMinutes: number | null;
};
export function courtQuote(
  court: CourtOptions,
  base: number,
  duration: number,
  start: number,
  member: boolean,
  rackets: number,
  lighting: boolean,
) {
  if (
    !Number.isInteger(rackets) ||
    rackets < 0 ||
    rackets > 4 ||
    !Number.isInteger(duration) ||
    duration <= 0
  )
    return null;
  if (
    court.slotMinutes &&
    (duration % court.slotMinutes || start % court.slotMinutes)
  )
    return null;
  if ((rackets && !court.rentalCents) || (lighting && !court.lightCents))
    return null;
  const extras =
    rackets * court.rentalCents + (lighting ? court.lightCents : 0);
  if (member && extras) return null;
  return member
    ? 0
    : Math.round(((court.hourlyRateCents ?? base) * duration) / 60) + extras;
}
