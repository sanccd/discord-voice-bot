const CONFIG = require("../config");
const { isValorantEnabled } = require("./valorantTracker");
const { readMonitorEvent } = require("./uptimeAlerts");
const { formatDurationThai } = require("../utils/format");
const { E } = require("../utils/emojis");
const {
  bilingual,
  formatDurationEnglish,
  createStatusCard,
} = require("../utils/statusCard");

// แจ้งใน #bot-status ทุกครั้งที่บอทเริ่มทำงานบน Render
// แยกให้ว่าเริ่มเพราะ deploy โค้ดใหม่ หรือเครื่องรีสตาร์ทเอง (เช่น ล่มแล้วกลับมา)
//
// Render ตั้ง RENDER และ RENDER_GIT_COMMIT ให้เอง — รันในเครื่องตัวเองจะไม่แจ้ง

const COLORS = { DEPLOY: 0xd4af37, RESTART: 0xf97316 }; // ทอง / ส้ม

// "commit" คือรูปแบบของข้อความแจ้งรุ่นแรก
const BUILD_PATTERN = /(?:commit|build) ([0-9a-f]{7})\b/i;

// อ่านประวัติในห้อง (Render ฟรีล้าง database ตอนรีสตาร์ท เลยใช้ข้อความในห้องเป็นตัวจำแทน)
// - build ของการ์ดใบก่อน
// - เวลาที่ UptimeRobot แจ้งว่าล่ม ถ้ายังไม่มีข้อความว่ากลับมาแล้ว
async function readHistory(channel, botId) {
  const messages = [...(await channel.messages.fetch({ limit: 50 })).values()];

  const previousBuild =
    messages
      .filter((m) => m.author.id === botId)
      .sort((a, b) => b.createdTimestamp - a.createdTimestamp)
      .map((m) => m.embeds[0]?.footer?.text?.match(BUILD_PATTERN)?.[1])
      .find(Boolean) ?? null;

  const [lastEvent] = messages
    .map((m) => readMonitorEvent(m, botId))
    .filter(Boolean)
    .sort((a, b) => b.at - a.at);

  return {
    previousBuild,
    downSince: lastEvent?.state === "DOWN" ? lastEvent.at : null,
  };
}

function buildStatusEmbed(client, { build, restarted, downSince }) {
  const now = Math.floor(Date.now() / 1000);
  const guildCount = client.guilds.cache.size;

  const embed = createStatusCard(client, {
    section: "SYSTEM STATUS",
    title: restarted ? "SYSTEM RECOVERED" : "SYSTEM ONLINE",
    color: restarted ? COLORS.RESTART : COLORS.DEPLOY,
    footer: `Sentinel  •  Build ${build}`,
  })
    .setDescription(
      restarted
        ? `${E("val_fire", "🔥")} ${bilingual(
            "**Back online after an unexpected restart.**",
            "กลับมาออนไลน์แล้ว หลังเครื่องรีสตาร์ทเองโดยไม่ได้อัปเดตโค้ด",
          )}`
        : `${E("val_rankup", "🚀")} ${bilingual(
            "**New version deployed. All systems go.**",
            "อัปเดตเวอร์ชันใหม่แล้ว ทุกระบบพร้อมใช้งาน",
          )}`,
    )
    .addFields(
      { name: "STATUS", value: bilingual("🟢 Operational", "ทำงานปกติ"), inline: true },
      {
        name: "TRIGGER",
        value: restarted
          ? bilingual("Auto restart", "รีสตาร์ทเอง")
          : bilingual("New deployment", "อัปเดตโค้ด"),
        inline: true,
      },
      {
        name: "SERVERS",
        value: bilingual(`${guildCount} connected`, `เชื่อมต่อ ${guildCount} เซิร์ฟ`),
        inline: true,
      },
    );

  if (downSince) {
    const since = Math.floor(downSince / 1000);
    const seconds = Math.max(0, now - since);
    embed.addFields({
      name: "DOWNTIME",
      value: bilingual(
        `${E("val_clock", "⏱️")} ${formatDurationEnglish(seconds)} · since <t:${since}:f>`,
        `หยุดทำงานไปประมาณ ${formatDurationThai(seconds)}`,
      ),
    });
  }

  const modules = ["Voice Logs", "Moderation", "Message Logs", "Poke", "PUBG"];
  if (isValorantEnabled()) modules.push("Valorant");

  return embed.addFields(
    {
      name: "ACTIVE MODULES",
      value: bilingual(
        modules.map((name) => `\`${name}\``).join(" "),
        `เปิดใช้งาน ${modules.length} ระบบ`,
      ),
    },
    {
      name: "STARTED",
      value: bilingual(
        `${E("val_clock", "🕒")} <t:${now}:F>`,
        `เริ่มทำงาน <t:${now}:R>`,
      ),
    },
  );
}

async function announceStartup(client) {
  if (!process.env.RENDER || !CONFIG.BOT_STATUS_CHANNEL_ID) return;

  try {
    const channel = await client.channels.fetch(CONFIG.BOT_STATUS_CHANNEL_ID);
    const build = (process.env.RENDER_GIT_COMMIT || "unknown").slice(0, 7);
    const { previousBuild, downSince } = await readHistory(channel, client.user.id);

    await channel.send({
      embeds: [
        buildStatusEmbed(client, {
          build,
          restarted: previousBuild === build,
          downSince,
        }),
      ],
    });
  } catch (error) {
    console.error("⚠️ แจ้งสถานะบอทไม่ได้:", error.message);
  }
}

module.exports = { announceStartup };
