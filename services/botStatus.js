const { EmbedBuilder } = require("discord.js");
const CONFIG = require("../config");

// แจ้งใน #bot-status ทุกครั้งที่บอทเริ่มทำงานบน Render
// แยกให้ว่าเริ่มเพราะ deploy โค้ดใหม่ หรือเครื่องรีสตาร์ทเอง (เช่น ล่มแล้วกลับมา)
//
// Render ตั้ง RENDER และ RENDER_GIT_COMMIT ให้เอง — รันในเครื่องตัวเองจะไม่แจ้ง

const FOOTER_PREFIX = "commit ";

// commit ของข้อความแจ้งครั้งก่อน (อ่านจากในห้อง เพราะ Render ฟรีล้าง database ตอนรีสตาร์ท)
async function findPreviousCommit(channel, botId) {
  const messages = await channel.messages.fetch({ limit: 50 });
  for (const message of messages.values()) {
    if (message.author.id !== botId) continue;
    const footer = message.embeds[0]?.footer?.text;
    if (footer?.startsWith(FOOTER_PREFIX)) {
      return footer.slice(FOOTER_PREFIX.length);
    }
  }
  return null;
}

async function announceStartup(client) {
  if (!process.env.RENDER || !CONFIG.BOT_STATUS_CHANNEL_ID) return;

  try {
    const channel = await client.channels.fetch(CONFIG.BOT_STATUS_CHANNEL_ID);
    const commit = (process.env.RENDER_GIT_COMMIT || "unknown").slice(0, 7);
    const previous = await findPreviousCommit(channel, client.user.id);
    const restarted = previous === commit;
    const now = Math.floor(Date.now() / 1000);

    const embed = new EmbedBuilder()
      .setColor(restarted ? 0xf97316 : 0x22c55e)
      .setTitle(restarted ? "🟠 บอทรีสตาร์ทเอง" : "🟢 บอทออนไลน์")
      .setDescription(
        `${
          restarted
            ? "เครื่องเริ่มใหม่โดยไม่มีการอัปเดตโค้ด อาจล่มหรือหลับไปก่อนหน้านี้"
            : "เริ่มทำงานด้วยโค้ดเวอร์ชันใหม่"
        }\n🕒 <t:${now}:F> (<t:${now}:R>)`,
      )
      .setFooter({ text: `${FOOTER_PREFIX}${commit}` });

    await channel.send({ embeds: [embed] });
  } catch (error) {
    console.error("⚠️ แจ้งสถานะบอทไม่ได้:", error.message);
  }
}

module.exports = { announceStartup };
