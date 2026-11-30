const {
  LOG_COLORS,
  createLogEmbed,
  mention,
  relativeTime,
  truncate,
} = require("../utils/logEmbed");
const { E } = require("../utils/emojis");

module.exports = (client, CONFIG) => {
  client.on("messageUpdate", async (oldMessage, newMessage) => {
    try {
      // ❌ กัน bot
      if (oldMessage.author?.bot) return;

      // ❌ กัน DM
      if (!oldMessage.guild) return;

      // ❌ ข้อความเหมือนเดิม
      if (oldMessage.content === newMessage.content) return;

      // ❌ กันข้อความว่าง
      if (!oldMessage.content || !newMessage.content) return;

      // 📢 หา log channel
      const logChannel = await client.channels
        .fetch(CONFIG.LOG_EDIT_CHANNEL_ID)
        .catch(() => null);

      if (!logChannel) {
        console.log("⚠️ Edit log channel not found");
        return;
      }

      // 🔗 jump link
      const link = `https://discord.com/channels/${oldMessage.guild.id}/${oldMessage.channel.id}/${oldMessage.id}`;

      // 🎨 embed
      const embed = createLogEmbed({
        guild: oldMessage.guild,
        user: oldMessage.author,
        member: newMessage.member ?? oldMessage.member,
        color: LOG_COLORS.EDIT,
        title: "แก้ข้อความ",
      })
        .setDescription(
          `${E("log_edit", "✏️")} ${mention(oldMessage.author)} แก้ข้อความใน <#${oldMessage.channel.id}> · [ไปที่ข้อความ](${link})`,
        )
        .addFields(
          { name: "ก่อนแก้", value: truncate(oldMessage.content) },
          { name: "หลังแก้", value: truncate(newMessage.content) },
          {
            name: "ส่งเมื่อ",
            value: relativeTime(oldMessage.createdTimestamp),
            inline: true,
          },
          { name: "แก้เมื่อ", value: relativeTime(), inline: true },
        );

      await logChannel.send({
        content: `🔍 ${oldMessage.author.tag}`,
        embeds: [embed],
      });
    } catch (err) {
      console.log("❌ messageUpdate error:", err);
    }
  });
};
