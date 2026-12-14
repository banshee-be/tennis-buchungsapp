import { expect, test } from "vitest";
import { repeatDate, changeGame, fit, badges, type Game } from "./games";
const g: Game = {
  open: true,
  size: 2,
  stamp: "0",
  pending: [],
  declined: [],
  joined: [],
};
test("Einladungen reservieren Plätze, nur der Empfänger kann zusagen", () => {
  const invited = changeGame(g, [], "a", "a", "invite", "b", 2)!.game;
  expect(changeGame(invited, [], "a", "x", "join", "", 2)).toBeNull();
  expect(changeGame(invited, [], "a", "x", "accept", "", 2)).toBeNull();
  const accepted = changeGame(invited, [], "a", "b", "accept", "", 2)!;
  expect(accepted.players).toEqual(["b"]);
  expect(
    changeGame(accepted.game, accepted.players, "a", "b", "accept", "", 2),
  ).toBeNull();
  expect(
    changeGame(accepted.game, accepted.players, "a", "b", "leave", "", 2)
      ?.players,
  ).toEqual([]);
});
test("Absage gibt Platz frei, kein unbefugtes Öffnen", () => {
  const result = changeGame(
    { ...g, pending: ["b"] },
    [],
    "a",
    "b",
    "decline",
    "",
    2,
  )!;
  expect(changeGame(result.game, [], "a", "c", "join", "", 2)?.players).toEqual(
    ["c"],
  );
  expect(changeGame(g, [], "a", "b", "open", "", 4)).toBeNull();
  expect(
    changeGame({ ...g, open: false }, [], "a", "b", "join", "", 2),
  ).toBeNull();
});
test("Partner brauchen gemeinsame Zeit, Freigabe und ähnliche Stärke", () => {
  const p = {
    level: 1,
    times: [1, 3],
    goal: 10,
    year: 2026,
    visible: true,
    ranked: false,
  };
  expect(fit(p, { ...p, level: 2, times: [3, 4] }).common).toEqual([3]);
  for (const b of [{ visible: false }, { level: 3 }, { times: [5] }])
    expect(fit(p, { ...p, ...b }).score).toBe(0);
  expect(badges(5)).toHaveLength(2);
});
test("Wiederholen findet nächsten Folgetermin nach Jahres- und Zeitwechsel", () => {
  expect(repeatDate("2026-12-29T10:00:00.000Z", "2026-12-14T11:00:00")).toBe(
    "2027-01-05",
  );
  expect(repeatDate("2026-03-22T10:00:00.000Z", "2026-03-29T10:01:00")).toBe(
    "2026-04-05",
  );
});
