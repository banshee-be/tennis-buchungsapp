import { it, expect } from "vitest";
import { charge, draw } from "./operations";
import { courtQuote } from "./court-options";
import { batchSepa } from "./sepa";
import { load } from "cheerio";
it("preserves individual fees and separates work compensation", () => {
  const m = {
    annualFeeCents: 0,
    contractType: "FULL_MEMBER",
    workHoursRequired: 8,
    workHoursDone: 3,
  };
  expect(charge(m, { FULL_MEMBER: 5000, work: 1200 })).toEqual({
    base: 0,
    hours: 5,
    extra: 6000,
  });
  expect(charge({ ...m, annualFeeCents: null }, {}).base).toBeNull();
});
it("draws every participant once, including byes", () => {
  for (let n = 2; n < 80; n++) {
    const a = Array.from({ length: n }, (_, i) => String(i)),
      games = draw(a);
    expect(games.flat().sort()).toEqual(a.sort());
    expect(games.length).toBe(2 ** (Math.ceil(Math.log2(n)) - 1));
  }
});
it("applies peak rates only during peak time and limits rentals", () => {
  const c = {
    sport: "PADEL",
    hourlyRateCents: 1800,
    peakFrom: 17,
    peakTo: 20,
    peakRate: 3000,
    slotMinutes: 30,
    rentalCents: 250,
    lightCents: 0,
    racketStock: 2,
  };
  expect(courtQuote(c, 1000, 60, 510, false, 1, false, 8)).toBe(2650);
  expect(courtQuote(c, 1000, 60, 510, false, 3, false, 8)).toBeNull();
});
it("batches two debits with totals and rejects duplicates", () => {
  const a = {
    fee: { id: "a", year: 2026, cents: 2500, number: null, name: "A" },
    fields: {
      creditor: "TV",
      debtor: "A",
      creditorId: "DE98ZZZ09999999999",
      iban: "DE89370400440532013000",
      creditorIban: "DE89370400440532013000",
      mandate: "A",
      signed: "2020-01-01",
      due: "2099-12-01",
      sequence: "RCUR",
    },
  };
  const b = {
    fee: { ...a.fee, id: "b" },
    fields: { ...a.fields, mandate: "B" },
  };
  const xml = load(batchSepa([a, b]), { xml: true });
  expect(xml("GrpHdr CtrlSum").text()).toBe("50.00");
  expect(xml("PmtInf")).toHaveLength(2);
  expect(() => batchSepa([a, a])).toThrow();
});
