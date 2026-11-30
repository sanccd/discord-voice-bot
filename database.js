const Database = require("better-sqlite3");
const db = new Database("voice_time.db");

// สร้างตาราง
function initDatabase() {
  db.prepare(
    `
    CREATE TABLE IF NOT EXISTS voice_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      guild_id TEXT NOT NULL,
      join_time INTEGER NOT NULL,
      leave_time INTEGER,
      duration INTEGER DEFAULT 0
    )
  `,
  ).run();

  db.prepare(
    `
    CREATE TABLE IF NOT EXISTS voice_stats (
      user_id TEXT PRIMARY KEY,
      total_time INTEGER DEFAULT 0
    )
  `,
  ).run();

  // ค่าที่บอทต้องจำข้ามการรีสตาร์ท เช่น แมตช์ PUBG ล่าสุดที่เช็กไปแล้ว
  db.prepare(
    `
    CREATE TABLE IF NOT EXISTS bot_state (
      key TEXT PRIMARY KEY,
      value TEXT
    )
  `,
  ).run();

  // ผลแมตช์ Valorant ที่บอทเคยเห็น — ใช้นับชนะ/แพ้ติดกัน และสรุปประจำวัน
  db.prepare(
    `
    CREATE TABLE IF NOT EXISTS valorant_matches (
      match_id TEXT PRIMARY KEY,
      ended_at INTEGER NOT NULL,
      queue TEXT,
      result TEXT,
      map TEXT,
      agent TEXT,
      kills INTEGER,
      deaths INTEGER,
      assists INTEGER,
      acs INTEGER
    )
  `,
  ).run();

  console.log("✅ Database tables initialized");
}

// ปิดรอบที่ค้างไว้ (เช่น ออกห้องตอนบอทปิดอยู่) โดยไม่นับเวลา เพราะไม่รู้ว่าออกไปตอนไหน
function abandonOpenSessions(userId, now = Date.now()) {
  const where = userId ? "AND user_id = ?" : "";
  const params = userId ? [now, userId] : [now];

  return db
    .prepare(
      `
    UPDATE voice_sessions
    SET leave_time = ?, duration = 0
    WHERE leave_time IS NULL ${where}
  `,
    )
    .run(...params).changes;
}

// เข้า voice
function saveJoinSession(userId, guildId, joinTime) {
  abandonOpenSessions(userId, joinTime); // กันรอบเก่าค้างแล้วไปปนกับรอบใหม่

  const result = db
    .prepare(
      `
    INSERT INTO voice_sessions (user_id, guild_id, join_time)
    VALUES (?, ?, ?)
  `,
    )
    .run(userId, guildId, joinTime);

  return result.lastInsertRowid;
}

// ออกจาก voice — คืนระยะเวลา (วินาที) หรือ null ถ้าไม่รู้ว่าเข้ามาตอนไหน
function saveLeaveSession(userId, leaveTime) {
  const session = db
    .prepare(
      `
    SELECT * FROM voice_sessions
    WHERE user_id = ? AND leave_time IS NULL
    ORDER BY id DESC LIMIT 1
  `,
    )
    .get(userId);

  if (!session) return null;

  const duration = Math.floor((leaveTime - session.join_time) / 1000);

  db.prepare(
    `
    UPDATE voice_sessions
    SET leave_time = ?, duration = ?
    WHERE id = ?
  `,
  ).run(leaveTime, duration, session.id);

  db.prepare(
    `
    INSERT INTO voice_stats (user_id, total_time)
    VALUES (?, ?)
    ON CONFLICT(user_id)
    DO UPDATE SET total_time = total_time + ?
  `,
  ).run(userId, duration, duration);

  return duration;
}

// ตอนบอทเปิด: ล้างรอบที่ค้างทั้งหมด แล้วเริ่มนับใหม่ให้คนที่อยู่ในห้อง voice ตอนนี้
// members = [{ userId, guildId }]
const resyncVoiceSessions = db.transaction((members, now = Date.now()) => {
  const abandoned = abandonOpenSessions(null, now);
  for (const { userId, guildId } of members) {
    db.prepare(
      `INSERT INTO voice_sessions (user_id, guild_id, join_time) VALUES (?, ?, ?)`,
    ).run(userId, guildId, now);
  }
  return abandoned;
});

function getState(key) {
  return (
    db.prepare(`SELECT value FROM bot_state WHERE key = ?`).get(key)?.value ??
    null
  );
}

function setState(key, value) {
  db.prepare(
    `
    INSERT INTO bot_state (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `,
  ).run(key, value);
}

// ===== Valorant =====
function saveValorantMatch(m) {
  db.prepare(
    `
    INSERT OR IGNORE INTO valorant_matches
      (match_id, ended_at, queue, result, map, agent, kills, deaths, assists, acs)
    VALUES (@matchId, @endedAt, @queue, @result, @map, @agent, @kills, @deaths, @assists, @acs)
  `,
  ).run(m);
}

function countValorantMatches() {
  return db.prepare(`SELECT COUNT(*) n FROM valorant_matches`).get().n;
}

// ผลล่าสุด (W/L/D) เรียงจากใหม่ไปเก่า ไม่นับโหมดที่ไม่มีแพ้ชนะ
function getRecentValorantResults(limit = 20) {
  return db
    .prepare(
      `SELECT result FROM valorant_matches WHERE result IS NOT NULL
       ORDER BY ended_at DESC LIMIT ?`,
    )
    .all(limit)
    .map((r) => r.result);
}

function getValorantMatchesBetween(startMs, endMs) {
  return db
    .prepare(
      `SELECT * FROM valorant_matches WHERE ended_at >= ? AND ended_at < ?
       ORDER BY ended_at`,
    )
    .all(startMs, endMs);
}

module.exports = {
  db,
  saveValorantMatch,
  countValorantMatches,
  getRecentValorantResults,
  getValorantMatchesBetween,
  initDatabase,
  saveJoinSession,
  saveLeaveSession,
  resyncVoiceSessions,
  getState,
  setState,
};
