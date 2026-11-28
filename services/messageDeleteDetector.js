const { AuditLogEvent } = require("discord.js");
const { sleep, warnMissingAuditLogPermission } = require("../utils/auditLog");

// หาว่าใครลบข้อความ จาก MESSAGE_DELETE audit log
//
// Discord จะ "รวม" การลบข้อความของ target เดิม ในห้องเดิม โดย executor เดิม ไว้ใน entry เดียว
// แล้วเพิ่ม extra.count โดยไม่อัปเดตเวลา (เหมือนกรณี Voice Kick) — เช็กแค่ createdTimestamp จึงพลาด
// เลยต้องจำ count ของแต่ละ entry ไว้ แล้วดูว่าเพิ่มขึ้นหรือเปล่า
//
// ถ้าเจ้าของข้อความลบเอง Discord จะไม่สร้าง audit log เลย → คืน null

const NEW_ENTRY_WINDOW_MS = 10 * 1000; // entry ที่ไม่เคยเห็น ต้องเพิ่งสร้างถึงจะนับว่าเป็นของใหม่
const RETRY_DELAYS_MS = [0, 800]; // เผื่อ audit log เขียนไม่ทัน messageDelete event

// guildId -> Map(entryId -> count ที่ "ใช้ไปแล้ว")
const seenCounts = new Map();
// guildId -> Promise ล่าสุดในคิว กันหลาย delete event แย่งกันอ่าน/เขียน count พร้อมกัน
const checkQueue = new Map();

function guildCounts(guildId) {
  if (!seenCounts.has(guildId)) seenCounts.set(guildId, new Map());
  return seenCounts.get(guildId);
}

async function fetchDeleteEntries(guild) {
  const logs = await guild.fetchAuditLogs({
    type: AuditLogEvent.MessageDelete,
    limit: 25,
  });
  return [...logs.entries.values()];
}

// ตอนบอทเปิด: จำ count ปัจจุบันไว้ก่อน กัน entry เก่าถูกนับเป็นการลบใหม่
async function initMessageDeleteBaseline(guild) {
  try {
    const counts = guildCounts(guild.id);
    for (const entry of await fetchDeleteEntries(guild)) {
      counts.set(entry.id, Number(entry.extra?.count ?? 1));
    }
  } catch (error) {
    if (error.code === 50013) {
      warnMissingAuditLogPermission(
        "⚠️ Bot ไม่มีสิทธิ์ View Audit Log — ข้ามการตรวจจับคนลบข้อความ",
      );
    } else {
      console.error("⚠️ Error initializing message delete baseline:", error.message);
    }
  }
}

async function checkDeleteEntry(message) {
  const guild = message.guild;
  const counts = guildCounts(guild.id);

  for (const delay of RETRY_DELAYS_MS) {
    if (delay) await sleep(delay);

    let entries;
    try {
      entries = await fetchDeleteEntries(guild);
    } catch (error) {
      if (error.code === 50013) {
        warnMissingAuditLogPermission(
          "⚠️ Bot ไม่มีสิทธิ์ View Audit Log — ข้ามการตรวจจับคนลบข้อความ",
        );
        return null;
      }
      console.error("⚠️ Error fetching message delete audit logs:", error.message);
      continue;
    }

    for (const entry of entries) {
      if (entry.target?.id !== message.author.id) continue;
      if (entry.extra?.channel?.id !== message.channelId) continue;

      const currentCount = Number(entry.extra?.count ?? 1);
      const seen = counts.get(entry.id);

      // entry ใหม่ที่ไม่เคยเห็น: นับเฉพาะที่เพิ่งสร้าง (entry เก่าก่อนบอทเปิดไม่เกี่ยว)
      const isNew =
        seen === undefined
          ? Date.now() - entry.createdTimestamp <= NEW_ENTRY_WINDOW_MS
          : currentCount > seen;

      if (isNew) {
        // ใช้ไปทีละ 1 — ถ้าลบหลายข้อความพร้อมกัน event ถัดไปในคิวจะได้ส่วนที่เหลือ
        counts.set(entry.id, (seen ?? 0) + 1);
        return entry;
      }
    }
  }

  return null; // ไม่เจอ = เจ้าของลบเอง
}

// คืน User ของคนที่ลบ หรือ null ถ้าเจ้าของข้อความลบเอง
async function findMessageDeleter(message) {
  if (!message.guild || !message.author) return null;

  const guildId = message.guild.id;
  const prev = checkQueue.get(guildId) ?? Promise.resolve();
  const run = prev.catch(() => null).then(() => checkDeleteEntry(message));
  checkQueue.set(
    guildId,
    run.catch(() => null),
  );

  const entry = await run;
  return entry?.executor ?? null;
}

module.exports = { initMessageDeleteBaseline, findMessageDeleter };
