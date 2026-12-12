import { load } from "cheerio";
export const meetings =
  "https://htv.liga.nu/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/clubMeetings?club=24835";
export type Score = {
  date: string;
  league: string;
  home: string;
  away: string;
  score: string;
  sets: string;
  report: string;
};
export function resultsUrl(today: string) {
  const url = new URL(meetings);
  const from = new Date(today + "T12:00Z");
  from.setUTCDate(from.getUTCDate() - 365);
  const german = (d: string) => d.split("-").reverse().join(".");
  for (const [k, v] of Object.entries({
    searchType: "1",
    searchTimeRangeFrom: german(from.toISOString().slice(0, 10)),
    searchTimeRangeTo: german(today),
    selectedTeamId: "WONoSelectionString",
    searchMeetings: "Suchen",
  }))
    url.searchParams.set(k, v);
  return url.toString();
}
export function parseScores(html: string, today: string) {
  const $ = load(html),
    results = new Map<string, Score>();
  const content = $("#content");
  if (!/Europabad Marbach/i.test(content.text()))
    throw Error("Verein nicht gefunden");
  if (!content.find("th").text().includes("Matchpunkte")) {
    if (/keine Begegnungen gefunden/i.test(content.text())) return [];
    throw Error("Ergebnistabelle fehlt");
  }
  content.find("table").each((_, t) => {
    if (!$(t).find("th").text().includes("Matchpunkte")) return;
    let date = "";
    $(t)
      .find("tr")
      .each((_, tr) => {
        const row = $(tr),
          cells = row
            .children("td")
            .toArray()
            .map((td) =>
              $(td)
                .text()
                .replace(/\[Routenplan\]/gi, "")
                .replace(/\s+/g, " ")
                .trim(),
            );
        if (cells.length < 9) return;
        const m = cells
          .slice(0, -7)
          .join(" ")
          .match(/(\d{2})\.(\d{2})\.(\d{4})/);
        if (m) date = m[3] + "-" + m[2] + "-" + m[1];
        const [league, home, away, points, sets, , status] = cells.slice(-7);
        const score = points.replace(/\s/g, "");
        if (
          !date ||
          date > today ||
          !home ||
          !away ||
          !/Europabad/i.test(home + " " + away) ||
          !/^[0-9]{1,2}:[0-9]{1,2}$/.test(score) ||
          score === "0:0" ||
          /zurückgezogen|abgesagt|verlegt/i.test(status)
        )
          return;
        const href = row.find('a[href*="/meetingReport?"]').attr("href");
        if (!href) return;
        let report: URL;
        try {
          report = new URL(href, meetings);
        } catch {
          return;
        }
        const id = report.searchParams.get("meeting");
        if (
          report.origin !== "https://htv.liga.nu" ||
          report.username ||
          report.password ||
          report.pathname !==
            new URL(meetings).pathname.replace(
              "clubMeetings",
              "meetingReport",
            ) ||
          !id ||
          !/^\d+$/.test(id)
        )
          return;
        results.set(id, {
          date,
          league,
          home,
          away,
          score,
          sets: /^\d+:\d+$/.test(sets) ? sets : "",
          report: report.href,
        });
      });
  });
  return [...results.values()].sort((a, b) => b.date.localeCompare(a.date));
}
