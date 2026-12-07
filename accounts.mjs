import { openDatabase } from "./database.mjs";
import { localDemo } from "./env.mjs";
import { curatedQuestOn } from "./daily-quests.mjs";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(scrypt);
const db = await openDatabase();

async function rows(sql, ...args) {
  return (await db.execute({ sql, args })).rows;
}

async function first(sql, ...args) {
  return (await rows(sql, ...args))[0] || null;
}

function write(sql, ...args) {
  return db.execute({ sql, args });
}
const dayOf = (date = Date.now()) => new Date(date + 3 * 3600000).toISOString().slice(0,10);
export function fail(status, message) { throw Object.assign(new Error(message), {status}); }
const digest = token => createHash("sha256").update(token).digest("hex");
const cookieToken = req => /(?:^|;\s*)saga_sid=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || "")?.[1] || "";
export async function identity(req) {
  if (!cookieToken(req)) return null;
  return first("SELECT u.id,u.email,u.name FROM sessions s JOIN users u ON u.id=s.uid WHERE s.token=? AND expires>?", digest(cookieToken(req)), Date.now());
}
function cookie(res, token, age) {
  const secure = !localDemo && (process.env.RENDER === "true" || process.env.SAGA_SECURE_COOKIE === "1");
  res.setHeader("Set-Cookie", `saga_sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? "; Secure" : ""}`);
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
function activityStatement(uid, event, topic, kind, score, total, day = dayOf()) {
  return { sql: "INSERT OR IGNORE INTO activity VALUES(?,?,?,?,?,?,?,?)",
    args: [uid,event,topic,kind,score,total,day,new Date().toISOString()] };
}
export function record(uid, event, topic, kind, score, total) {
  return db.execute(activityStatement(uid,event,topic,kind,score,total));
}
const progressSQL = "SELECT topic,kind,MAX(score*1.0/total) AS ratio FROM activity WHERE uid=? GROUP BY topic,kind";
async function progress(uid) {
  return rows(progressSQL, uid);
}
export async function daily(uid, topics, quests) {
  const day = dayOf();
  let task = await first("SELECT * FROM quests WHERE uid=? AND day=?", uid,day);
  if (!task) {
    const planned = curatedQuestOn(day, quests);
    if (planned) {
      // Отрицательные номера закреплены за авторскими квестами. Старые индексы вопросов остаются действительными.
      await write("INSERT OR IGNORE INTO quests(uid,day,topic,question) VALUES(?,?,?,?)", uid,day,planned.topicId,planned.slot);
    } else {
      const studied = new Set((await progress(uid)).map(entry=>entry.topic));
      const pool = [...topics.values()].filter(topic=>studied.has(topic.id));
      if (!pool.length) pool.push(topics.values().next().value);
      const n = Math.floor(Date.parse(day)/86400000);
      const topic = pool[n % pool.length];
      await write("INSERT OR IGNORE INTO quests(uid,day,topic,question) VALUES(?,?,?,?)", uid,day,topic.id,n%topic.quiz.length);
    }
    task = await first("SELECT * FROM quests WHERE uid=? AND day=?", uid,day);
  }
  return task;
}
export async function recordQuest(uid, task) {
  await db.batch([
    { sql: "UPDATE quests SET done=1 WHERE uid=? AND day=?", args: [uid,task.day] },
    activityStatement(uid,"quest:"+task.day,task.topic,"quest",1,1,task.day)
  ], "write");
}
export async function snapshot(user) {
  if (!user) return {user:null};
  const uid=user.id;
  const statements = [
    "SELECT day,topic FROM quests WHERE uid=? AND done=1 ORDER BY day DESC",
    "SELECT DISTINCT day FROM activity WHERE uid=?",
    "SELECT topic,kind,score,total,created FROM activity WHERE uid=? ORDER BY created DESC LIMIT 100",
    progressSQL
  ].map(sql => ({ sql, args: [uid] }));
  const [quests, activeDays, history, results] = (await db.batch(statements, "read")).map(result => result.rows);
  const days = new Set(activeDays.map(row => row.day));
  let date=Date.parse(dayOf()), streak=0;
  if (!days.has(new Date(date).toISOString().slice(0,10))) date-=86400000;
  while(days.has(new Date(date).toISOString().slice(0,10))) { streak++; date-=86400000; }
  return {user, progress:results,history,quests,xp:quests.length*25,streak};
}
export async function accounts(path, req, res, body, topics, quests) {
  let user = await identity(req);
  if (path === "session") return snapshot(user);
  if (path === "logout") {
    await write("DELETE FROM sessions WHERE token=?", digest(cookieToken(req))); cookie(res,"",0);
    return {user:null};
  }
  if (["register","login"].includes(path)) {
    limitAuth(req);
    const email=typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254 || typeof body.password!=="string" || body.password.length<8 || body.password.length>256) fail(400,"Укажи почту и пароль длиной 8–256 символов.");
    const token = randomBytes(32).toString("hex");
    const statements = [];
    if (path === "register") {
      const name = validName(body.name);
      const salt = randomBytes(16).toString("hex");
      const hash = await derive(body.password, salt, 64);
      statements.push({ sql: "INSERT INTO users(email,name,salt,hash) VALUES(?,?,?,?)", args: [email,name,salt,hash.toString("hex")] });
    } else {
      const row = await first("SELECT salt,hash FROM users WHERE email=?", email);
      const candidate = await derive(body.password,row?.salt || "0".repeat(32),64);
      if (!row || !timingSafeEqual(candidate,Buffer.from(row.hash,"hex"))) fail(401,"Неверная почта или пароль.");
    }
    statements.push(
      { sql: "DELETE FROM sessions WHERE expires<=? OR token=?", args: [Date.now(),digest(cookieToken(req))] },
      { sql: "INSERT INTO sessions(token,uid,expires) SELECT ?,id,? FROM users WHERE email=?", args: [digest(token),Date.now()+2592000000,email] },
      { sql: "SELECT id,email,name FROM users WHERE email=?", args: [email] }
    );
    try {
      user = (await db.batch(statements, "write")).at(-1).rows[0];
    } catch (error) {
      if (path === "register" && /UNIQUE constraint failed: users\.email/i.test(error.message)) fail(409,"Эта почта уже зарегистрирована.");
      throw error;
    }
    cookie(res,token,2592000);
    return snapshot(user);
  }
  if (!user) fail(401,"Войди в аккаунт.");
  if(path==="profile") {
    user = { ...user, name: validName(body.name) };
    await write("UPDATE users SET name=? WHERE id=?", user.name,user.id);
  } else if(path==="activity") {
    const topic=topics.get(body.topic);
    if(!topic || !["quiz","theory","practice"].includes(body.kind) || body.owner!==user.id || body.ownerEmail!==user.email) fail(400,"Неверная тема или аккаунт.");
    if(body.kind==="quiz") {
      if(!/^[a-f0-9-]{36}$/.test(body.event || "") || !Array.isArray(body.answers) ||
        ![topic.quiz.length, topic.legacyQuizLength].includes(body.answers.length) ||
        body.answers.some((a,i)=>!Number.isInteger(a)||a<0||a>=topic.quiz[i].options.length)) fail(400,"Некорректные ответы.");
      await record(user.id,"quiz:"+body.event,topic.id,"quiz",body.answers.filter((a,i)=>topic.quiz[i].correctIndex===a).length,body.answers.length);
    } else if (body.kind === "practice") {
      if (topic.practice.type !== "theory" || body.answers !== true) fail(400, "Подтверди самопроверку по эталонному ответу.");
      await record(user.id, "self-check:" + topic.id, topic.id, "practice", 1, 1);
    } else await record(user.id,"theory:"+topic.id,topic.id,"theory",1,1);
  } else if(path==="quest") {
    const task = await daily(user.id, topics, quests);
    const quest = quests.find(item => item.slot === task.question);
    return quest ? { ...task, questId: quest.id } : task;
  } else if(path==="quest-answer") {
    const task=await daily(user.id,topics,quests);
    if(body.day!==task.day) fail(409,"Начался новый день. Открой новый квест.");
    const quest = quests.find(item => item.slot === task.question);
    if (quest) {
      if (quest.id !== body.questId) fail(409, "Открой актуальное задание дня.");
      if (quest.type !== "theory" || body.confirmed !== true) fail(422, "Выполни самопроверку или проверь код компилятором.");
    } else if (topics.get(task.topic).quiz[task.question].correctIndex !== body.answer) {
      fail(422, "Попробуй ещё раз или вернись к лекции.");
    }
    await recordQuest(user.id, task);
  } else fail(404,"Маршрут не найден.");
  return snapshot(user);
}
