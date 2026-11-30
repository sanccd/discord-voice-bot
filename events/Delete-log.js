const {
  LOG_COLORS,
  createLogEmbed,
  mention,
  relativeTime,
  truncate,
} = require("../utils/logEmbed");
const { findMessageDeleter } = require("../services/messageDeleteDetector");
const { E } = require("../utils/emojis");

module.exports = (client, CONFIG) => {
  client.on("messageDelete", async (message) => {
    try {
      if (!message.guild || !message.author || message.author.bot) return;

      const logChannel = await client.channels
        .fetch(CONFIG.LOG_DELETE_CHANNEL_ID)
        .catch(() => null);

      // null = เจ้าของข้อความลบเอง
      const deleter = await findMessageDeleter(message);

      if (!logChannel) {
        console.log("⚠️ Delete log channel not found");
        return;
      }

      const hasAttachment = message.attachments && message.attachments.size > 0;

      const content =
        message.content ||
        (hasAttachment ? "📎 เป็นไฟล์/รูปภาพ" : "❌ ไม่สามารถดึงข้อความได้");

      const attachments = message.attachments
        ? message.attachments.map((a) => a.url).join("\n")
        : "";

      const who = deleter
        ? `ถูกลบโดย ${mention(deleter)}`
        : "ถูกลบโดยเจ้าของเอง";

      const embed = createLogEmbed({
        guild: message.guild,
        user: message.author,
        member: message.member,
        color: LOG_COLORS.DELETE,
        title: "ลบข้อความ",
      })
        .setDescription(
          `${E("log_delete", "🗑️")} ข้อความของ ${mention(message.author)} ใน <#${message.channel.id}> ${who}`,
        )
        .addFields(
          { name: "ข้อความ", value: truncate(content) },
          {
            name: "ส่งเมื่อ",
            value: relativeTime(message.createdTimestamp),
            inline: true,
          },
          { name: "ลบเมื่อ", value: relativeTime(), inline: true },
        );

      if (attachments) {
        embed.addFields({ name: "ไฟล์แนบ", value: truncate(attachments) });
      }

      await logChannel.send({
        content: `🔍 ${message.author?.tag || "Unknown"}`,
        embeds: [embed],
      });
    } catch (err) {
      console.error("Delete log error:", err);
    }
  });
};
