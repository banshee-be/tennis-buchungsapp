import {
  existsSync,
  statSync,
  writeFileSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
const base = homedir() + "/Library/Application Support/TVE-Backup/",
  state = base + "monitor.txt";
const errors = [];
for (const path of ["/api/health", "/buchen"]) {
  try {
    const r = await fetch("https://tennis-buchungsapp.vercel.app" + path, {
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (
      !r.ok ||
      !(path === "/buchen"
        ? (await r.text()).includes("inhalt")
        : (await r.json()).ok)
    )
      throw Error();
  } catch {
    errors.push(path === "/buchen" ? "Buchungsseite" : "Datenbank oder App");
  }
}
for (const dir of [base + "archives", process.env.CLUB_BACKUP_DIR].filter(
  Boolean,
)) {
  try {
    if (
      !readdirSync(dir).some(
        (f) =>
          f.endsWith(".tve") &&
          Date.now() - statSync(dir + "/" + f).mtimeMs < 36 * 3600000,
      )
    )
      throw Error();
  } catch {
    errors.push(
      dir.startsWith(base) ? "Lokale Sicherung" : "Externe Sicherung",
    );
  }
}
const previous = existsSync(state) ? readFileSync(state, "utf8") : "OK";
const message = errors.length ? "Bitte prüfen – " + errors.join(", ") : "OK";
if (previous !== message)
  execFileSync("/usr/bin/osascript", [
    "-e",
    'display notification "' + message + '" with title "TV Europabad Marbach"',
  ]);
writeFileSync(state, message);
console.log(message);
