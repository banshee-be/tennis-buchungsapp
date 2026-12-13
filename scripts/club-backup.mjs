import { PGlite } from "@electric-sql/pglite";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  renameSync,
  statSync,
  existsSync,
} from "node:fs";
import { homedir } from "node:os";
import { gzipSync, gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
process.umask(0o077);
const base = homedir() + "/Library/Application Support/TVE-Backup",
  directory = base + "/archives";
mkdirSync(directory, { recursive: true, mode: 0o700 });
const keyFile = base + "/backup.key";
if (!existsSync(keyFile))
  writeFileSync(keyFile, randomBytes(32), { flag: "wx", mode: 0o600 });
assert.equal(statSync(keyFile).mode & 0o077, 0);
const key = readFileSync(keyFile);
const digest = (b) => createHash("sha256").update(b).digest("hex");
async function backup() {
  const url = new URL(process.env.DATABASE_URL);
  assert(
    url.hostname.endsWith(".neon.tech") && url.protocol.startsWith("postgres"),
  );
  async function query(queries) {
    const response = await fetch("https://" + url.hostname + "/sql", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(90000),
      headers: {
        "Neon-Connection-String": url.href,
        "Content-Type": "application/json",
        "Neon-Batch-Isolation-Level": "RepeatableRead",
        "Neon-Batch-Read-Only": "true",
      },
      body: JSON.stringify({
        queries: queries.map((query) => ({ query, params: [] })),
      }),
    });
    if (!response.ok) throw Error("Backup query failed " + response.status);
    return (await response.json()).results.map((q) => q.rows);
  }
  const [tables] = await query([
    "select tablename from pg_tables where schemaname='public' order by tablename",
  ]);
  const names = tables
    .map((t) => t.tablename)
    .filter((n) => n !== "_prisma_migrations");
  assert(names.every((n) => /^\w+$/.test(n)));
  const [history, ...data] = await query([
    'select migration_name,checksum from "_prisma_migrations" where finished_at is not null and rolled_back_at is null order by started_at',
    ...names.map(
      (n) => 'select row_to_json(t)::text as row from "' + n + '" t',
    ),
  ]);
  const ddl = history.map((h) => {
    assert(/^\w+$/.test(h.migration_name));
    const sql = readFileSync(
      "prisma/migrations/" + h.migration_name + "/migration.sql",
      "utf8",
    );
    assert.equal(digest(sql), h.checksum);
    return sql;
  });
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    iv,
    c.update(gzipSync(JSON.stringify({ ddl, history, names, data }))),
    c.final(),
    c.getAuthTag(),
  ]);
  const path =
    directory + "/" + new Date().toISOString().replaceAll(":", "-") + ".tve";
  writeFileSync(path + ".tmp", encrypted, { flag: "wx", mode: 0o600 });
  await verify(path + ".tmp");
  renameSync(path + ".tmp", path);
  const target=process.env.CLUB_BACKUP_DIR;
  if(target){
    assert(target.startsWith("/") && statSync(target).isDirectory());
    const copy=target+"/"+path.split("/").pop();
    writeFileSync(copy+".tmp",encrypted,{flag:"wx",mode:0o600});
    assert.equal(digest(readFileSync(copy+".tmp")),digest(encrypted));
    await verify(copy+".tmp");
    renameSync(copy+".tmp",copy);
    console.log("Encrypted external copy verified");
  }
}
async function verify(path) {
  const buf = readFileSync(path),
    d = createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(-16));
  const { ddl, names, data } = JSON.parse(
    gunzipSync(
      Buffer.concat([d.update(buf.subarray(12, -16)), d.final()]),
    ).toString(),
  );
  const db = new PGlite();
  try {
    for (const migration of ddl) await db.exec(migration);
    const deps = (
      await db.query(
        "SELECT conrelid::regclass::text AS child,confrelid::regclass::text AS parent FROM pg_constraint WHERE contype='f'",
      )
    ).rows;
    const pending = new Set(names);
    let count = 0;
    while (pending.size) {
      const n = [...pending].find(
        (t) =>
          !deps.some(
            (e) =>
              e.child.replaceAll('"', "") === t &&
              pending.has(e.parent.replaceAll('"', "")),
          ),
      );
      assert(n && /^\w+$/.test(n));
      const rows = data[names.indexOf(n)];
      await db.query(
        'INSERT INTO "' +
          n +
          '" SELECT * FROM json_populate_recordset(NULL::"' +
          n +
          '",$1::json)',
        ["[" + rows.map((r) => r.row).join(",") + "]"],
      );
      assert.equal(
        Number(
          (await db.query('select count(*) as n from "' + n + '"')).rows[0].n,
        ),
        rows.length,
      );
      count += rows.length;
      pending.delete(n);
    }
    assert(names.includes("User") && names.includes("Booking"));
    console.log(
      new Date().toISOString(),
      names.length,
      "tables",
      count,
      "rows restored",
    );
  } finally {
    await db.close();
  }
}
try {
  if (process.argv[2]) await verify(process.argv[2]);
  else await backup();
} catch (e) {
  console.error(
    "Backup failed",
    e.code ?? e.name,
    e.stack
      ?.split("\n")
      .find((x) => x.includes("club-backup.mjs"))
      ?.trim(),
  );
  process.exitCode = 1;
}
