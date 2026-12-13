export type CourtOptions = {
  peakRate?:number|null;peakFrom?:number|null;peakTo?:number|null;racketStock?:number|null;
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
  lighting: boolean,openingHour=0,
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
  if(court.racketStock!=null&&rackets>court.racketStock)return null;
  const absolute=start+openingHour*60;
  const peak=court.sport==="PADEL"&&court.peakRate&&court.peakFrom!=null&&court.peakTo!=null?Math.max(0,Math.min(absolute+duration,court.peakTo*60)-Math.max(absolute,court.peakFrom*60)):0;
  const extras =
    rackets * court.rentalCents + (lighting ? court.lightCents : 0);
  if (member && extras) return null;
  return member
    ? 0
    : Math.round(((court.hourlyRateCents ?? base) * (duration-peak)+(court.peakRate??0)*peak) / 60) + extras;
}
