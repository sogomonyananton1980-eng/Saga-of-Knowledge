import { DatabaseSync, backup } from "node:sqlite";
import { openSync, closeSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import { cloudClient } from "../database.mjs";

const tables = { users: "id", sessions: "token", activity: "uid,event", quests: "uid,day" };

function openSource(path) {
  const db = new DatabaseSync(resolve(path), { readOnly: true });
  for (const table of Object.keys(tables)) db.prepare("SELECT * FROM " + table + " LIMIT 0").all();
  return db;
}

async function validate(query) {
  const integrity = await query("PRAGMA integrity_check");
  if (integrity.length !== 1 || integrity[0].integrity_check !== "ok") throw Error("integrity_check");
  if ((await query("PRAGMA foreign_key_check")).length) throw Error("foreign_key_check");
}

async function makeBackup(source, target) {
  // Резервируем новое имя с закрытыми правами. Уже существующий файл нельзя перезаписать.
  closeSync(openSync(target, "wx", 0o600));
  try {
    await backup(source, target);
    const copy = new DatabaseSync(target);
    try {
      // Готовим один переносимый файл по требованиям импорта Turso. Исходная база открыта только для чтения.
      if (copy.prepare("PRAGMA journal_mode=WAL").get().journal_mode !== "wal" ||
          copy.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get().busy !== 0) throw Error("checkpoint");
      await validate(sql => copy.prepare(sql).all());
    } finally { copy.close(); }
  } catch (error) {
    unlinkSync(target);
    throw error;
  }
  console.log("Создан согласованный снимок SQLite. Проверки целостности пройдены.");
}

async function verify(source, query) {
  await validate(sql => source.prepare(sql).all());
  await validate(query);
  const schemaSQL = "SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE tbl_name IN ('users','sessions','activity','quests') ORDER BY type,name";
  const same = (left, right, columns) => left.length === right.length && left.every((row, i) =>
    columns.every(column => row[column] === right[i][column]));
  if (!same(source.prepare(schemaSQL).all(), await query(schemaSQL), ["type","name","tbl_name","sql"])) throw Error("schema");
  for (const [table, order] of Object.entries(tables)) {
    const sql = `SELECT * FROM ${table} ORDER BY ${order} LIMIT 256 OFFSET ?`;
    const statement = source.prepare(sql);
    const columns = statement.columns().map(column => column.name);
    let offset = 0;
    for (;;) {
      const expected = statement.all(offset);
      const actual = await query(sql, [offset]);
      if (!same(expected, actual, columns)) throw Error("rows:" + table);
      offset += expected.length;
      if (expected.length < 256) break;
    }
    console.log(`${table}: ${offset}`);
  }
  console.log("Схема, индексы и записи совпадают.");
}

const [mode, sourcePath, target] = process.argv.slice(2);
if (!["backup", "verify"].includes(mode) || !sourcePath || !target || (mode === "backup" && target === "--turso")) {
  console.error("node scripts/storage.mjs backup SOURCE NEW_SNAPSHOT | verify SNAPSHOT (--turso | LOCAL_COPY)");
  process.exitCode = 1;
} else {
  let source, destination;
  try {
    source = openSource(sourcePath);
    if (mode === "backup") await makeBackup(source, resolve(target));
    else if (target === "--turso") {
      destination = cloudClient();
      await verify(source, async (sql, args = []) => (await destination.execute({sql, args})).rows);
    } else {
      destination = openSource(target);
      await verify(source, (sql, args = []) => destination.prepare(sql).all(...args));
    }
  } catch (error) {
    const reason = /^(integrity_check|foreign_key_check|checkpoint|schema|rows:\w+)$/.test(error.message) ? error.message :
      error.code === "EEXIST" ? "файл назначения уже существует" : "проверь путь, права доступа и подключение";
    console.error("Операция не завершена: " + reason + ".");
    process.exitCode = 1;
  } finally {
    destination?.close();
    source?.close();
  }
}
