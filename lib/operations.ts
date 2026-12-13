import { randomInt } from "node:crypto";
import { prisma } from "./prisma";
import { localClock } from "./club";

export const verified = {
  membershipType: "MEMBER",
  membershipStatus: "VERIFIED",
  isActive: true,
  lifecycleStatus: "ACTIVE",
  archivedAt: null,
};
export const types = [
  "FULL_MEMBER",
  "FAMILY_MEMBER",
  "PASSIVE_MEMBER",
  "YOUTH_MEMBER",
  "SEASON_CARD",
] as const;
export type Rates = Record<string, number>;
export function charge(
  u: {
    contractType: string;
    annualFeeCents: number | null;
    workHoursRequired: number | null;
    workHoursDone: number;
  },
  rates: Rates,
) {
  const base = u.annualFeeCents ?? rates[u.contractType];
  const hours = Math.max(0, (u.workHoursRequired ?? 0) - u.workHoursDone);
  return {
    base: base ?? null,
    hours,
    extra: Math.round(hours * (rates.work ?? 0)),
  };
}
export function draw(ids: string[]) {
  const a = [...new Set(ids)];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  const free = 2 ** Math.ceil(Math.log2(a.length)) - a.length;
  const games: string[][] = [];
  for (let i = 0; i < free; i++) games.push([a[i]]);
  while (a.length > free) games.push(a.splice(free, 2));
  return games;
}
export function numberOf(id: string) {
  return "TVE-" + id.slice(-10).toUpperCase();
}
export async function assignNumbers() {
  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.user.findMany({
        where: { ...verified, memberNumber: null },
        select: { id: true },
      });
      for (const u of rows)
        await tx.user.updateMany({
          where: { ...verified, id: u.id, memberNumber: null },
          data: { memberNumber: numberOf(u.id) },
        });
      if (rows.length)
        await tx.auditLog.create({
          data: {
            action: "MEMBER_NUMBERS",
            entityType: "User",
            details: { count: rows.length },
          },
        });
      return rows.length;
    },
    { timeout: 20000 },
  );
}
export async function report(month: string) {
  const start = new Date(month + "-01T00:00Z"),
    end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const rows = await prisma.booking.findMany({
    where: { startTime: { gte: start, lt: end } },
    select: {
      status: true,
      startTime: true,
      durationMinutes: true,
      noShow: true,
    },
  });
  const ok = rows.filter((b) => b.status === "CONFIRMED");
  const hours: Record<string, number> = {};
  for (const b of ok) {
    const h = b.startTime.toISOString().slice(11, 16);
    hours[h] = (hours[h] ?? 0) + 1;
  }
  return {
    month,
    confirmed: ok.length,
    cancelled: rows.filter((b) => b.status === "CANCELLED").length,
    hours: ok.reduce((a, b) => a + b.durationMinutes, 0) / 60,
    missed: ok.filter((b) => b.noShow).length,
    peak: Object.entries(hours)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([time, n]) => time + " (" + n + ")")
      .join(", "),
  };
}
export async function dailyOperations() {
  const date = localClock();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - 1);
  const month = date.toISOString().slice(0, 7);
  const value = await report(month);
  await prisma.clubRecord.upsert({
    where: { kind_key: { kind: "report", key: month } },
    create: { kind: "report", key: month, value },
    update: { value },
  });
  await assignNumbers();
  const { refreshLevels } = await import("./nuliga");
  await refreshLevels();
}

// Run only when the club has explicitly enabled its check-in policy.
export async function releaseMissed(now=localClock()){
 const grace=Number(process.env.CLUB_CHECKIN_GRACE_MINUTES);
 if(!Number.isInteger(grace)||grace<10||grace>90)return 0;
 const where={status:"CONFIRMED",checkedInAt:null,userId:{not:null},user:verified,noShow:false,totalAmountCents:0,paymentStatus:"NOT_REQUIRED",startTime:{lte:new Date(+now-grace*60000)},endTime:{gt:now}};
 const rows=await prisma.booking.findMany({where,select:{id:true}});
 let count=0;
 for(const {id} of rows){
 count+=await prisma.$transaction(async tx=>{
 const result=await tx.booking.updateMany({where:{...where,id},data:{status:"CANCELLED",noShow:true,cancelReason:"Check-in-Frist abgelaufen"}});
 if(!result.count)return 0;
 await tx.bookingSlot.deleteMany({where:{bookingId:id}});
 await tx.auditLog.create({data:{entityType:"Booking",entityId:id,action:"NO_SHOW_RELEASE"}});
 return 1
 })
 }
 return count;
}
