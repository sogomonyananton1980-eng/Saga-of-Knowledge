import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(scrypt);
const dbFile = process.env.SAGA_DB || join(process.env.LOCALAPPDATA || homedir(), "Saga-of-Knowledge", "saga.sqlite");
if (dbFile !== ":memory:") mkdirSync(dirname(dbFile),{recursive:true,mode:0o700});
const db = new DatabaseSync(dbFile);
db.exec(`
  PRAGMA journal_mode=WAL;
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE, name TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, uid INTEGER REFERENCES users, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS activity(uid INTEGER REFERENCES users, event TEXT, topic TEXT, kind TEXT, score INTEGER, total INTEGER, day TEXT, created TEXT, PRIMARY KEY(uid,event));
  CREATE INDEX IF NOT EXISTS activity_user ON activity(uid,topic,kind);
  CREATE TABLE IF NOT EXISTS quests(uid INTEGER REFERENCES users, day TEXT, topic TEXT, question INTEGER, done INTEGER DEFAULT 0, PRIMARY KEY(uid,day));
`);
const dayOf = (date = Date.now()) => new Date(date + 3 * 3600000).toISOString().slice(0,10);
export function fail(status, message) { throw Object.assign(new Error(message), {status}); }
const digest = token => createHash("sha256").update(token).digest("hex");
const cookieToken = req => /(?:^|;\s*)saga_sid=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || "")?.[1] || "";
export function identity(req) {
  return db.prepare("SELECT u.id,u.email,u.name FROM sessions s JOIN users u ON u.id=s.uid WHERE s.token=? AND expires>?").get(digest(cookieToken(req)), Date.now()) || null;
}
function cookie(res, token, age) {
  res.setHeader("Set-Cookie", `saga_sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${process.env.SAGA_SECURE_COOKIE === "1" ? "; Secure" : ""}`);
}
const loginAttempts = new Map();
function limitAuth(req) {
  const key = req.socket.remoteAddress;
  let slot = loginAttempts.get(key);
  if (!slot || slot.until < Date.now()) {
    for (const [address, item] of loginAttempts) if (item.until < Date.now()) loginAttempts.delete(address);
    slot = { count: 0, until: Date.now()+600000 };
    loginAttempts.set(key,slot);
  }
  if (++slot.count > 40) fail(429,"Слишком много попыток. Повтори вход через десять минут.");
}
function validName(value) {
  if (typeof value !== "string" || value.trim().length < 2 || value.trim().length > 60) fail(400,"Имя должно содержать от 2 до 60 символов.");
  return value.trim();
}
export function record(uid, event, topic, kind, score, total) {
  db.prepare("INSERT OR IGNORE INTO activity VALUES(?,?,?,?,?,?,?,?)").run(uid,event,topic,kind,score,total,dayOf(),new Date().toISOString());
}
function progress(uid) {
  return db.prepare("SELECT topic,kind,MAX(score*1.0/total) AS ratio FROM activity WHERE uid=? GROUP BY topic,kind").all(uid);
}
function daily(uid, topics) {
  const day = dayOf();
  let task = db.prepare("SELECT * FROM quests WHERE uid=? AND day=?").get(uid,day);
  if (!task) {
    const studied = new Set(progress(uid).map(entry=>entry.topic));
    const pool = [...topics.values()].filter(topic=>studied.has(topic.id));
    if (!pool.length) pool.push(topics.values().next().value);
    const n = Math.floor(Date.parse(day)/86400000);
    const topic = pool[n % pool.length];
    db.prepare("INSERT OR IGNORE INTO quests(uid,day,topic,question) VALUES(?,?,?,?)").run(uid,day,topic.id,n%topic.quiz.length);
    task = db.prepare("SELECT * FROM quests WHERE uid=? AND day=?").get(uid,day);
  }
  return task;
}
export function snapshot(user) {
  if (!user) return {user:null};
  const uid=user.id;
  const quests=db.prepare("SELECT day,topic FROM quests WHERE uid=? AND done=1 ORDER BY day DESC").all(uid);
  const days=new Set(db.prepare("SELECT DISTINCT day FROM activity WHERE uid=?").all(uid).map(r=>r.day));
  let date=Date.parse(dayOf()), streak=0;
  if (!days.has(new Date(date).toISOString().slice(0,10))) date-=86400000;
  while(days.has(new Date(date).toISOString().slice(0,10))) { streak++; date-=86400000; }
  const history=db.prepare("SELECT topic,kind,score,total,created FROM activity WHERE uid=? ORDER BY created DESC LIMIT 100").all(uid);
  return {user, progress:progress(uid),history,quests,xp:quests.length*25,streak};
}
export async function accounts(path, req, res, body, topics) {
  let user = identity(req);
  if (path === "session") return snapshot(user);
  if (path === "logout") {
    db.prepare("DELETE FROM sessions WHERE token=?").run(digest(cookieToken(req))); cookie(res,"",0);
    return {user:null};
  }
  if (["register","login"].includes(path)) {
    limitAuth(req);
    const email=typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254 || typeof body.password!=="string" || body.password.length<8 || body.password.length>256) fail(400,"Укажи почту и пароль длиной 8–256 символов.");
    if(path==="register") {
      const name=validName(body.name);
      const salt=randomBytes(16).toString("hex");
      const hash=await derive(body.password,salt,64);
      if(!db.prepare("INSERT OR IGNORE INTO users(email,name,salt,hash) VALUES(?,?,?,?)").run(email,name,salt,hash.toString("hex")).changes) fail(409,"Эта почта уже зарегистрирована.");
    } else {
      const row=db.prepare("SELECT salt,hash FROM users WHERE email=?").get(email);
      const candidate=await derive(body.password,row?.salt || "0".repeat(32),64);
      if(!row || !timingSafeEqual(candidate,Buffer.from(row.hash,"hex"))) fail(401,"Неверная почта или пароль.");
    }
    user=db.prepare("SELECT id,email,name FROM users WHERE email=?").get(email);
    const token=randomBytes(32).toString("hex");
    db.prepare("DELETE FROM sessions WHERE expires<=? OR token=?").run(Date.now(),digest(cookieToken(req)));
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(digest(token),user.id,Date.now()+2592000000);
    cookie(res,token,2592000);
    return snapshot(user);
  }
  if (!user) fail(401,"Войди в аккаунт.");
  if(path==="profile") {
    user.name=validName(body.name);
    db.prepare("UPDATE users SET name=? WHERE id=?").run(user.name,user.id);
  } else if(path==="activity") {
    const topic=topics.get(body.topic);
    if(!topic || !["quiz","theory"].includes(body.kind) || body.owner!==user.id) fail(400,"Неверная тема или аккаунт.");
    if(body.kind==="quiz") {
      if(!/^[a-f0-9-]{36}$/.test(body.event || "") || !Array.isArray(body.answers) || body.answers.length!==topic.quiz.length ||
        body.answers.some((a,i)=>!Number.isInteger(a)||a<0||a>=topic.quiz[i].options.length)) fail(400,"Некорректные ответы.");
      record(user.id,"quiz:"+body.event,topic.id,"quiz",body.answers.filter((a,i)=>topic.quiz[i].correctIndex===a).length,topic.quiz.length);
    } else record(user.id,"theory:"+topic.id,topic.id,"theory",1,1);
  } else if(path==="quest") {
    return daily(user.id,topics);
  } else if(path==="quest-answer") {
    const task=daily(user.id,topics);
    if(body.day!==task.day) fail(409,"Начался новый день. Открой новый квест.");
    if(topics.get(task.topic).quiz[task.question].correctIndex!==body.answer) fail(422,"Попробуй ещё раз или вернись к лекции.");
    db.exec("BEGIN");
    try {
      db.prepare("UPDATE quests SET done=1 WHERE uid=? AND day=?").run(user.id,task.day);
      record(user.id,"quest:"+task.day,task.topic,"quest",1,1);
      db.exec("COMMIT");
    } catch(error) {db.exec("ROLLBACK"); throw error;}
  } else fail(404,"Маршрут не найден.");
  return snapshot(user);
}
