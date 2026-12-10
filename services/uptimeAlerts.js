const { PermissionFlagsBits, escapeMarkdown } = require("discord.js");
const CONFIG = require("../config");
const { formatDurationThai } = require("../utils/format");
const { E } = require("../utils/emojis");
const {
  bilingual,
  formatDurationEnglish,
  createStatusCard,
} = require("../utils/statusCard");

// เปลี่ยนข้อความของ UptimeRobot ใน #bot-status ให้เป็นการ์ด แล้วลบข้อความเดิม
//
// ตอนบอทล่ม บอทเปลี่ยนข้อความ DOWN ไม่ได้ → เปลี่ยนย้อนหลังให้ตอนเปิดกลับมา
// ลบข้อความเดิมหลังโพสต์การ์ดสำเร็จเท่านั้น การแจ้งเตือนจะได้ไม่หาย

// ลิงก์ที่หัวข้อการ์ด: กดไป UptimeRobot ได้ และ # ต่อท้ายคือ ID ของข้อความเดิม (กันทำซ้ำ)
const CARD_URL = "https://dashboard.uptimerobot.com/monitors#";
const UNKNOWN_MESSAGE = 10008;

const CARDS = {
  DOWN: { title: "SERVICE DOWN", color: 0xdc2626 },
  UP: { title: "SERVICE RESTORED", color: 0x22c55e },
};

const REASONS_TH = [
  [/timeout/i, "หมดเวลาเชื่อมต่อ"],
  [/\b503\b/, "เซิร์ฟเวอร์ไม่พร้อมให้บริการ"],
  [/\b5\d\d\b/, "เซิร์ฟเวอร์ขัดข้อง"],
  [/\b4\d\d\b/, "เซิร์ฟเวอร์ปฏิเสธคำขอ"],
  [/refused/i, "เซิร์ฟเวอร์ไม่รับการเชื่อมต่อ"],
  [/dns/i, "หาที่อยู่เซิร์ฟเวอร์ไม่เจอ"],
  [/ssl|certificate/i, "ใบรับรองความปลอดภัยมีปัญหา"],
];

const UNIT_SECONDS = { day: 86400, hour: 3600, minute: 60, second: 1 };

// "88 hours and 14 minutes" → วินาที
function parseDuration(text) {
  const parts = [...(text || "").matchAll(/(\d+)\s*(day|hour|minute|second)/gi)];
  if (!parts.length) return null;
  return parts.reduce(
    (sum, [, n, unit]) => sum + Number(n) * UNIT_SECONDS[unit.toLowerCase()],
    0,
  );
}

// ข้อความดิบจาก UptimeRobot → { state, at, reason, downtime } หรือ null ถ้าไม่ใช่การแจ้งเตือน
function parseAlert(message) {
  if (!message.webhookId) return null;
  const text = message.content || message.embeds[0]?.description || "";
  const state = text.match(/^\W*Monitor is (UP|DOWN)\b/i)?.[1]?.toUpperCase();
  if (!state) return null;

  return {
    state,
    at: message.createdTimestamp,
    reason: text.match(/Reason:\s*([^\n]+)/i)?.[1].trim().slice(0, 200) ?? null,
    downtime: parseDuration(text.match(/was down for ([^\n]+)/i)?.[1]),
  };
}

// สถานะล่าสุดจากข้อความใดก็ได้ ทั้งข้อความดิบและการ์ดที่เปลี่ยนแล้ว → { state, at } หรือ null
function readMonitorEvent(message, botId) {
  const alert = parseAlert(message);
  if (alert) return { state: alert.state, at: alert.at };

  const embed = message.embeds[0];
  if (message.author.id !== botId || !embed?.url?.startsWith(CARD_URL)) return null;
  const state = Object.keys(CARDS).find((key) => CARDS[key].title === embed.title);
  return state ? { state, at: Date.parse(embed.timestamp) } : null;
}

function buildAlertCard(client, alert, sourceId) {
  const down = alert.state === "DOWN";
  const at = Math.floor(alert.at / 1000);

  const card = createStatusCard(client, {
    ...CARDS[alert.state],
    section: "UPTIME MONITOR",
    footer: "Sentinel  •  Detected by UptimeRobot",
    at: alert.at,
  })
    .setURL(`${CARD_URL}${sourceId}`)
    .setDescription(
      down
        ? `${E("val_rankdown", "🔻")} ${bilingual(
            "**The bot stopped responding.**",
            "บอทไม่ตอบสนอง",
          )}`
        : `${E("val_rankup", "🚀")} ${bilingual(
            "**The bot is responding again.**",
            "บอทกลับมาตอบสนองตามปกติแล้ว",
          )}`,
    )
    .addFields({
      name: "STATUS",
      value: down
        ? bilingual("🔴 Offline", "ออฟไลน์")
        : bilingual("🟢 Operational", "ทำงานปกติ"),
      inline: true,
    });

  if (down && alert.reason) {
    const thai = REASONS_TH.find(([pattern]) => pattern.test(alert.reason))?.[1];
    card.addFields({
      name: "REASON",
      value: bilingual(
        escapeMarkdown(alert.reason),
        thai ?? "ดูรายละเอียดใน UptimeRobot",
      ),
      inline: true,
    });
  }
  if (!down && alert.downtime != null) {
    card.addFields({
      name: "DOWNTIME",
      value: bilingual(
        formatDurationEnglish(alert.downtime),
        `หยุดไป ${formatDurationThai(alert.downtime)}`,
      ),
      inline: true,
    });
  }

  return card.addFields({
    name: down ? "DETECTED" : "RESTORED",
    value: bilingual(
      `${E("val_clock", "🕒")} <t:${at}:F>`,
      `${down ? "ตรวจพบ" : "กลับมา"} <t:${at}:R>`,
    ),
  });
}

const inProgress = new Set(); // กันข้อความเดียวกันถูกทำ 2 รอบพร้อมกัน
let permissionWarned = false;

function canReplace(channel) {
  const allowed = channel
    .permissionsFor(channel.client.user)
    ?.has(PermissionFlagsBits.ManageMessages);
  if (!allowed && !permissionWarned) {
    console.log("⚠️ Uptime card: บอทไม่มีสิทธิ์ Manage Messages ใน #bot-status (คงข้อความเดิมไว้)");
    permissionWarned = true;
  }
  return Boolean(allowed);
}

async function replaceAlert(message) {
  const alert = parseAlert(message);
  if (!alert || inProgress.has(message.id) || !canReplace(message.channel)) return;

  inProgress.add(message.id);
  try {
    const card = await message.channel.send({
      embeds: [buildAlertCard(message.client, alert, message.id)],
    });
    try {
      await message.delete();
    } catch (error) {
      // ข้อความเดิมหายไปแล้ว = บอทอีกตัวทำไปก่อน (ช่วง deploy มี 2 ตัวซ้อนกัน) → ลบการ์ดที่ซ้ำ
      if (error.code === UNKNOWN_MESSAGE) await card.delete();
      else throw error;
    }
  } catch (error) {
    console.error("⚠️ Uptime card:", error.message);
  } finally {
    inProgress.delete(message.id);
  }
}

const isEnabled = () =>
  Boolean(process.env.RENDER && CONFIG.BOT_STATUS_CHANNEL_ID);

// ข้อความใหม่ที่เพิ่งเข้ามา
async function handleUptimeMessage(message) {
  if (!isEnabled() || message.channelId !== CONFIG.BOT_STATUS_CHANNEL_ID) return;
  await replaceAlert(message);
}

// ตอนบอทเปิด: เปลี่ยนข้อความที่พลาดไประหว่างล่ม เรียงจากเก่าไปใหม่
async function replaceMissedAlerts(client) {
  if (!isEnabled()) return;

  try {
    const channel = await client.channels.fetch(CONFIG.BOT_STATUS_CHANNEL_ID);
    const messages = [...(await channel.messages.fetch({ limit: 50 })).values()];
    const done = new Set(
      messages
        .filter((m) => m.author.id === client.user.id)
        .map((m) => m.embeds[0]?.url?.split(CARD_URL)[1]),
    );

    messages.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    for (const message of messages) {
      if (!done.has(message.id)) await replaceAlert(message);
    }
  } catch (error) {
    console.error("⚠️ Uptime card:", error.message);
  }
}

module.exports = { handleUptimeMessage, replaceMissedAlerts, readMonitorEvent };
