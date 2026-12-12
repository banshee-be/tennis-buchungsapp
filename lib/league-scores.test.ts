import { expect, test } from "vitest";
import { parseScores, resultsUrl } from "./league-scores";
const row = (
  id: number,
  date: string,
  status = "anzeigen",
  score = "3:3",
  prefix = "",
) =>
  `<tr><td>Mo</td><td>${date}</td><td></td><td></td><td>H70 (4er)</td><td>MSG Europabad Marb./Wehrda</td><td>RW Fulda [Routenplan]</td><td>${score}</td><td>6:7</td><td>40:42</td><td><a href="${prefix}/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/meetingReport?meeting=${id}">${status}</a></td></tr>`;
const parse = (html: string) =>
  parseScores(
    '<div id="content">TV Europabad Marbach<table><tr><th>Matchpunkte</th></tr>' +
      html +
      "</table></div>",
    "2026-12-13",
  );
test("gleiche Spieltage, Reihenfolge, Korrekturen und doppelte Berichte", () => {
  const scores = parse(
    row(1, "10.05.2026") +
      row(2, "") +
      row(3, "31.08.2026") +
      row(3, "", "anzeigen", "4:2"),
  );
  expect(scores.map((x) => x.date)).toEqual([
    "2026-08-31",
    "2026-05-10",
    "2026-05-10",
  ]);
  expect(scores[0]).toMatchObject({
    away: "RW Fulda",
    score: "4:2",
    sets: "6:7",
  });
});
test("keine zurückgezogenen, zukünftigen, fremden oder ungespielten Begegnungen", () => {
  expect(
    parse(
      row(1, "10.05.2026", "zurückgezogen") +
        row(2, "", "anzeigen", "0:0") +
        row(3, "", "anzeigen", "2:4", "https://example.com") +
        row(4, "15.12.2026"),
    ),
  ).toEqual([]);
});
test("Zeitfenster über Jahresgrenze, falsche Quellseite ablehnen", () => {
  expect(resultsUrl("2026-12-13")).toContain("searchTimeRangeFrom=13.12.2025");
  expect(() => parseScores("Fehler", "2026-12-13")).toThrow();
});
